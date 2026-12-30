'use client';

import {useEffect,useRef,useState,type CSSProperties} from 'react';
import {audibleTrack,connectStudioTrack,renderStudioMix,renderStudioNotes,scheduleStudioNote,studioDuration,studioWav,type StudioNote,type StudioPatch,type StudioTrack} from '@/lib/troo-world/studio-audio';

const MAX_TRACKS=8,MAX_SECONDS=120,MAX_FILE=20*1024*1024;
const NOTES=[60,61,62,63,64,65,66,67,68,69,70,71,72,73,74,75,76,77,78,79,80,81,82,83];
const KEYMAP=['KeyA','KeyW','KeyS','KeyE','KeyD','KeyF','KeyT','KeyG','KeyY','KeyH','KeyU','KeyJ','KeyK','KeyO','KeyL','KeyP','Semicolon'];
const DRUM_KEYS=['Digit1','Digit2','Digit3'] as const;
const DRUM_PATCHES=['kick','snare','hat'] as const;
const NAMES=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'];
const button:CSSProperties={border:'1px solid #535a80',background:'#182338',color:'#eaf0ff',borderRadius:7,padding:'7px 12px',fontWeight:600,cursor:'pointer',fontSize:13};
const accent:CSSProperties={...button,borderColor:'#71dceb',background:'#103e4a',color:'#a7f5ff'};
const heading:CSSProperties={fontSize:13,fontWeight:700,color:'#9bd5ee',letterSpacing:'.07em',textTransform:'uppercase'};
const format=(v:number)=>v.toFixed(1)+'s';

/** Render the actual uploaded/recorded audio waveform, not an ornamental fake. */
function ClipWaveform({buffer}:{buffer:AudioBuffer}){
 const ref=useRef<HTMLCanvasElement>(null);
 useEffect(()=>{const canvas=ref.current,ctx=canvas?.getContext('2d');if(!canvas||!ctx)return;const samples=buffer.getChannelData(0),w=canvas.width,h=canvas.height;ctx.clearRect(0,0,w,h);ctx.fillStyle='#d1f1ff';for(let i=0;i<w;i++){const begin=Math.floor(i*samples.length/w),end=Math.max(begin+1,Math.floor((i+1)*samples.length/w));let peak=0;for(let j=begin;j<end;j+=Math.max(1,Math.floor((end-begin)/64)))peak=Math.max(peak,Math.abs(samples[j]??0));const length=Math.max(1,Math.min(h,peak*h));ctx.fillRect(i,(h-length)/2,1,length)}},[buffer]);
 return <canvas ref={ref} width={384} height={38} aria-hidden="true" style={{width:'100%',height:'100%',position:'absolute',inset:0,opacity:.7,pointerEvents:'none'}}/>;
}

export default function StudioWorkbench({open,station,onClose}:{open:boolean;station:'keys'|'console'|'booth';onClose:()=>void}){
 const [tracks,setTracks]=useState<StudioTrack[]>([]),[patch,setPatch]=useState<StudioPatch>('keys'),[status,setStatus]=useState('Ready. Play an original note or import your own audio.'),[activeNote,setActiveNote]=useState<number|null>(null);
 const [recording,setRecording]=useState(false),[micOn,setMicOn]=useState(false),[playing,setPlaying]=useState(false),[busy,setBusy]=useState(false);
 const ctx=useRef<AudioContext|null>(null),master=useRef<GainNode|null>(null),tracksRef=useRef(tracks),live=useRef<ReturnType<typeof connectStudioTrack>[]>([]),voices=useRef<Set<ReturnType<typeof scheduleStudioNote>>>(new Set());
 const notes=useRef<StudioNote[]>([]),recordStart=useRef<number|null>(null),noteTimer=useRef<ReturnType<typeof setTimeout>|null>(null),playTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
 const capture=useRef<{recorder:MediaRecorder;stream:MediaStream;timer:ReturnType<typeof setTimeout>;discard:boolean}|null>(null),request=useRef(0),mounted=useRef(true),openRef=useRef(open);
 const lock=useRef(false),file=useRef<HTMLInputElement>(null);
 const closeRequest=()=>{if(recording||micOn||busy){setStatus('Stop the current take or wait for the audio operation before returning to the studio.');return}onClose()};
 tracksRef.current=tracks;openRef.current=open;
 const ensureAudio=async()=>{
  if(!ctx.current||ctx.current.state==='closed'){ctx.current=new AudioContext();master.current=ctx.current.createGain();master.current.gain.value=.8;master.current.connect(ctx.current.destination)}
  if(ctx.current.state==='suspended')await ctx.current.resume();
  return ctx.current;
 };
 const update=(id:string,values:Partial<StudioTrack>)=>setTracks(prev=>prev.map(t=>t.id===id?{...t,...values}:t));
 const stopPlay=()=>{if(playTimer.current)clearTimeout(playTimer.current);playTimer.current=null;for(const t of live.current){try{t.source.stop()}catch{}t.source.disconnect();t.gain.disconnect();t.pan.disconnect()}live.current=[];if(mounted.current)setPlaying(false)};
 const stopVoices=()=>{for(const voice of voices.current)voice.stop();voices.current.clear();if(noteTimer.current)clearTimeout(noteTimer.current);noteTimer.current=null;if(mounted.current)setActiveNote(null)};
 const cancelMic=(discard:boolean)=>{request.current++;const active=capture.current;if(active){active.discard=discard;clearTimeout(active.timer);if(active.recorder.state!=='inactive')active.recorder.stop();for(const t of active.stream.getTracks())t.stop();capture.current=null}if(mounted.current)setMicOn(false)};
 const cancelNotes=()=>{recordStart.current=null;notes.current=[];if(noteTimer.current)clearTimeout(noteTimer.current);if(mounted.current)setRecording(false)};
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;stopPlay();stopVoices();cancelNotes();cancelMic(true);void ctx.current?.close().catch(()=>{})}},[]);
 useEffect(()=>{if(!open){stopPlay();stopVoices();cancelNotes();cancelMic(true)}},[open]);
 useEffect(()=>{const anySolo=tracks.some(t=>t.solo&&!t.muted);live.current.forEach((channel,i)=>{const t=tracks[i];if(t){channel.gain.gain.value=audibleTrack(t,anySolo)?t.gain:0;channel.pan.pan.value=t.pan}})},[tracks]);
 const withBusy=async(run:()=>Promise<void>)=>{if(lock.current)return;lock.current=true;setBusy(true);try{await run()}catch{if(mounted.current&&openRef.current)setStatus('Could not complete that audio operation. Check the audio format or browser permissions.')}finally{lock.current=false;if(mounted.current)setBusy(false)}};
 const addTrack=(buffer:AudioBuffer,name:string)=>{if(!mounted.current||!openRef.current)return;if(!Number.isFinite(buffer.duration)||buffer.duration<=0||buffer.duration>MAX_SECONDS){setStatus('Choose a clip no longer than two minutes.');return}setTracks(prev=>prev.length>=MAX_TRACKS?prev:[...prev,{id:crypto.randomUUID(),name,buffer,gain:.75,pan:0,solo:false,muted:false,offset:0}]);setStatus('Track added to your private session.')};
 const playNote=async(midi:number,instrument=patch)=>{
  try{const context=await ensureAudio();if(!openRef.current||!mounted.current||!master.current)return;
   const duration=instrument==='pad'?.7:instrument==='kick'||instrument==='snare'||instrument==='hat'?.16:.32;
   const note={midi,patch:instrument,at:0,duration};
   const voice=scheduleStudioNote(context,master.current,note,context.currentTime+.005);voices.current.add(voice);
   setTimeout(()=>{voice.stop();voices.current.delete(voice)},1500);
   if(recordStart.current!==null){const at=context.currentTime-recordStart.current;if(at<MAX_SECONDS-1&&notes.current.length<2000)notes.current.push({...note,at})}
   setActiveNote(midi);if(noteTimer.current)clearTimeout(noteTimer.current);noteTimer.current=setTimeout(()=>setActiveNote(null),150);
  }catch{setStatus('Your browser could not start audio. Try tapping a key again.')}
 };
 useEffect(()=>{if(!open)return;
  const key=(event:KeyboardEvent)=>{if(event.code==='Escape'){event.preventDefault();event.stopImmediatePropagation();closeRequest();return}if(event.target instanceof HTMLElement&&(/^(INPUT|SELECT|TEXTAREA)$/.test(event.target.tagName)||event.target.isContentEditable))return;const drum=DRUM_KEYS.findIndex(code=>code===event.code);if(drum>=0){event.preventDefault();event.stopImmediatePropagation();if(!event.repeat)void playNote(36+drum,DRUM_PATCHES[drum]);return}const index=KEYMAP.indexOf(event.code);if(index>=0){event.preventDefault();event.stopImmediatePropagation();if(!event.repeat)void playNote(NOTES[index])}};
  window.addEventListener('keydown',key,true);return()=>window.removeEventListener('keydown',key,true);
 },[open,patch,onClose,recording,micOn,busy]);
 const stopKeys=()=>{const captured=notes.current;recordStart.current=null;notes.current=[];setRecording(false);if(!captured.length){setStatus('No notes were recorded.');return}void withBusy(async()=>addTrack(await renderStudioNotes(captured),'Instrument take'))};
 const startKeys=()=>void withBusy(async()=>{if(tracksRef.current.length>=MAX_TRACKS||recordStart.current!==null||capture.current)return;const audio=await ensureAudio();if(!openRef.current)return;notes.current=[];recordStart.current=audio.currentTime;setRecording(true);setStatus('Recording keyboard and pad notes. Stop to add a track.')});
 const importAudio=(f:File)=>void withBusy(async()=>{if(tracksRef.current.length>=MAX_TRACKS)return;if(f.size>MAX_FILE){setStatus('Import a clip under 20 MB.');return}const audio=await ensureAudio();addTrack(await audio.decodeAudioData(await f.arrayBuffer()),f.name)});
 const startMic=()=>void withBusy(async()=>{
  if(capture.current||recordStart.current!==null||tracksRef.current.length>=MAX_TRACKS)return;
  if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==='undefined'){setStatus('Microphone capture is unavailable in this browser.');return}
  const generation=++request.current;await ensureAudio();const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
  if(generation!==request.current||!mounted.current||!openRef.current){stream.getTracks().forEach(t=>t.stop());return}
  let recorder:MediaRecorder;try{recorder=new MediaRecorder(stream)}catch(error){stream.getTracks().forEach(t=>t.stop());throw error}
  const chunks:Blob[]=[];const session={recorder,stream,timer:setTimeout(()=>cancelMic(false),60000),discard:false};
  capture.current=session;
  recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
  recorder.onerror=()=>{session.discard=true;cancelMic(true);if(mounted.current)setStatus('Microphone capture ended unexpectedly.')};
  recorder.onstop=()=>{clearTimeout(session.timer);stream.getTracks().forEach(t=>t.stop());if(capture.current===session)capture.current=null;if(mounted.current)setMicOn(false);if(session.discard||!mounted.current||!openRef.current||(generation!==request.current&&generation+1!==request.current))return;void withBusy(async()=>{const buffer=await ensureAudio();const decoded=await buffer.decodeAudioData(await new Blob(chunks,{type:recorder.mimeType}).arrayBuffer());if(generation===request.current||generation+1===request.current)addTrack(decoded,'Microphone take')})};
  try{recorder.start(250)}catch(error){cancelMic(true);throw error}
  setMicOn(true);setStatus('Microphone recording — maximum 60 seconds. Audio stays in this browser.');
 });
 const play=()=>void withBusy(async()=>{stopPlay();const audio=await ensureAudio();if(!openRef.current||!master.current)return;const current=tracksRef.current;if(!current.length)return;const solo=current.some(t=>t.solo&&!t.muted);const start=audio.currentTime+.05;
  live.current=current.map(t=>connectStudioTrack(audio,master.current!,t,solo,start));setPlaying(true);playTimer.current=setTimeout(stopPlay,Math.ceil((studioDuration(current)+.1)*1000))});
 const exportMix=()=>void withBusy(async()=>{const output=await renderStudioMix(tracksRef.current);if(!openRef.current)return;const url=URL.createObjectURL(new Blob([studioWav(output)],{type:'audio/wav'}));const link=document.createElement('a');link.href=url;link.download='troo-studio-mix.wav';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);setStatus('WAV mix rendered.')});
 if(!open)return null;
 const duration=Math.max(4,studioDuration(tracks)),editingDisabled=playing||recording||micOn||busy;
 return <section role="dialog" aria-modal="true" aria-label="TROO Studio private workstation" style={{position:'absolute',inset:'max(12px, 7%) max(12px, 7%)',display:'flex',flexDirection:'column',overflow:'hidden',background:'rgba(8,15,33,.97)',color:'#edf4ff',border:'1px solid #7396c7',borderRadius:16,boxShadow:'0 0 32px #7059dd55',backdropFilter:'blur(18px)',pointerEvents:'auto',fontFamily:'system-ui, sans-serif'}} onPointerDown={e=>e.stopPropagation()} onClick={e=>e.stopPropagation()}>
  <header style={{display:'flex',alignItems:'center',gap:12,padding:'15px 18px',borderBottom:'1px solid #343d60'}}><div style={{flex:1}}><strong style={{fontSize:20}}>TROO Studio DAW / {station==='booth'?'Vocal booth':station==='console'?'Control room':'Instrument station'}</strong><div style={{color:'#91b4cd',fontSize:12}}>Private practice · local audio only · download before leaving</div></div><button style={button} onClick={closeRequest}>Return to studio</button></header>
  <div style={{flex:1,overflow:'auto',padding:16,display:'grid',gap:16,alignContent:'start'}}>
   <div role="status" style={{fontSize:13,color:'#cbd7eb'}}>{status}</div>
   <div style={{display:'flex',flexWrap:'wrap',gap:8,alignItems:'center'}}><button style={playing?button:accent} disabled={!tracks.length||busy||recording||micOn} onClick={playing?stopPlay:play}>{playing?'Stop playback':'Play mix'}</button><button style={{...button,color:'#ff9daf'}} disabled={busy||micOn||playing||(!recording&&tracks.length>=MAX_TRACKS)} onClick={recording?stopKeys:startKeys}>{recording?'Stop instrument take':'Record instrument'}</button><button style={{...button,color:'#ff9daf'}} disabled={busy||recording||playing||(!micOn&&tracks.length>=MAX_TRACKS)} onClick={micOn?()=>cancelMic(false):startMic}>{micOn?'Stop microphone':'Record microphone'}</button><button style={button} disabled={editingDisabled||tracks.length>=MAX_TRACKS} onClick={()=>file.current?.click()}>Import own audio</button><input ref={file} type="file" accept="audio/*,.wav,.mp3,.m4a,.ogg,.webm" hidden onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)importAudio(f)}}/><button style={accent} disabled={!tracks.length||editingDisabled} onClick={exportMix}>Export WAV</button></div>
   <div><div style={heading}>Synthesizer</div><div style={{display:'flex',gap:8,margin:'9px 0',alignItems:'center',flexWrap:'wrap'}}>{(['keys','bass','pad','organ'] as const).map(p=><button key={p} style={p===patch?accent:button} onClick={()=>setPatch(p)}>{p[0].toUpperCase()+p.slice(1)}</button>)}<span style={{fontSize:12,color:'#a9b6d0'}}>Click keys or use A W S E D F T G Y H U J K O L P ;</span></div><div style={{display:'flex',minWidth:0,overflowX:'auto',height:105,borderRadius:7,background:'#0e1221',padding:4}}>{NOTES.map((n,i)=>{const black=NAMES[n%12].includes('♯');return <button aria-label={NAMES[n%12]+(Math.floor(n/12)-1)} key={n} style={{position:'relative',flex:black?'0 0 3%':'1 0 5%',minWidth:black?18:26,height:black?'62%':'100%',zIndex:black?2:1,marginLeft:black?'-1.5%':i&&NAMES[NOTES[i-1]%12].includes('♯')?'-1.5%':0,border:'1px solid #53617b',borderRadius:'0 0 5px 5px',background:activeNote===n?'#82dafa':black?'#27334d':'#e7effd',color:black?'#dfff':'#34415b',display:'flex',alignItems:'end',justifyContent:'center',paddingBottom:5,cursor:'pointer',fontSize:10}} onPointerDown={e=>{e.preventDefault();void playNote(n)}} onClick={e=>{if(e.detail===0)void playNote(n)}}>{NAMES[n%12]}</button>})}</div>
   <div style={{display:'flex',gap:8,marginTop:9}}>{DRUM_PATCHES.map((p,i)=><button key={p} style={{...button,borderColor:'#aa83ea',background:'#272344'}} onClick={()=>void playNote(36+i,p)}>{i+1} · {p.toUpperCase()}</button>)}<span style={{alignSelf:'center',fontSize:12,color:'#a9b6d0'}}>Play percussion with 1 / 2 / 3</span></div></div>
   <div><div style={{...heading,display:'flex',justifyContent:'space-between'}}>Timeline and mixer <span>{tracks.length}/{MAX_TRACKS} tracks · {format(studioDuration(tracks))}</span></div>{!tracks.length?<div style={{marginTop:10,border:'1px dashed #485776',borderRadius:9,padding:20,color:'#aab8d3',fontSize:13}}>Record an instrument take, capture your microphone, or import your own audio to begin.</div>:tracks.map(track=><div key={track.id} style={{border:'1px solid #33415e',borderRadius:9,padding:11,marginTop:8,background:'#141d32'}}><div style={{display:'flex',alignItems:'center',gap:9,flexWrap:'wrap',marginBottom:9}}><input aria-label="Track name" value={track.name} onChange={e=>update(track.id,{name:e.target.value.slice(0,80)})} style={{...button,flex:'1 1 140px',minWidth:0,padding:'5px 8px'}}/><button style={track.muted?accent:button} aria-pressed={track.muted} onClick={()=>update(track.id,{muted:!track.muted})}>Mute</button><button style={track.solo?accent:button} aria-pressed={track.solo} onClick={()=>update(track.id,{solo:!track.solo})}>Solo</button><button style={button} disabled={editingDisabled} onClick={()=>setTracks(prev=>prev.filter(t=>t.id!==track.id))}>Remove</button></div><div style={{display:'flex',justifyContent:'space-between',fontSize:10,color:'#a1b8d0',padding:'0 2px 3px'}}>{[0,.25,.5,.75,1].map(f=><span key={f}>{format(duration*f)}</span>)}</div><div style={{position:'relative',height:38,background:'repeating-linear-gradient(90deg,#20304c 0%,#20304c 24.7%,#526789 25%)',borderRadius:4,overflow:'hidden'}}><div style={{position:'absolute',left:(track.offset/duration*100)+'%',width:(track.buffer.duration/duration*100)+'%',height:'100%',background:'linear-gradient(90deg,#635bc7,#27889f)',borderRadius:4,fontSize:11,paddingLeft:4,whiteSpace:'nowrap',overflow:'hidden',opacity:track.muted?.4:1}}><ClipWaveform buffer={track.buffer}/><span style={{position:'relative',zIndex:1,background:'#152238cc',padding:'2px 4px'}}>{format(track.buffer.duration)}</span></div></div><div style={{display:'flex',flexWrap:'wrap',gap:15,fontSize:12,color:'#c7d3e7',marginTop:9}}><label>Start {format(track.offset)} <input aria-label="Clip start time" disabled={editingDisabled} type="range" min={0} max={60} step={.25} value={track.offset} onChange={e=>update(track.id,{offset:Number(e.target.value)})}/></label><label>Gain {Math.round(track.gain*100)}% <input type="range" min={0} max={1} step={.01} value={track.gain} onChange={e=>update(track.id,{gain:Number(e.target.value)})}/></label><label>Pan {track.pan===0?'C':track.pan<0?'L '+Math.round(-track.pan*100):'R '+Math.round(track.pan*100)} <input type="range" min={-1} max={1} step={.05} value={track.pan} onChange={e=>update(track.id,{pan:Number(e.target.value)})}/></label></div></div>)}</div>
  </div>
 </section>;
}

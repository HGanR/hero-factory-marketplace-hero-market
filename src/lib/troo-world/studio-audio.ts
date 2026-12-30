/** Private browser workstation. No automatic playback or external media. */
export type StudioPatch='keys'|'bass'|'pad'|'organ'|'kick'|'snare'|'hat';
export type StudioNote={midi:number;patch:StudioPatch;at:number;duration:number};
export type StudioTrack={id:string;name:string;buffer:AudioBuffer;gain:number;pan:number;muted:boolean;solo:boolean;offset:number};
export function midiFrequency(midi:number){return 440*Math.pow(2,(midi-69)/12)}
export function audibleTrack(track:Pick<StudioTrack,'muted'|'solo'>,anySolo:boolean){return !track.muted&&(!anySolo||track.solo)}
export function studioDuration(tracks:StudioTrack[]){return tracks.reduce((n,t)=>Math.max(n,t.offset+t.buffer.duration),0)}
/** Small synthetic instrument; notes are played only in response to the visitor. */
export function scheduleStudioNote(context:BaseAudioContext,destination:AudioNode,note:StudioNote,start:number){
 const duration=Math.min(15,Math.max(.06,note.duration));
 const end=start+duration;
 const voice=context.createGain();
 const attack=note.patch==='pad'?.09:.008,release=note.patch==='pad'?.25:.08;
 voice.gain.setValueAtTime(0,start);voice.gain.linearRampToValueAtTime(.15,start+Math.min(attack,duration/2));voice.gain.setValueAtTime(.15,end);voice.gain.linearRampToValueAtTime(0,end+release);voice.connect(destination);
 const nodes:AudioScheduledSourceNode[]=[];
 if(note.patch==='snare'||note.patch==='hat'){
  const size=Math.ceil(context.sampleRate*(note.patch==='hat'?.065:.16));
  const buffer=context.createBuffer(1,size,context.sampleRate),data=buffer.getChannelData(0);
  for(let i=0;i<size;i++)data[i]=(Math.random()*2-1)*Math.pow(1-i/size,3);
  const noise=context.createBufferSource(),filter=context.createBiquadFilter();noise.buffer=buffer;filter.type='highpass';filter.frequency.value=note.patch==='hat'?6500:1100;noise.connect(filter).connect(voice);noise.start(start);nodes.push(noise);
 }else{
  const osc=context.createOscillator();osc.type=note.patch==='bass'?'triangle':note.patch==='organ'?'sine':note.patch==='pad'?'sine':note.patch==='kick'?'sine':'triangle';
  osc.frequency.setValueAtTime(note.patch==='kick'?125:midiFrequency(note.midi),start);
  if(note.patch==='kick')osc.frequency.exponentialRampToValueAtTime(42,start+.10);
  osc.connect(voice);osc.start(start);osc.stop(end+release+.01);nodes.push(osc);
  if(note.patch==='organ'||note.patch==='pad'||note.patch==='keys'){
   const overtone=context.createOscillator(),level=context.createGain();overtone.type='sine';overtone.frequency.value=midiFrequency(note.midi)*(note.patch==='pad'?1.005:2);level.gain.value=.23;overtone.connect(level).connect(voice);overtone.start(start);overtone.stop(end+release+.01);nodes.push(overtone);
  }
 }
 return {stop:()=>{for(const n of nodes)try{n.stop()}catch{}voice.disconnect()}};
}
export function connectStudioTrack(context:BaseAudioContext,destination:AudioNode,track:StudioTrack,anySolo:boolean,when:number){
 const source=context.createBufferSource(),gain=context.createGain(),pan=context.createStereoPanner();
 source.buffer=track.buffer;gain.gain.value=audibleTrack(track,anySolo)?track.gain:0;pan.pan.value=track.pan;
 source.connect(gain).connect(pan).connect(destination);source.start(when+track.offset);
 return {source,gain,pan};
}
export async function renderStudioNotes(notes:StudioNote[],sampleRate=44100){
 const duration=notes.reduce((n,v)=>Math.max(n,v.at+v.duration+.35),0);
 if(!duration)throw new Error('No notes recorded.');
 const context=new OfflineAudioContext(2,Math.ceil(duration*sampleRate),sampleRate);
 for(const n of notes)scheduleStudioNote(context,context.destination,n,n.at);
 return context.startRendering();
}
export async function renderStudioMix(tracks:StudioTrack[],sampleRate=44100){
 const duration=studioDuration(tracks);if(!duration)throw new Error('Add a track first.');
 const context=new OfflineAudioContext(2,Math.ceil(duration*sampleRate),sampleRate);
 const master=context.createGain();master.gain.value=.8;master.connect(context.destination);
 const anySolo=tracks.some(t=>t.solo&&!t.muted);
 for(const track of tracks)connectStudioTrack(context,master,track,anySolo,0);
 return context.startRendering();
}
export function studioWav(buffer:Pick<AudioBuffer,'numberOfChannels'|'length'|'sampleRate'|'getChannelData'>){
 const channels=Math.min(2,buffer.numberOfChannels),bytes=buffer.length*channels*2;
 const data=new ArrayBuffer(44+bytes),v=new DataView(data);
 const text=(at:number,s:string)=>{for(let i=0;i<s.length;i++)v.setUint8(at+i,s.charCodeAt(i))};
 text(0,'RIFF');v.setUint32(4,36+bytes,true);text(8,'WAVE');text(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,channels,true);v.setUint32(24,buffer.sampleRate,true);v.setUint32(28,buffer.sampleRate*channels*2,true);v.setUint16(32,channels*2,true);v.setUint16(34,16,true);text(36,'data');v.setUint32(40,bytes,true);
 const input=Array.from({length:channels},(_,c)=>buffer.getChannelData(c));let offset=44;
 for(let i=0;i<buffer.length;i++)for(let c=0;c<channels;c++){const x=Math.max(-1,Math.min(1,input[c][i]));v.setInt16(offset,x<0?x*32768:x*32767,true);offset+=2}
 return data;
}

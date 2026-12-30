'use client';
import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
import {STUDIO_SLOT_MS,type StudioKind} from '@/lib/troo-world/studio-bookings';
const button={background:'#17384f',color:'#e8faff',border:'1px solid #73cbe9',borderRadius:7,padding:'8px 13px',cursor:'pointer'};
const input={width:'100%',background:'#0b172d',border:'1px solid #49618b',borderRadius:6,color:'#ecfaff',padding:8,boxSizing:'border-box' as const};
type Availability={status:'available'|'reserved-for-you'|'reserved';canBook:boolean;validUntil:number;slots:{start:string;mine:boolean}[]};
const endpoint=(studio:StudioKind)=>'/api/troo-world/studio-bookings?studio='+studio;
export function useStudioAvailability(studio:StudioKind){
 const [availability,setAvailability]=useState<Availability|null>(null);
 const current=useRef<Availability|null>(null),generation=useRef(0),controller=useRef<AbortController|null>(null);
 const refresh=useCallback(async()=>{
  const serial=++generation.current;controller.current?.abort();const c=new AbortController();controller.current=c;
  try{const response=await fetch(endpoint(studio),{cache:'no-store',credentials:'same-origin',signal:AbortSignal.any([c.signal,AbortSignal.timeout(7000)])});
   const data=await response.json();if(!response.ok||!['available','reserved-for-you','reserved'].includes(data.status)||!Number.isFinite(data.validUntil)||!Array.isArray(data.slots))throw Error('Unavailable');
   if(serial!==generation.current)return null;current.current=data;setAvailability(data);return data as Availability;
  }catch{if(serial===generation.current){current.current=null;setAvailability(null)}return null}
 },[studio]);
 useEffect(()=>{void refresh();const timer=setInterval(()=>void refresh(),10000);return()=>{clearInterval(timer);generation.current++;controller.current?.abort();current.current=null}},[refresh]);
 // A timer revokes even if a network request stalls or a booked slot begins.
 useEffect(()=>{if(!availability)return;const timer=setTimeout(()=>{if(current.current===availability){current.current=null;setAvailability(null)}},Math.max(0,availability.validUntil-Date.now()));return()=>clearTimeout(timer)},[availability]);
 return {availability,refresh,current};
}
export function studioCanUse(value:Availability|null){return !!value&&value.validUntil>Date.now()&&value.status!=='reserved'}
const fields=[['title','Project name'],['purpose','Purpose / deliverables'],['quantity','Number of NFTs (1 for a single item)'],['visualDirection','Artwork, theme and metadata requirements'],['delivery','Delivery expectations and target dates']] as const;
export default function StudioReservations({studio,onClose,availability,refresh}:{studio:StudioKind;onClose:()=>void;availability:Availability|null;refresh:()=>Promise<Availability|null>}){
 const [start,setStart]=useState(''),[brief,setBrief]=useState<Record<string,string>>({title:'',purpose:'',quantity:'1',visualDirection:'',delivery:'',rights:'Original or authorized assets',network:'Undecided'}),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const now=Date.now(),first=Math.floor(now/STUDIO_SLOT_MS)*STUDIO_SLOT_MS+STUDIO_SLOT_MS;
 const reserved=new Set(availability?.slots.map(s=>s.start));
 const options=Array.from({length:7*48},(_,i)=>new Date(first+i*STUDIO_SLOT_MS).toISOString()).filter(v=>!reserved.has(v));
 const submit=async(e:FormEvent<HTMLFormElement>)=>{e.preventDefault();if(busy||!availability?.canBook||!start)return;setBusy(true);setMessage('');
  try{const r=await fetch(endpoint(studio),{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify({studio,start,brief})});const d=await r.json();if(!r.ok)throw Error(d.error||'Reservation unavailable.');setMessage('Reserved '+new Date(d.start).toLocaleString()+'. Reference: '+d.id+(studio==='nft'?'. Your private brief is saved for the consultation. No minting or payment occurred.':'. Your slot lasts 30 minutes.'));setStart('');await refresh()}
  catch(error){setMessage(error instanceof Error?error.message:'Reservation unavailable.');await refresh()}finally{setBusy(false)}
 };
 useEffect(()=>{const handler=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.stopImmediatePropagation();onClose()}};window.addEventListener('keydown',handler,true);return()=>window.removeEventListener('keydown',handler,true)},[onClose]);
 return <section role="dialog" aria-modal="true" aria-label={studio==='nft'?'NFT consultation reservations':'Recording studio reservations'} style={{position:'absolute',left:'50%',top:'50%',transform:'translate(-50%,-50%)',width:'min(540px,94vw)',maxHeight:'86vh',overflow:'auto',padding:18,boxSizing:'border-box',color:'#e9f5ff',background:'rgba(9,18,36,.97)',border:'1px solid #7bc5ed',borderRadius:14,boxShadow:'0 0 32px #766afc55',pointerEvents:'auto',fontFamily:'system-ui,sans-serif'}} onPointerDown={e=>e.stopPropagation()} onClick={e=>e.stopPropagation()}>
 <header style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:10}}><strong style={{fontSize:20}}>{studio==='nft'?'NFT consultation':'Recording studio'}</strong><button style={button} onClick={onClose}>Return</button></header>
 <p>{availability?availability.status==='reserved'?'A session is in progress. Please reserve a later time.':availability.status==='reserved-for-you'?'Welcome to your reserved session.':'No current reservation.': 'Reservations are temporarily unavailable. No booking can be confirmed.'}</p>
 {availability&&!availability.canBook&&<p><a href="/login" style={{color:'#8fe6ff'}}>Sign in</a> with an approved account to book.</p>}
 {availability?.slots.some(s=>s.mine)&&<details><summary>Your reservations in the next 7 days</summary>{availability.slots.filter(s=>s.mine).map(s=><div key={s.start}>{new Date(s.start).toLocaleString()}</div>)}</details>}
 <form onSubmit={submit} style={{display:'grid',gap:10}}>
 <small>One reservation per studio per UTC day.</small><label>30-minute session (your local time)<select required style={input} value={start} onChange={e=>setStart(e.target.value)}><option value="">Choose an available time</option>{options.map(v=><option key={v} value={v}>{new Date(v).toLocaleString()}</option>)}</select></label>
 {(studio==='nft'?fields:fields.slice(0,2)).map(([key,label])=><label key={key}>{label}{key==='title'||key==='quantity'?<input required style={input} maxLength={key==='title'?160:5} value={brief[key]} onChange={e=>setBrief(p=>({...p,[key]:e.target.value}))}/>:<textarea required rows={2} style={input} maxLength={1000} value={brief[key]} onChange={e=>setBrief(p=>({...p,[key]:e.target.value}))}/>}</label>)}
 {studio==='nft'&&<><label>Artwork ownership<select style={input} value={brief.rights} onChange={e=>setBrief(p=>({...p,rights:e.target.value}))}>{['Original or authorized assets','Rights to be reviewed'].map(v=><option key={v}>{v}</option>)}</select></label><label>Preferred blockchain<select style={input} value={brief.network} onChange={e=>setBrief(p=>({...p,network:e.target.value}))}>{['Undecided','Polygon','Ethereum','Solana','XRPL'].map(v=><option key={v}>{v}</option>)}</select></label><small>Do not include wallet keys, passwords or financial credentials. This reserves a consultation and stores the brief; it does not mint assets or authorize charges.</small><a href="/dashboard/nft-studio" style={{color:'#90e6ff'}}>Open your existing NFT design workspace</a></>}
 <button disabled={busy||!availability?.canBook||!start} style={{...button,opacity:busy||!availability?.canBook||!start? .65:1}} type="submit">{busy?'Reserving…':'Reserve session'}</button>
 <div role="status" style={{overflowWrap:'anywhere',color:'#b4eaff'}}>{message}</div>
 </form></section>;
}

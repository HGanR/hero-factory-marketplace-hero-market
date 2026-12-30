'use client';
import {useEffect,useState} from 'react';
type Booking={id:string;studio:'nft'|'recording';start:string;userId:number;brief:Record<string,string>};
export default function StudioBookingInbox(){
 const [expanded,setExpanded]=useState(false),[bookings,setBookings]=useState<Booking[]>([]),[status,setStatus]=useState(''),[refresh,setRefresh]=useState(0);
 useEffect(()=>{if(!expanded)return;const controller=new AbortController();setStatus('Loading reservations…');
 fetch('/api/admin/troo-world/studio-bookings',{cache:'no-store',credentials:'same-origin',signal:controller.signal}).then(async r=>{const d=await r.json();if(!r.ok)throw Error(d.error);if(!controller.signal.aborted){setBookings(d.bookings);setStatus(d.bookings.length?'':'No recent or upcoming reservations.')}}).catch(e=>{if(!controller.signal.aborted){setBookings([]);setStatus(e.message||'Reservations unavailable.')}});return()=>controller.abort()},[expanded,refresh]);
 return <details className="rounded-lg border border-cyan-700 bg-slate-950/90 p-3 overflow-auto max-h-[40vh] shrink-0" open={expanded} onToggle={e=>setExpanded(e.currentTarget.open)}>
 <summary className="cursor-pointer text-cyan-200 font-semibold">Town studio reservations &amp; private service briefs</summary>
 <button type="button" className="border rounded px-2 py-1 my-2" onClick={()=>setRefresh(v=>v+1)}>Refresh</button><p role="status">{status}</p>
 {bookings.map(b=><details key={b.id} className="border border-slate-700 rounded p-2 my-2"><summary className="cursor-pointer">{b.studio==='nft'?'NFT consultation':'Recording session'} · {new Date(b.start).toLocaleString()} · {b.brief.title}</summary><p>Member #{b.userId} · {b.id}</p><dl>{Object.entries(b.brief).map(([key,value])=><div key={key} className="my-2"><dt className="text-cyan-200 font-semibold capitalize">{key}</dt><dd className="whitespace-pre-wrap break-words">{value}</dd></div>)}</dl></details>)}</details>
}

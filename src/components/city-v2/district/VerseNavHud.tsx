'use client';
import {useEffect,useState} from 'react';
import {GARAGE_BOUNDS} from '../../../lib/troo-world/troo-garage-geometry';
import VerseLayoutMap from './VerseLayoutMap';
import VerseWorldAtlas from './VerseWorldAtlas';
import {ROAD_RECTS,placementRect,baseAsset,type VerseLayout} from '../../../lib/troo-world/verse-layout';
import {gpsDestinations,MAP_PIN_DESTINATION,type GPSRoute} from '../../../lib/troo-world/verse-gps';
import type {Point} from '../../../lib/troo-world/district-layout';
import type {BuildingNames} from '../../../lib/troo-world/district-plan';
const btn='rounded-lg border border-cyan-700/70 bg-slate-950/85 px-3 py-2 text-sm font-semibold text-cyan-50 hover:border-cyan-300 disabled:opacity-40 disabled:cursor-not-allowed';
type Props={garage?:{available:boolean;onVisit?:()=>void};layout:VerseLayout;names:BuildingNames;position:Point;heading:number;showMini:boolean;open:boolean;onOpen:()=>void;onClose:()=>void;driving:boolean;canEdit:boolean;storageKey?:string;gps:GPSRoute|null;destination:string;pin?:Point;onDestination:(id:string)=>void;onPin:(p:Point)=>void;onClear:()=>void;onStart:()=>void;onStop:()=>void;autoActive:boolean;autoPending:boolean;notice:string;speed:number};
export default function VerseNavHud(p:Props){
 const [tab,setTab]=useState<'city'|'world'>('city');
 useEffect(()=>{if(p.open)setTab('city');},[p.open]);
 const range=70,x=p.position.x-range,z=p.position.z-range;
 return <>
 {p.showMini&&<button type="button" aria-label="Open navigation map" onClick={p.onOpen} className="absolute bottom-2 left-2 z-10 w-[88px] overflow-hidden rounded-xl border border-cyan-300/60 bg-[#07172b]/95 text-left shadow-lg sm:bottom-4 sm:left-4 sm:w-[150px]">
  <svg viewBox={`${x} ${z} ${range*2} ${range*2}`} className="block w-full bg-[#142936]" aria-hidden="true">
   {ROAD_RECTS.map((r,i)=><rect key={i} x={r.minX} y={r.minZ} width={r.maxX-r.minX} height={r.maxZ-r.minZ} fill="#536378" stroke="#263743" strokeWidth=".7"/>)}
   {p.layout.placements.filter(v=>v.enabled).map(v=>{const r=placementRect(v);return <rect key={v.id} x={r.minX} y={r.minZ} width={r.maxX-r.minX} height={r.maxZ-r.minZ} rx="1" fill={baseAsset(v.id)?.kind==='core'?'#607d83':'#345c71'} stroke="#b9e3ec" strokeWidth=".4"/>;})}
   {p.garage&&<rect x={GARAGE_BOUNDS.minX} y={GARAGE_BOUNDS.minZ} width={GARAGE_BOUNDS.maxX-GARAGE_BOUNDS.minX} height={GARAGE_BOUNDS.maxZ-GARAGE_BOUNDS.minZ} fill={p.garage.available?'#55338a':'#364151'} stroke="#c4b5fd" strokeWidth="1"/>}
   {p.gps&&<polyline points={p.gps.points.map(a=>a.x+','+a.z).join(' ')} fill="none" stroke="#56f7e2" strokeWidth="3.3" strokeLinejoin="round"/>}
   {p.gps&&<circle cx={p.gps.stop.x} cy={p.gps.stop.z} r="4" fill="#ff78bb" stroke="#fff"/>}
   <g transform={`translate(${p.position.x} ${p.position.z}) rotate(${-p.heading*180/Math.PI})`}><circle r="8" fill="#081a2d" stroke="#6cf1fb" strokeWidth="1.5"/><path d="M0 -6 L5 5 L0 2 L-5 5Z" fill="#e4fdff"/></g>
   <text x={x+8} y={z+12} fontSize="9" fill="#e6f8ff" fontWeight="bold">N</text>
  </svg><span className="flex items-center justify-between px-2 py-1 text-[10px] font-bold text-cyan-100 sm:text-xs">Navigate <span aria-hidden="true">↗</span></span>
 </button>}
 {p.open&&<div role="dialog" aria-modal="true" aria-label="TROO Navigation" className="fixed inset-0 z-[80] flex items-center justify-center bg-[#020617]/80 p-2 text-slate-100 backdrop-blur-sm sm:p-6" onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();p.onClose();}else if(e.key==='Tab'){const items=Array.from(e.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]),select:not([disabled]),a[href],[tabindex="0"]'));const first=items[0],last=items[items.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}}}>
 <div className="max-h-[94svh] w-full max-w-5xl overflow-y-auto rounded-2xl border border-cyan-300/40 bg-[#0a172c] p-3 shadow-[0_0_40px_rgba(34,211,238,.18)] sm:p-5">
  <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-lg font-semibold text-cyan-100">TROO Navigation</h2><span className="text-xs text-slate-300">{p.driving?'SUV · '+Math.round(Math.abs(p.speed)*2.23694)+' mph':'City explorer'}</span></div><div className="flex flex-wrap gap-2">{(p.autoActive||p.autoPending)&&<button className={btn+' border-amber-400 text-amber-100'} onClick={p.onStop}>Stop autopilot</button>}<button className={btn} aria-pressed={tab==='city'} onClick={()=>setTab('city')}>City Atlas</button><button className={btn} aria-pressed={tab==='world'} onClick={()=>setTab('world')}>Earth Atlas</button><button className={btn} aria-label="Close navigation" onClick={p.onClose} autoFocus>✕</button></div></div>
  {tab==='world'?<VerseWorldAtlas canEdit={p.canEdit} storageKey={p.storageKey} position={p.position}/>:<div className="grid gap-3 sm:grid-cols-[minmax(0,1.35fr)_minmax(220px,1fr)]">
   <div><VerseLayoutMap atlas layout={p.layout} garage={p.garage} names={p.names} selected={p.destination} position={p.position} heading={p.heading} route={p.gps?.points} pin={p.gps?.stop??p.pin} onSelect={p.onDestination} onPin={p.driving?p.onPin:undefined}/><p className="mt-1 text-xs text-slate-300">{p.driving?'Select a building or click a road to drop a destination pin.':'Board a vehicle to set a driving route.'}</p></div>
   <div className="space-y-3 rounded-xl border border-cyan-900/70 bg-[#12243a] p-3">
    {p.driving?<><label className="block text-sm font-semibold">Destination<select className="mt-1 w-full rounded-lg border border-cyan-700 bg-slate-950 p-2 text-sm" value={p.destination} onChange={e=>p.onDestination(e.target.value)}><option value="">Choose a destination</option>{p.destination===MAP_PIN_DESTINATION&&<option value={MAP_PIN_DESTINATION}>Selected map pin</option>}{gpsDestinations(p.layout,p.names).map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
    {p.gps?<div className="rounded-lg bg-slate-950/65 p-3"><strong className="text-cyan-100">{p.gps.name}</strong><p className="text-lg font-bold text-cyan-200">{Math.round(p.gps.distance)} m</p><p className="text-xs text-slate-300">{p.gps.instruction}</p></div>:<p className="text-sm text-slate-300">{p.destination?'No connected road route found. Choose a different pin or building.':'Select your destination to calculate a route.'}</p>}
    {p.autoActive||p.autoPending?<button className="w-full rounded-xl border border-amber-400 bg-amber-500/20 px-4 py-3 font-bold text-amber-100" onClick={p.onStop}>Stop autopilot</button>:<button className="w-full rounded-xl bg-cyan-300 px-4 py-3 font-bold text-[#092033] shadow-lg disabled:opacity-40" disabled={!p.gps||Math.abs(p.speed)>.3} onClick={p.onStart}>Engage TROO Autopilot</button>}
    <button className={btn+' w-full'} onClick={p.onClear} disabled={!p.destination}>Clear destination</button><p className="text-xs text-slate-300">Simulated driving only. Stop the SUV before engaging. Steering or throttle input returns control to you.</p></>:<p className="text-sm text-slate-300">Explore the city layout and world atlas. Entry to vehicles is limited to approved members.</p>}
    {p.garage&&<button className={btn+' w-full border-violet-400'} disabled={!p.garage.onVisit} onClick={p.garage.onVisit}>{p.driving?'Route to TROO Garage':'Visit TROO Garage'}</button>}
    {p.notice&&<p role="status" className="text-xs text-cyan-200">{p.notice}</p>}
   </div>
  </div>}
 </div>
 </div>}
 </>;
}

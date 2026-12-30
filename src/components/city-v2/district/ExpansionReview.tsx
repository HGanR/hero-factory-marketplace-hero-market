'use client';
import {useState} from 'react';
import {BLOCKS,buildingRect,type Point} from '../../../lib/troo-world/district-layout';
import {buildingName,type BuildingNames} from '../../../lib/troo-world/district-plan';
import {EXPANSION_BOUNDS,EXPANSION_ROADS,PARCELS,SOURCE_TOWN_REVISION,LEGACY_TOWN_ROUTE,POPULATED_ASSETS,type Parcel} from '../../../lib/troo-world/verse-expansion';
const colors={shared:'#729e96',member:'#bfa474',landmark:'#8199b0'};
const X=(x:number)=>425+x*1.8,Z=(z:number)=>420+z*1.8;
export default function ExpansionReview({position,heading,names,canFocus,onFocus,onVisit}:{position:Point;heading:number;names:BuildingNames;canFocus:boolean;onFocus:(parcel:Parcel)=>void;onVisit:(parcel:Parcel)=>void}){
 const [id,setId]=useState('airport');
 const parcel=PARCELS.find(p=>p.id===id)!;
 const populated=POPULATED_ASSETS.some(p=>p.id===parcel.id);
 function select(next:string){setId(next);}
 return <section className="space-y-4 rounded-2xl border border-cyan-800/40 bg-[#101d29] p-4">
  <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-xl font-semibold">TROO-VERSE · Expansion plan</h2><p className="text-sm text-slate-300">Original Meridian Boulevard surrounded by the saved TROO Town asset inventory (revision {SOURCE_TOWN_REVISION}).</p></div><span className="rounded-lg border border-cyan-800 px-3 py-2 text-xs text-cyan-200">410 × 443 m · private review</span></div>
  <div className="grid gap-5 lg:grid-cols-[minmax(0,1.7fr)_minmax(250px,1fr)]">
   <svg viewBox="0 0 850 855" className="w-full rounded-xl bg-[#101923]" role="group" aria-label="North-up expansion site plan">
    <rect x={X(EXPANSION_BOUNDS.minX)} y={Z(EXPANSION_BOUNDS.minZ)} width={410*1.8} height={443*1.8} rx="4" fill="#303f3d"/>
    {EXPANSION_ROADS.map((r,i)=><g key={i}><rect x={X(r.x-r.w/2)} y={Z(r.z-r.d/2)} width={r.w*1.8} height={r.d*1.8} fill="#18242e"/><path d={r.w>r.d?`M${X(r.x-r.w/2)} ${Z(r.z)}H${X(r.x+r.w/2)}`:`M${X(r.x)} ${Z(r.z-r.d/2)}V${Z(r.z+r.d/2)}`} stroke="#dbb96d" strokeWidth=".9" strokeDasharray="6 6"/></g>)}
    <rect x={X(-36)} y={Z(-71)} width={72*1.8} height={142*1.8} fill="#969687" stroke="#e9dcb8" strokeWidth="1.4"/>
    <rect x={X(-6.4)} y={Z(-71)} width={12.8*1.8} height={142*1.8} fill="#26333b"/>
    <rect x={X(-36)} y={Z(-41.2)} width={72*1.8} height={12.4*1.8} fill="#26333b"/>
    {BLOCKS.map(b=>{const r=buildingRect(b);return <g key={b.id}><rect x={X(r.minX)} y={Z(r.minZ)} width={(r.maxX-r.minX)*1.8} height={(r.maxZ-r.minZ)*1.8} rx="1" fill="#787d7d" stroke="#cbd7da"/><title>{buildingName(b,names)}</title></g>})}
    <text transform={`translate(${X(0)+4} ${Z(56)}) rotate(-90)`} fill="#f5e5bc" fontWeight="700" fontSize="10" letterSpacing=".8">MERIDIAN BOULEVARD</text>
    {PARCELS.map(p=>{const active=p.id===id;return <g key={p.id} role="button" tabIndex={0} aria-pressed={active} aria-label={p.name} className="cursor-pointer outline-none" onClick={()=>select(p.id)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select(p.id)}}}>
      <rect x={X(p.x-p.w/2)} y={Z(p.z-p.d/2)} width={p.w*1.8} height={p.d*1.8} rx="3" fill={colors[p.kind]} fillOpacity={active?1:.7} stroke={active?'#7cfde5':'#b6c9cb'} strokeWidth={active?3:1} strokeDasharray={POPULATED_ASSETS.some(a=>a.id===p.id)?undefined:'4 3'}/>
      {p.id==='airport'&&<><rect x={X(-145)} y={Z(-178)} width={290*1.8} height="18" rx="1" fill="#28333a"/><path d={`M${X(-142)} ${Z(-173)}H${X(142)}`} stroke="#f4e3b5" strokeDasharray="15 8" strokeWidth="2"/></>}
      {p.name.split(' ').reduce<string[]>((lines,word)=>{const last=lines[lines.length-1];if(last&&(last+' '+word).length<=15){lines[lines.length-1]=last+' '+word;}else lines.push(word);return lines;},[]).map((line,i,lines)=><text key={i} x={X(p.x)} y={Z(p.z)+(i-(lines.length-1)/2)*13+4} textAnchor="middle" fill="#fff" fontWeight="600" fontSize={p.id==='airport'?17:12}>{line}</text>)}
     </g>})}
    <circle cx={X(position.x)} cy={Z(position.z)} r="6" fill="#f8ce77" stroke="#fff4d7" strokeWidth="1.6" pointerEvents="none"/><path d={`M${X(position.x)} ${Z(position.z)}l${-Math.sin(heading)*10} ${-Math.cos(heading)*10}`} stroke="#fff4d7" strokeWidth="2" pointerEvents="none"/>
    <text x="425" y="20" textAnchor="middle" fontSize="13" fill="#d9e5ea">NORTH ↑</text>
   </svg>
   <div className="space-y-3"><h3 className="text-lg font-semibold">Building directory</h3><div className="flex flex-wrap gap-2 text-xs"><span className="text-emerald-200">■ Original model / reserved lot</span><span className="text-amber-200">■ Member lot reserved</span><span className="text-sky-200">■ Legacy landmark reserved</span></div>
    <label className="block text-sm">Select a parcel<select value={id} onChange={e=>select(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 p-2">{PARCELS.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
    <div className="rounded-lg border border-slate-700 p-3"><strong>{parcel.name}</strong><p className="mt-1 text-sm text-slate-300">{parcel.w} × {parcel.d} m review lot</p><p className="mt-2 text-xs text-slate-300">{parcel.kind==='member'?'A published member placement exists in the original town. The lot is reserved; no member model, ownership or identity is copied.':parcel.kind==='landmark'?'Original landmark uses the existing town runtime. Its new parcel is reserved until that renderer is integrated.':populated?'Original model is present in the expanded city. Walk to its exterior; interior and service wiring remain in TROO Town.':'Model not yet available; parcel remains reserved.'}</p></div>
    <button disabled={!canFocus} className="rounded-lg bg-cyan-300 px-4 py-2 font-semibold text-slate-950 disabled:opacity-40" onClick={()=>onFocus(parcel)}>Orbit around parcel</button>
    <button disabled={!canFocus||!populated} className="rounded-lg border border-cyan-500 px-4 py-2 font-semibold text-cyan-100 disabled:opacity-40" onClick={()=>onVisit(parcel)}>Walk to building</button>
    <a href={LEGACY_TOWN_ROUTE} className="block text-sm text-cyan-300 hover:underline">Visit original TROO Town for existing services →</a>
    <p className="text-xs text-slate-400">The combined preview loads thirteen original model placements including TROO Center. Five legacy landmarks and two member parcels remain reserved. Bus routes, airport operations and property signage remain in the original town.</p>
   </div>
  </div>
  <p className="text-xs text-slate-400">Do not start WebGL on a device that has experienced a GPU crash. The map is available without GPU initialization. This plan is a versioned private review, not a published city.</p>
 </section>;
}

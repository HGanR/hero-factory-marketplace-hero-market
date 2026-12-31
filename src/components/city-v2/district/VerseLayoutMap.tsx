'use client';
import {AIRPORT_VIEWING_APRON,AIRPORT_DROPOFFS,AIRPORT_HELIPAD,EXPANSION_BOUNDS,PARCELS} from '../../../lib/troo-world/verse-expansion';
import {assetDisplayName,ROAD_RECTS,placementRect,baseAsset,intersects,findPlacement,transformPoint,streetDefinitions,streetName,type VerseLayout} from '../../../lib/troo-world/verse-layout';
import type {Point} from '../../../lib/troo-world/district-layout';
import type {BuildingNames} from '../../../lib/troo-world/district-plan';
const B=EXPANSION_BOUNDS, W=B.maxX-B.minX,H=B.maxZ-B.minZ;
export default function VerseLayoutMap({layout,selected,names,position,heading=0,onSelect,onPlace,onPin,pin,route}:{layout:VerseLayout;selected:string;names?:BuildingNames;position?:Point;heading?:number;onSelect:(id:string)=>void;onPlace?:(p:Point)=>void;onPin?:(p:Point)=>void;pin?:Point;route?:readonly Point[]}){
 const airport=findPlacement(layout,'airport'),aircraft=transformPoint(AIRPORT_VIEWING_APRON,airport);
 return <svg viewBox={`${B.minX-7} ${B.minZ-7} ${W+14} ${H+14}`} className="w-full max-h-[760px] rounded-xl bg-[#101e29]" aria-label="North-up TROO-VERSE layout" role="group" onClick={e=>{
  if(!onPlace&&!onPin)return;const svg=e.currentTarget,matrix=svg.getScreenCTM();if(!matrix)return;
  const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse());(onPlace??onPin)?.({x:Math.round(p.x*2)/2,z:Math.round(p.y*2)/2});
 }}>
  <rect x={B.minX} y={B.minZ} width={W} height={H} rx="2" fill="#344740"/>
  {PARCELS.map(p=><rect key={p.id} x={p.x-p.w/2} y={p.z-p.d/2} width={p.w} height={p.d} rx="1" fill={p.model?'#566960':p.kind==='member'?'#806f4a':'#526572'} stroke="#8aaca1" strokeWidth=".4" strokeDasharray={p.model?undefined:'2 2'}/>)}
  {ROAD_RECTS.map((r,i)=><g key={i}><rect x={r.minX} y={r.minZ} width={r.maxX-r.minX} height={r.maxZ-r.minZ} fill="#26333e" stroke="#a6a594" strokeWidth=".7"/><path d={(r.maxX-r.minX)>(r.maxZ-r.minZ)?`M${r.minX} ${(r.minZ+r.maxZ)/2}H${r.maxX}`:`M${(r.minX+r.maxX)/2} ${r.minZ}V${r.maxZ}`} stroke="#d7bb72" strokeWidth=".5" strokeDasharray="3 3"/></g>)}
  {streetDefinitions().map(s=><text key={s.id} x={s.axis==='x'?(s.min+s.max)/2:s.fixed} y={s.axis==='x'?s.fixed-1:(s.min+s.max)/2} transform={s.axis==='z'?`rotate(-90 ${s.fixed} ${(s.min+s.max)/2})`:undefined} fill="#b7f3ff" stroke="#182a37" strokeWidth=".5" paintOrder="stroke" textAnchor="middle" fontSize="3.4" pointerEvents="none">{streetName(layout,s)}</text>)}
  {layout.placements.filter(p=>p.enabled).map(p=>{const a=baseAsset(p.id)!,r=placementRect(p),active=p.id===selected,name=names?.[p.id]??assetDisplayName(layout,p.id);return <g key={p.id} role="button" tabIndex={0} aria-label={name} aria-pressed={active} className="cursor-pointer outline-none" onClick={e=>{if(onPlace)return;e.stopPropagation();onSelect(p.id);}} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onSelect(p.id);}}}>
   <title>{name} · {p.x}, {p.z} m</title>
   <rect x={r.minX} y={r.minZ} width={r.maxX-r.minX} height={r.maxZ-r.minZ} rx="1" fill={active?'#438e8a':a.kind==='core'?'#7c8588':'#536f8b'} stroke={active?'#9affef':'#d3e4e4'} strokeWidth={active?1.8:.6}/>
   <text x={(r.minX+r.maxX)/2} y={(r.minZ+r.maxZ)/2} textAnchor="middle" dominantBaseline="middle" fill="#fff" fontSize={a.id==='airport'?8:Math.min(5.5,(r.maxX-r.minX)*1.5/Math.max(name.length,1))} fontWeight="600" pointerEvents="none">{name}</text>
  </g>})}
  {PARCELS.filter(p=>!p.model&&!layout.placements.some(v=>v.enabled&&intersects(placementRect(v),{minX:p.x-p.w/2,maxX:p.x+p.w/2,minZ:p.z-p.d/2,maxZ:p.z+p.d/2}))).map(p=><text key={p.id} x={p.x} y={p.z} textAnchor="middle" fill="#cfdbd8" fontSize="4.8" pointerEvents="none">{p.name}</text>)}
  {airport.enabled&&<g pointerEvents="none"><circle cx={aircraft.x} cy={aircraft.z} r="4.5" fill="#eac778" stroke="#fff" strokeWidth=".7"/><text x={aircraft.x} y={aircraft.z+1.65} textAnchor="middle" fontSize="5.5" fontWeight="700" fill="#1a2630">A</text><text x={aircraft.x} y={aircraft.z+10} textAnchor="middle" fontSize="4.2" fill="#eff7ff">AIRLINER</text></g>}
  <g pointerEvents="none"><rect x={AIRPORT_HELIPAD.x-10} y={AIRPORT_HELIPAD.z-10} width="20" height="20" rx="1" fill="#344753" stroke="#dce9db" strokeWidth=".7"/><text x={AIRPORT_HELIPAD.x} y={AIRPORT_HELIPAD.z+2.5} textAnchor="middle" fontSize="8" fontWeight="700" fill="#f0f6ef">H</text><text x={AIRPORT_HELIPAD.x} y={AIRPORT_HELIPAD.z+15} textAnchor="middle" fontSize="4.2" fill="#eff7ff">HELIPAD</text></g>
  <g pointerEvents="none">{Object.entries(AIRPORT_DROPOFFS).map(([id,b])=><g key={id}><rect x={b.x-b.w/2} y={b.z-b.d/2} width={b.w} height={b.d} rx=".8" fill="#30515b" stroke="#9ce8e1" strokeWidth=".8"/><text x={b.stop.x} y={b.stop.z+1.7} textAnchor="middle" fontSize="4.5" fontWeight="700" fill="#f0ffff">P</text><title>{id==='terminal'?'Airport terminal drop-off':'Helicopter drop-off'}</title></g>)}</g>
  {route&&route.length>0&&<polyline points={route.map(p=>p.x+','+p.z).join(' ')} fill="none" stroke="#40f5cf" strokeWidth="2.1" strokeLinejoin="round" pointerEvents="none"/>}
  <text x="0" y={B.minZ+5} fill="#edf7f8" fontSize="5" textAnchor="middle">NORTH ↑</text>
  {pin&&<g pointerEvents="none"><circle cx={pin.x} cy={pin.z} r="4.5" fill="#e54da9" stroke="#fff" strokeWidth="1"/><path d={`M${pin.x} ${pin.z+3}v5`} stroke="#ff9dd5" strokeWidth="2"/><title>Selected road pin</title></g>}
  {position&&<g pointerEvents="none"><circle cx={position.x} cy={position.z} r="2.7" fill="#ffce7b" stroke="#fff" strokeWidth=".7"/><path d={`M${position.x} ${position.z}l${-Math.sin(heading)*5} ${-Math.cos(heading)*5}`} stroke="#fff" strokeWidth="1"/></g>}
 </svg>
}

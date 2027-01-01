'use client';
import {useState,useRef,useEffect,type PointerEvent as ReactPointerEvent} from 'react';
import {GARAGE_BOUNDS,GARAGE_APRON} from '../../../lib/troo-world/troo-garage-geometry';
import {AIRPORT_PEDESTRIAN_SOLIDS,HELIPAD_SUPPORT_BOUNDS,AIRPORT_VIEWING_APRON,AIRPORT_DROPOFFS,AIRPORT_HELIPAD,EXPANSION_BOUNDS,PARCELS} from '../../../lib/troo-world/verse-expansion';
import {assetDisplayName,ROAD_RECTS,placementRect,baseAsset,intersects,findPlacement,transformPoint,streetDefinitions,streetName,type VerseLayout} from '../../../lib/troo-world/verse-layout';
import type {Point} from '../../../lib/troo-world/district-layout';
import type {BuildingNames} from '../../../lib/troo-world/district-plan';

const ATLAS_MARKERS:Record<string,{
  symbol:string;
  color:string;
}>={
  sovereign:{symbol:'ID',color:'#a78bfa'},
  'seal-maker':{symbol:'S',color:'#a78bfa'},
  ai:{symbol:'AI',color:'#22d3ee'},
  airport:{symbol:'✈',color:'#fbbf24'},
  'smart-trust':{symbol:'T',color:'#60a5fa'},
  nft:{symbol:'N',color:'#c084fc'},
  recording:{symbol:'R',color:'#f472b6'},
  tax:{symbol:'$',color:'#34d399'},
  center:{symbol:'C',color:'#94a3b8'}
};

const B=EXPANSION_BOUNDS, W=B.maxX-B.minX,H=B.maxZ-B.minZ;
export default function VerseLayoutMap({layout,selected,names,position,heading=0,onSelect,onPlace,onPin,pin,route,atlas=false,garage}:{garage?:{available:boolean;onVisit?:()=>void};atlas?:boolean;layout:VerseLayout;selected:string;names?:BuildingNames;position?:Point;heading?:number;onSelect:(id:string)=>void;onPlace?:(p:Point)=>void;onPin?:(p:Point)=>void;pin?:Point;route?:readonly Point[]}){
 const [zoom,setZoom]=useState(1);

 const atlasSvg=useRef<SVGSVGElement>(null);

 const pointers=useRef(
   new Map<number,{x:number;y:number}>()
 );

 const gestureMoved=useRef(false);

 const gestureOrigin=useRef({x:0,y:0});

 useEffect(()=>{
   const svg=atlasSvg.current;
   if(!atlas||!svg)return;

   const wheel=(e:WheelEvent)=>{
     e.preventDefault();

     const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?400:1);

     setZoom(z=>Math.max(
       1,Math.min(8,z*Math.exp(-delta*.002))
     ));
   };

   svg.addEventListener('wheel',wheel,{passive:false});

   return ()=>{
     svg.removeEventListener('wheel',wheel);
     pointers.current.clear();
     gestureMoved.current=false;
   };
 },[atlas]);
 const [query,setQuery]=useState('');
 const destinations=layout.placements
   .filter(p=>p.enabled)
   .map(p=>({
     id:p.id,
     x:p.x,
     z:p.z,
     name:p.id==='sovereign'
       ?'TROO ID'
       :(names?.[p.id]??assetDisplayName(layout,p.id))
   }))
   .filter(p=>p.name.toLowerCase().includes(query.trim().toLowerCase()))
   .sort((a,b)=>a.name.localeCompare(b.name));
 const [center,setCenter]=useState<Point>({
   x:(B.minX+B.maxX)/2,
   z:(B.minZ+B.maxZ)/2
 });

 const scale=atlas?zoom:1;
 const vw=(W+14)/scale;
 const vh=(H+14)/scale;

 const clampCenter=(p:Point):Point=>({
   x:Math.max(B.minX-7+vw/2,Math.min(B.maxX+7-vw/2,p.x)),
   z:Math.max(B.minZ-7+vh/2,Math.min(B.maxZ+7-vh/2,p.z))
 });

 const focus=atlas?clampCenter(center):{
   x:(B.minX+B.maxX)/2,
   z:(B.minZ+B.maxZ)/2
 };

 const pan=(dx:number,dz:number)=>
   setCenter(raw=>{
     const p=clampCenter(raw);
     return clampCenter({
       x:p.x+dx*vw,
       z:p.z+dz*vh
     });
   });

 /* ATLAS_GESTURE_HANDLERS */

 const pointerDown=(e:ReactPointerEvent<SVGSVGElement>)=>{
   if(!atlas||e.button!==0)return;

   const points=pointers.current;

   if(points.size===0){
     gestureMoved.current=false;
     gestureOrigin.current={x:e.clientX,y:e.clientY};
   }

   points.set(e.pointerId,{x:e.clientX,y:e.clientY});

   if(points.size>1){
     gestureMoved.current=true;
   }
 };

 const pointerMove=(e:ReactPointerEvent<SVGSVGElement>)=>{
   if(!atlas)return;

   const points=pointers.current;
   const previous=points.get(e.pointerId);

   if(!previous)return;

   const next={x:e.clientX,y:e.clientY};

   const before=Array.from(points.values());

   points.set(e.pointerId,next);

   const after=Array.from(points.values());

   if(points.size>=2){
     gestureMoved.current=true;

     const oldDistance=Math.hypot(
       before[0].x-before[1].x,
       before[0].y-before[1].y
     );

     const newDistance=Math.hypot(
       after[0].x-after[1].x,
       after[0].y-after[1].y
     );

     if(oldDistance>2&&newDistance>2){
       const ratio=newDistance/oldDistance;

       setZoom(z=>Math.max(1,Math.min(8,z*ratio)));
     }

     return;
   }

   if(Math.hypot(
     next.x-gestureOrigin.current.x,
     next.y-gestureOrigin.current.y
   )>5){
     gestureMoved.current=true;
   }

   if(!gestureMoved.current)return;

   if(!e.currentTarget.hasPointerCapture(e.pointerId)){
     e.currentTarget.setPointerCapture(e.pointerId);
   }

   const matrix=e.currentTarget.getScreenCTM();

   if(!matrix)return;

   const inverse=matrix.inverse();

   const a=new DOMPoint(previous.x,previous.y)
     .matrixTransform(inverse);

   const b=new DOMPoint(next.x,next.y)
     .matrixTransform(inverse);

   setCenter(raw=>{
     const p=clampCenter(raw);

     return clampCenter({
       x:p.x+a.x-b.x,
       z:p.z+a.y-b.y
     });
   });
 };

 const pointerEnd=(e:ReactPointerEvent<SVGSVGElement>)=>{
   pointers.current.delete(e.pointerId);

   if(e.currentTarget.hasPointerCapture(e.pointerId)){
     e.currentTarget.releasePointerCapture(e.pointerId);
   }
 };

 const reset=()=>{
   setZoom(1);
   setCenter({
     x:(B.minX+B.maxX)/2,
     z:(B.minZ+B.maxZ)/2
   });
 };

 const control='rounded-lg border border-slate-600/80 bg-slate-900/80 px-2.5 py-2 text-xs font-semibold text-slate-100 transition-colors hover:border-cyan-300 hover:bg-cyan-950 focus-visible:ring-2 focus-visible:ring-cyan-400 disabled:opacity-40';

 const airport=findPlacement(layout,'airport'),aircraft=transformPoint(AIRPORT_VIEWING_APRON,airport);
 return <div className={atlas?"relative space-y-2 isolate":undefined}>
 {atlas&&<div className="rounded-xl border border-slate-700 bg-slate-950/90 p-3">
   <label className="block text-xs font-semibold tracking-widest text-cyan-300">
     FIND A DESTINATION
     <input
       type="search"
       value={query}
       onChange={e=>setQuery(e.target.value)}
       placeholder="Search buildings..."
       className="mt-2 w-full rounded-lg border border-slate-600 bg-slate-900 px-3 py-2 text-sm text-white outline-none focus:border-cyan-400"
     />
   </label>
   {query.trim()&&<div className="mt-2 max-h-44 space-y-1 overflow-y-auto">
     {destinations.length===0&&
       <p className="p-2 text-sm text-slate-400">
         No matching destinations.
       </p>}
     {destinations.map(d=><button
       key={d.id}
       type="button"
       onClick={()=>{
         onSelect(d.id);
         setCenter({x:d.x,z:d.z});
         setZoom(3);
         setQuery('');
       }}
       className="block w-full rounded-lg border border-slate-700 px-3 py-2 text-left text-sm text-slate-100 hover:border-cyan-400 hover:bg-cyan-950"
     >{d.name}</button>)}
   </div>}
 </div>}
 <svg
  ref={atlas?atlasSvg:undefined}
  style={atlas?{touchAction:'none',userSelect:'none'}:undefined}
  onPointerDown={atlas?pointerDown:undefined}
  onPointerMove={atlas?pointerMove:undefined}
  onPointerUp={atlas?pointerEnd:undefined}
  onPointerCancel={atlas?pointerEnd:undefined}
  onLostPointerCapture={atlas?pointerEnd:undefined}
  onPointerLeave={atlas?e=>{
    if(!e.currentTarget.hasPointerCapture(e.pointerId))
      pointerEnd(e);
  }:undefined}
  onClickCapture={atlas?e=>{
    if(gestureMoved.current&&e.detail!==0){
      e.preventDefault();
      e.stopPropagation();
    }
  }:undefined}
  viewBox={`${focus.x-vw/2} ${focus.z-vh/2} ${vw} ${vh}`} className={`w-full max-h-[760px] rounded-xl ${atlas?"bg-[#0b1017] border border-slate-700 cursor-grab active:cursor-grabbing":"bg-[#101e29]"}`} aria-label="North-up TROO-VERSE layout" role="group" onClick={e=>{
  if(!onPlace&&!onPin)return;const svg=e.currentTarget,matrix=svg.getScreenCTM();if(!matrix)return;
  const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse());(onPlace??onPin)?.({x:Math.round(p.x*2)/2,z:Math.round(p.y*2)/2});
 }}>
  <rect x={B.minX} y={B.minZ} width={W} height={H} rx="2" fill={atlas?"#141b23":"#344740"}/>
  {PARCELS.map(p=><rect key={p.id} x={p.x-p.w/2} y={p.z-p.d/2} width={p.w} height={p.d} rx="1" fill={atlas?(p.kind==='member'?'#252333':p.id==='forest'?'#192d29':'#202832'):(p.model?'#566960':p.kind==='member'?'#806f4a':'#526572')} stroke={atlas?"#303b46":"#8aaca1"} strokeWidth=".4" strokeDasharray={p.model?undefined:'2 2'}/>)}
  {ROAD_RECTS.map((r,i)=><g key={i}><rect x={r.minX} y={r.minZ} width={r.maxX-r.minX} height={r.maxZ-r.minZ} fill={atlas?"#303b48":"#26333e"} stroke={atlas?"#657282":"#a6a594"} strokeWidth=".7"/><path d={(r.maxX-r.minX)>(r.maxZ-r.minZ)?`M${r.minX} ${(r.minZ+r.maxZ)/2}H${r.maxX}`:`M${(r.minX+r.maxX)/2} ${r.minZ}V${r.maxZ}`} stroke={atlas?"#85909d":"#d7bb72"} strokeWidth=".5" strokeDasharray="3 3"/></g>)}
  {streetDefinitions().map(s=><text key={s.id} x={s.axis==='x'?(s.min+s.max)/2:s.fixed} y={s.axis==='x'?s.fixed-1:(s.min+s.max)/2} transform={s.axis==='z'?`rotate(-90 ${s.fixed} ${(s.min+s.max)/2})`:undefined} fill={atlas?"#c0cad6":"#b7f3ff"} stroke={atlas?"#202832":"#182a37"} strokeWidth=".5" paintOrder="stroke" textAnchor="middle" fontSize={atlas?4.3:3.4} pointerEvents="none">{streetName(layout,s)}</text>)}
  {layout.placements.filter(p=>p.enabled).map(p=>{const a=baseAsset(p.id)!,r=placementRect(p),active=p.id===selected,name=atlas&&p.id==="sovereign"?"TROO ID":(names?.[p.id]??assetDisplayName(layout,p.id)),featured=atlas&&(p.id==='sovereign'||p.id==='seal-maker');return <g key={p.id} role="button" tabIndex={0} aria-label={name} aria-pressed={active} className="cursor-pointer outline-none" onClick={e=>{if(onPlace)return;e.stopPropagation();onSelect(p.id);}} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onSelect(p.id);}}}>
   <title>{`${name} · ${p.x}, ${p.z} m`}</title>
   <rect x={r.minX} y={r.minZ} width={r.maxX-r.minX} height={r.maxZ-r.minZ} rx="1" fill={atlas?(active?(p.id==='airport'?'#203641':'#164e63'):featured?'#302447':a.kind==='core'?'#303c49':'#283744'):(active?'#438e8a':a.kind==='core'?'#7c8588':'#536f8b')} stroke={atlas?(active?'#67e8f9':featured?'#a78bfa':'#627487'):(active?'#9affef':'#d3e4e4')} strokeWidth={active?1.8:featured?1.2:.6}/>
   <text x={(r.minX+r.maxX)/2} y={(r.minZ+r.maxZ)/2} textAnchor="middle" dominantBaseline="middle" fill="#fff" fontSize={a.id==='airport'?8:atlas?Math.min(6.5,(r.maxX-r.minX)*1.8/Math.max(name.length,1)):Math.min(5.5,(r.maxX-r.minX)*1.5/Math.max(name.length,1))} fontWeight="600" pointerEvents="none">{name}</text>

   {atlas&&ATLAS_MARKERS[p.id]&&
     <g
       transform={'translate('+((r.minX+r.maxX)/2)+' '+(r.minZ+4)+')'}
       pointerEvents="none"
     >
       <path
         d="M0 6 C-2 3 -5 0 -5 -4 A5 5 0 0 1 5 -4 C5 0 2 3 0 6Z"
         fill={ATLAS_MARKERS[p.id].color}
         stroke="#101923"
         strokeWidth=".6"
       />
       <circle cy="-4" r="3.6" fill="#101923"/>
       <text
         y="-2.9"
         textAnchor="middle"
         fontSize="3.1"
         fontWeight="700"
         fill={ATLAS_MARKERS[p.id].color}
       >{ATLAS_MARKERS[p.id].symbol}</text>
     </g>
   }
</g>})}
  {PARCELS.filter(p=>!p.model&&!layout.placements.some(v=>v.enabled&&intersects(placementRect(v),{minX:p.x-p.w/2,maxX:p.x+p.w/2,minZ:p.z-p.d/2,maxZ:p.z+p.d/2}))).map(p=><text key={p.id} x={p.x} y={p.z} textAnchor="middle" fill="#cfdbd8" fontSize="4.8" pointerEvents="none">{p.name}</text>)}

  {/* ATLAS_AIRPORT_INFRASTRUCTURE */}
  {atlas&&airport.enabled&&<g pointerEvents="none">
    {AIRPORT_PEDESTRIAN_SOLIDS.map((b,i)=>{
      const corners=[
        {x:b.minX,z:b.minZ},
        {x:b.maxX,z:b.minZ},
        {x:b.maxX,z:b.maxZ},
        {x:b.minX,z:b.maxZ}
      ].map(p=>transformPoint(p,airport));

      const center=transformPoint({
        x:(b.minX+b.maxX)/2,
        z:(b.minZ+b.maxZ)/2
      },airport);

      const labels=[
        'TERMINAL',
        'TOWER',
        'JET BRIDGE',
        'GROUND SERVICE',
        'AIRCRAFT'
      ];

      return <g key={i}>
        <polygon
          points={corners.map(p=>p.x+','+p.z).join(' ')}
          fill={i===0?'#304759':i===1?'#52647a':'#475569'}
          stroke={i===0?'#7dd3fc':'#94a3b8'}
          strokeWidth=".65"
        />
        {i<2&&<text
          x={center.x}
          y={center.z+(i===1?7:0)}
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize={i===0?4.5:3.5}
          fontWeight="700"
          fill="#e2e8f0"
          stroke="#101923"
          strokeWidth=".5"
          paintOrder="stroke"
        >{labels[i]}</text>}
        <title>{labels[i]}</title>
      </g>;
    })}
    <rect
      x={HELIPAD_SUPPORT_BOUNDS.minX}
      y={HELIPAD_SUPPORT_BOUNDS.minZ}
      width={HELIPAD_SUPPORT_BOUNDS.maxX-HELIPAD_SUPPORT_BOUNDS.minX}
      height={HELIPAD_SUPPORT_BOUNDS.maxZ-HELIPAD_SUPPORT_BOUNDS.minZ}
      fill="#304759"
      stroke="#64748b"
      strokeWidth=".6"
    />
    <circle
      cx={AIRPORT_HELIPAD.x}
      cy={AIRPORT_HELIPAD.z}
      r={AIRPORT_HELIPAD.radius+1}
      fill="none"
      stroke="#5eead4"
      strokeWidth=".8"
      strokeDasharray="2 1"
    />
  </g>}

  {airport.enabled&&<g pointerEvents="none"><circle cx={aircraft.x} cy={aircraft.z} r="4.5" fill="#eac778" stroke="#fff" strokeWidth=".7"/><text x={aircraft.x} y={aircraft.z+1.65} textAnchor="middle" fontSize="5.5" fontWeight="700" fill="#1a2630">A</text><text x={aircraft.x} y={aircraft.z+10} textAnchor="middle" fontSize="4.2" fill="#eff7ff">AIRLINER</text></g>}
  <g pointerEvents="none"><rect x={AIRPORT_HELIPAD.x-10} y={AIRPORT_HELIPAD.z-10} width="20" height="20" rx="1" fill="#344753" stroke="#dce9db" strokeWidth=".7"/><text x={AIRPORT_HELIPAD.x} y={AIRPORT_HELIPAD.z+2.5} textAnchor="middle" fontSize="8" fontWeight="700" fill="#f0f6ef">H</text><text x={AIRPORT_HELIPAD.x} y={AIRPORT_HELIPAD.z+15} textAnchor="middle" fontSize="4.2" fill="#eff7ff">HELIPAD</text></g>
  <g pointerEvents="none">{Object.entries(AIRPORT_DROPOFFS).map(([id,b])=><g key={id}><rect x={b.x-b.w/2} y={b.z-b.d/2} width={b.w} height={b.d} rx=".8" fill="#30515b" stroke="#9ce8e1" strokeWidth=".8"/><text x={b.stop.x} y={b.stop.z+1.7} textAnchor="middle" fontSize="4.5" fontWeight="700" fill="#f0ffff">P</text><title>{id==='terminal'?'Airport terminal drop-off':'Helicopter drop-off'}</title></g>)}</g>
  {garage&&<g role={garage.onVisit?'button':undefined} tabIndex={garage.onVisit?0:undefined} aria-label="TROO Garage near NFT Studio" className={garage.onVisit?'cursor-pointer outline-none focus-visible:opacity-70':''} onClick={e=>{if(!garage.onVisit)return;e.stopPropagation();garage.onVisit();}} onKeyDown={e=>{if(garage.onVisit&&(e.key==='Enter'||e.key===' ')){e.preventDefault();e.stopPropagation();garage.onVisit();}}}>
   <title>{garage.available?'TROO Garage · east of NFT Studio':'TROO Garage · unavailable'}</title>
   <rect x={GARAGE_APRON.minX} y={GARAGE_APRON.minZ} width={GARAGE_APRON.maxX-GARAGE_APRON.minX} height={GARAGE_APRON.maxZ-GARAGE_APRON.minZ} fill="#536378" stroke="#67e8f9" strokeWidth=".6"/>
   <rect x={GARAGE_BOUNDS.minX} y={GARAGE_BOUNDS.minZ} width={GARAGE_BOUNDS.maxX-GARAGE_BOUNDS.minX} height={GARAGE_BOUNDS.maxZ-GARAGE_BOUNDS.minZ} rx="1" fill={garage.available?'#33205a':'#364151'} stroke={garage.available?'#a78bfa':'#94a3b8'} strokeWidth="1.3"/>
   <text x={(GARAGE_BOUNDS.minX+GARAGE_BOUNDS.maxX)/2} y={GARAGE_BOUNDS.minZ+14} textAnchor="middle" fill="#fff" fontSize="8" fontWeight="700">P</text>
   <text x={(GARAGE_BOUNDS.minX+GARAGE_BOUNDS.maxX)/2} y={GARAGE_BOUNDS.minZ+22} textAnchor="middle" fill="#e9d5ff" fontSize="4" fontWeight="700">TROO</text>
   <text x={(GARAGE_BOUNDS.minX+GARAGE_BOUNDS.maxX)/2} y={GARAGE_BOUNDS.minZ+28} textAnchor="middle" fill="#e9d5ff" fontSize="4" fontWeight="700">GARAGE</text>
  </g>}
  {route&&route.length>0&&<polyline points={route.map(p=>p.x+','+p.z).join(' ')} fill="none" stroke={atlas?"#22d3ee":"#40f5cf"} strokeWidth={atlas?3.2:2.1} strokeLinejoin="round" pointerEvents="none"/>}
  <text x="0" y={B.minZ+5} fill="#edf7f8" fontSize="5" textAnchor="middle">NORTH ↑</text>
  {pin&&<g pointerEvents="none"><circle cx={pin.x} cy={pin.z} r="4.5" fill="#e54da9" stroke="#fff" strokeWidth="1"/><path d={`M${pin.x} ${pin.z+3}v5`} stroke="#ff9dd5" strokeWidth="2"/><title>Selected road pin</title></g>}

  {/* ATLAS_VISITOR_DIRECTION */}
  {atlas&&position&&<g
    transform={'translate('+position.x+' '+position.z+')'}
    pointerEvents="none"
  >
    <circle r="8" fill="#22d3ee" opacity=".12"/>
    <circle r="5.8" fill="#22d3ee" opacity=".2"/>
    <g transform={'rotate('+(-heading*180/Math.PI)+')'}>
      <path
        d="M0 -7 L4.5 5 L0 2.5 L-4.5 5 Z"
        fill="#22d3ee"
        stroke="#ffffff"
        strokeWidth=".8"
        strokeLinejoin="round"
      />
    </g>
    <title>Current location</title>
  </g>}
  {!atlas&&position&&<g pointerEvents="none"><circle cx={position.x} cy={position.z} r={atlas?3.5:2.7} fill={atlas?"#22d3ee":"#ffce7b"} stroke="#fff" strokeWidth=".7"/><path d={`M${position.x} ${position.z}l${-Math.sin(heading)*5} ${-Math.cos(heading)*5}`} stroke="#fff" strokeWidth="1"/></g>}
 </svg>
 {atlas&&<div className="absolute bottom-3 right-3 z-10 flex max-w-[calc(100%-1.5rem)] flex-col items-end gap-2 rounded-xl border border-cyan-400/20 bg-slate-950/85 p-2 shadow-xl backdrop-blur-md">
   <div className="flex flex-wrap items-center gap-1">
     <button type="button" className={control}
       aria-label="Zoom out"
       disabled={zoom<=1}
       onClick={()=>setZoom(z=>Math.max(1,z/1.5))}>−</button>
     <span className="px-2 text-xs text-cyan-200">
       {zoom.toFixed(1)}×
     </span>
     <button type="button" className={control}
       aria-label="Zoom in"
       disabled={zoom>=8}
       onClick={()=>setZoom(z=>Math.min(8,z*1.5))}>+</button>
   </div>
   <div className="flex items-center gap-1">
     <button type="button" className={control} disabled={zoom<=1}
       aria-label="Pan west" onClick={()=>pan(-.25,0)}>←</button>
     <button type="button" className={control} disabled={zoom<=1}
       aria-label="Pan north" onClick={()=>pan(0,-.25)}>↑</button>
     <button type="button" className={control} disabled={zoom<=1}
       aria-label="Pan south" onClick={()=>pan(0,.25)}>↓</button>
     <button type="button" className={control} disabled={zoom<=1}
       aria-label="Pan east" onClick={()=>pan(.25,0)}>→</button>
   </div>
   <div className="flex flex-wrap gap-1">
     {position&&<button type="button" className={control}
       onClick={()=>{setCenter(position);setZoom(4);}}>
       Locate me
     </button>}
     <button type="button" className={control}
       onClick={reset}>Full city</button>
   </div>
 </div>}
 </div>
}

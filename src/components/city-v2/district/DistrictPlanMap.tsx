'use client';
import {useId,useState} from 'react';
import {BLOCKS,buildingRect,DISTRICT_LIMIT,PARKED_CARS,SPAWN,TREE_POINTS,type Point} from '../../../lib/troo-world/district-layout';
import {buildingName,type BuildingNames} from '../../../lib/troo-world/district-plan';
const X=(x:number)=>320+x*4,Z=(z:number)=>328+z*4;
const shorten=(s:string)=>s.length>22?s.slice(0,21)+'…':s;
export default function DistrictPlanMap({names,position,heading,selected,onSelect}:{names:BuildingNames;position:Point;heading:number;selected:string;onSelect:(id:string)=>void}){
 const id=useId(),[focused,setFocused]=useState(''),within=position.x>=DISTRICT_LIMIT.minX&&position.x<=DISTRICT_LIMIT.maxX&&position.z>=DISTRICT_LIMIT.minZ&&position.z<=DISTRICT_LIMIT.maxZ;
 return <svg viewBox="0 0 640 660" className="mx-auto max-h-[680px] w-full rounded-xl bg-[#111d27]" role="group" aria-labelledby={id}>
  <title id={id}>North-up Meridian Boulevard building plan; choose a building to edit its name</title>
  <rect x={X(DISTRICT_LIMIT.minX)} y={Z(DISTRICT_LIMIT.minZ)} width="288" height="568" rx="2" fill="#b8b5a6"/>
  <rect x={X(-6.4)} y="44" width="51.2" height="568" fill="#343d46"/>
  <rect x="176" y={Z(-41.2)} width="288" height="49.6" fill="#343d46"/>
  <path d="M318 44V160 M322 44V160 M318 216V612 M322 216V612 M176 188H291 M349 188H464" stroke="#d6bb70" strokeWidth="1.5" strokeDasharray="9 7"/>
  {[-42.5,-27.5].flatMap(z=>[-5.5,-4.35,-3.2,-2.05,-.9,.25,1.4,2.55,3.7,4.85].map(x=><rect key={x+','+z} x={X(x-.335)} y={Z(z-1.7)} width="2.68" height="13.6" fill="#e5e4d9"/>))}
  {TREE_POINTS.map((p,i)=><g key={i}><circle cx={X(p.x)} cy={Z(p.z)} r="5.8" fill="#365e49" stroke="#779078" strokeWidth="1"/><circle cx={X(p.x)-1} cy={Z(p.z)-1.4} r="3" fill="#75966a"/></g>)}
  {PARKED_CARS.map((p,i)=><g key={i}><rect x={X(p.x)-3.6} y={Z(p.z)-8.2} width="7.2" height="16.4" rx="2" fill={['#547993','#d3d0bc','#a96760','#707e85','#547993'][i]}/><rect x={X(p.x)-2.3} y={Z(p.z)-3.2} width="4.6" height="6.4" rx="1" fill="#233d4e"/></g>)}
  {BLOCKS.map(b=>{const r=buildingRect(b),x=X(r.minX),y=Z(r.minZ),w=(r.maxX-r.minX)*4,h=(r.maxZ-r.minZ)*4,active=selected===b.id||focused===b.id,left=b.side===-1,labelX=left?162:478,labelY=Z(b.z);
   const name=buildingName(b,names);
   return <g role="button" tabIndex={0} aria-label={name+', '+b.floors+' floors, '+(b.interior?'walk-in ground floor':'exterior only')} aria-pressed={selected===b.id} key={b.id} className="cursor-pointer outline-none" onFocus={()=>setFocused(b.id)} onBlur={()=>setFocused('')} onClick={()=>onSelect(b.id)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onSelect(b.id);}}}>
    <title>{name} · {b.floors} floors</title>
    <rect x={x+3} y={y+4} width={w} height={h} rx="3" fill="#18242b" opacity=".55"/>
    <rect x={x} y={y} width={w} height={h} rx="3" fill={b.interior?'#517f79':b.style==='brick'?'#936e58':b.style==='glass'?'#54778e':'#8e8776'} stroke={active?'#72f4e2':'#d3d0bb'} strokeWidth={active?3:1}/>
    <rect x={x+6} y={y+6} width={w-12} height={h-12} rx="2" fill="none" stroke="#e3e3d0" opacity=".45"/>
    <rect x={x+12} y={y+13} width="15" height="10" rx="1" fill="#34414a" opacity=".65"/>
    <text x={x+w/2} y={y+h/2+6} fill="#f4f3e8" fontSize="20" textAnchor="middle" fontWeight="600">{b.floors}F</text>
    {b.interior&&<circle cx={X(b.side*11)} cy={Z(b.z)} r="4" fill="#54dcba" stroke="#274239" strokeWidth="1"/>}
    <path d={`M${left?x:x+w} ${labelY}H${left?labelX+5:labelX-5}`} stroke={active?'#72f4e2':'#a9bdc8'}/>
    <text x={labelX} y={labelY-4} fill={active?'#72f4e2':'#e5edf0'} fontSize="12" fontWeight="600" textAnchor={left?'end':'start'}>{shorten(name)}</text>
    <text x={labelX} y={labelY+13} fill="#a7bbc4" fontSize="11" textAnchor={left?'end':'start'}>{b.interior?'Walk-in ground floor':b.floors+' floors · exterior'}</text>
   </g>;
  })}
  <text transform="translate(311 461) rotate(-90)" fill="#d2d8dd" fontWeight="600" fontSize="9" letterSpacing="1.6">MERIDIAN BOULEVARD</text>
  {within&&<><circle cx={X(position.x)} cy={Z(position.z)} r="5.3" fill="#f8ce77" stroke="#fff4d7" strokeWidth="1.6" pointerEvents="none"/>
  <path d={`M${X(position.x)} ${Z(position.z)}l${-Math.sin(heading)*9} ${-Math.cos(heading)*9}`} stroke="#fff4d7" strokeWidth="2" pointerEvents="none"/></>}
  <text x="320" y="28" textAnchor="middle" fill="#a7bbc4" fontSize="11">NORTH ↑</text>
  <text x="320" y="637" textAnchor="middle" fill="#a7bbc4" fontSize="11">72 × 142 m · {!within?'Visitor in expanded city':position.x===SPAWN.x&&position.z===SPAWN.z?'Visitor arrival':'Visitor position'}</text>
 </svg>;
}

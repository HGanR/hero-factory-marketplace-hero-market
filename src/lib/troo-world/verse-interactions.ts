import type {Point,Rect} from './district-layout';
import {baseAsset,findPlacement,placementRect,type VerseLayout} from './verse-layout';
/** Explicit service destinations: no fabricated route, no access override. */
export const SERVICE_ENTRANCES:Readonly<Record<string,{href:string;action:string}>>={
 'stadium':{href:'/troo-verse?destination=stadium',action:'Enter original stadium'},
 'troothhurtz':{href:'/troo-verse?destination=executive-office',action:'Enter executive office'},
 'veritas':{href:'/veritas-3d/veritas-3d.html',action:'Enter School of Veritas'},
 'nft':{href:'/dashboard/nft-studio',action:'Open NFT Studio'},
 'smart-trust':{href:'/smart-trust',action:'Open Smart Trust'},
 'tax':{href:'/for-tax-professionals',action:'Open tax services'},
 'seal-maker':{href:'/seal-maker',action:'Open Seal Maker'},
 'sovereign':{href:'/troo-town?destination=sovereign-id',action:'Enter Sovereign ID showroom'},
 'recording':{href:'/troo-town?destination=recording-studio',action:'Enter recording showroom'},
 'ai':{href:'/app/agents',action:'Open AI Agent Studio'},
 'center':{href:'/dashboard',action:'Open service dashboard'},
};
export const distanceToFootprint=(point:Point,b:Rect)=>Math.hypot(point.x-Math.max(b.minX,Math.min(b.maxX,point.x)),point.z-Math.max(b.minZ,Math.min(b.maxZ,point.z)));
export function nearbyEntrance(p:Point,layout:VerseLayout){
 return layout.placements.filter(a=>a.enabled&&(a.id==='airport'||SERVICE_ENTRANCES[a.id]))
 .map(a=>({id:a.id,distance:distanceToFootprint(p,a.id==='airport'?terminalFootprint(layout):placementRect(a))})).filter(a=>a.distance<=5).sort((a,b)=>a.distance-b.distance)[0]?.id??null;
}
/** Terminal only, never treat the entire runway as the passenger entrance. */
export function terminalFootprint(layout:VerseLayout):Rect{
 const p=findPlacement(layout,'airport'),a=baseAsset('airport')!;
 const x=0-a.x,z=-134.3-a.z,c=Math.cos(p.rotation*Math.PI/180),s=Math.sin(p.rotation*Math.PI/180);
 const cx=p.x+x*c+z*s,cz=p.z-x*s+z*c;
 const hx=Math.abs(c)*45.6+Math.abs(s)*8.4,hz=Math.abs(s)*45.6+Math.abs(c)*8.4;
 return {minX:cx-hx,maxX:cx+hx,minZ:cz-hz,maxZ:cz+hz};
}

/** Resolve only an unambiguous airport placement from the existing public snapshot. */
export function sharedAirportDestinations(layout:unknown):unknown{
 if(layout==null)return [];
 if(typeof layout!=='object'||!Array.isArray((layout as {imports?:unknown}).imports))throw Error('Invalid airport schedule');
 const airports=(layout as {imports:unknown[]}).imports.filter(p=>p&&typeof p==='object'&&typeof (p as {glbUrl?:unknown}).glbUrl==='string'&&(p as {glbUrl:string}).glbUrl.split(/[?#]/)[0]==='/models/world-assets/airport_cycle_30min.glb') as {destinations?:unknown}[];
 if(airports.length>1)throw Error('Ambiguous airport schedule');
 return airports[0]?.destinations??[];
}

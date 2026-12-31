import {BLOCKS,buildingRect,entryWalls,furnishings,localRect,SHELTER,SOLIDS,PARKED_CARS,SPAWN,type Point,type Rect} from './district-layout';
import {AIRPORT_DROPOFFS,AIRPORT_PEDESTRIAN_SOLIDS,TURN_CLEARANCES,AIRPORT_HELIPAD,HELIPAD_SUPPORT_BOUNDS,EXPANSION_BOUNDS,EXPANSION_ROADS,PARCELS,POPULATED_ASSETS} from './verse-expansion';

export const CORE_ROADS=[{x:0,z:0,w:12.8,d:146},{x:0,z:-35,w:72,d:12.4}] as const;
export const ROAD_SPECS=[...CORE_ROADS,...EXPANSION_ROADS];
export const ROAD_RECTS=[...ROAD_SPECS,...TURN_CLEARANCES,...Object.values(AIRPORT_DROPOFFS)].map(r=>({minX:r.x-r.w/2,maxX:r.x+r.w/2,minZ:r.z-r.d/2,maxZ:r.z+r.d/2}));
export const EXPANSION_MODEL_BOUNDS:Readonly<Record<string,Rect>>={
 'veritas':{minX:51,maxX:105,minZ:179,maxZ:203},
 'troothhurtz':{minX:-94,maxX:-62,minZ:178,maxZ:206},
 'stadium':{minX:-180,maxX:-134,minZ:169,maxZ:215},
 'forest':{minX:66.0,maxX:90.0,minZ:115.0,maxZ:145.0},
 'nft':{minX:145.76,maxX:168.24,minZ:-75.38,maxZ:-50.62},
 'recording':{minX:-88.94,maxX:-67.06,minZ:-11.23,maxZ:11.23},
 'storefront-a':{minX:-84.76,maxX:-71.3,minZ:56.29,maxZ:73.66},
 'storefront-b':{minX:71.3,maxX:84.76,minZ:56.34,maxZ:73.71},
 'storefront-c':{minX:-88.37,maxX:-67.66,minZ:116.65,maxZ:143.36},
 'tax':{minX:147.5,maxX:166.5,minZ:-12.51,maxZ:12.51},
 'ai':{minX:-177.11,maxX:-136.89,minZ:-21.0,maxZ:21.0},
 'airport':{minX:-147.0,maxX:147.0,minZ:-196.04,maxZ:-125.96},
 'center':{minX:-88.96,maxX:-67.02,minZ:-84.0,maxZ:-42.02},
 'seal-maker':{minX:-172.48,maxX:-141.52,minZ:-84.0,maxZ:-42.0},
 'smart-trust':{minX:58.95,maxX:97.05,minZ:-84.0,maxZ:-42.0},
 'sovereign':{minX:62.7,maxX:93.3,minZ:-21.0,maxZ:21.0},
};

export type Placement=Point&{id:string;rotation:0|90|180|270;enabled:boolean};
export type StreetDefinition={id:string;axis:'x'|'z';fixed:number;min:number;max:number;name:string};
const streetDefaults:Record<string,string>={'z:0':'Meridian Boulevard','x:-35':'Meridian Cross Street','x:-116':'Airport Avenue','x:-98':'North Gateway','x:-208':'Runway Road','x:33':'Central Cross Street','x:98':'South Avenue','x:162':'Horizon Avenue','x:220':'South Gateway','z:-197':'West Perimeter Road','z:197':'East Perimeter Road','z:-117':'West Avenue','z:-42':'West Meridian Avenue','z:42':'East Meridian Avenue','z:117':'East Avenue'};
/** Stable IDs follow each continuous named alignment, independent of layout placements. */
export function streetDefinitions():StreetDefinition[]{
 const merged=new Map<string,StreetDefinition>();
 for(const r of ROAD_SPECS){const axis=r.w>r.d?'x':'z',fixed=axis==='x'?r.z:r.x,center=axis==='x'?r.x:r.z,length=axis==='x'?r.w:r.d,id=axis+':'+fixed;
  const prev=merged.get(id);if(prev){prev.min=Math.min(prev.min,center-length/2);prev.max=Math.max(prev.max,center+length/2);}
  else merged.set(id,{id,axis,fixed,min:center-length/2,max:center+length/2,name:streetDefaults[id]??'Street '+fixed});
 }
 return [...merged.values()].sort((a,b)=>a.id.localeCompare(b.id));
}
export const streetName=(layout:VerseLayout,s:StreetDefinition)=>layout.streetNames?.[s.id]??s.name;
export type VerseLayout={version:1;revision:number;placements:Placement[];streetNames?:Record<string,string>};
export const layoutKey=(userId:number|string)=>'troo-verse:layout:v1:'+userId;
export const CORE_ASSETS=BLOCKS.map(b=>{const bounds=buildingRect(b);return {id:b.id,name:b.name,x:(bounds.minX+bounds.maxX)/2,z:b.z,bounds,kind:'core' as const}});
export const LANDMARK_IDS=['troothhurtz','veritas','stadium'] as const;
export const VERSE_ASSETS=[...CORE_ASSETS,...[...POPULATED_ASSETS,...LANDMARK_IDS.map(id=>({id}))].map(a=>{const p=PARCELS.find(p=>p.id===a.id)!;return {id:p.id,name:p.name,x:p.x,z:p.z,bounds:EXPANSION_MODEL_BOUNDS[p.id],kind:'model' as const};})];
export const baseAsset=(id:string)=>VERSE_ASSETS.find(a=>a.id===id);
export function defaultVerseLayout():VerseLayout{return {version:1,revision:0,placements:VERSE_ASSETS.map(a=>({id:a.id,x:a.x,z:a.z,rotation:0,enabled:true}))};}
export const findPlacement=(layout:VerseLayout,id:string)=>layout.placements.find(p=>p.id===id)!;
export function transformPoint(point:Point,placement:Placement):Point{
 const a=baseAsset(placement.id)!;const x=point.x-a.x,z=point.z-a.z;
 switch(placement.rotation){case 90:return {x:placement.x+z,z:placement.z-x};case 180:return {x:placement.x-x,z:placement.z-z};case 270:return {x:placement.x-z,z:placement.z+x};default:return {x:placement.x+x,z:placement.z+z};}
}
export function transformRect(r:Rect,p:Placement):Rect{
 const a=transformPoint({x:r.minX,z:r.minZ},p),b=transformPoint({x:r.maxX,z:r.maxZ},p);
 return {minX:Math.min(a.x,b.x),maxX:Math.max(a.x,b.x),minZ:Math.min(a.z,b.z),maxZ:Math.max(a.z,b.z)};
}
export function placementRect(p:Placement){return transformRect(baseAsset(p.id)!.bounds,p);}
export function blockSolids(b:(typeof BLOCKS)[number]):Rect[]{return b.interior?[...entryWalls(b),...furnishings(b).map(f=>localRect(b,f.x,f.z,f.w,f.d))]:[buildingRect(b)];}
const buildingSolidCount=BLOCKS.reduce((sum,b)=>sum+blockSolids(b).length,0);
// Keep the shelter on the sidewalk rather than in the new cross street.
export const VERSE_SHELTER={...SHELTER,minZ:SHELTER.minZ+14,maxZ:SHELTER.maxZ+14};
export const HELIPAD_RESERVE={minX:AIRPORT_HELIPAD.x-11,maxX:AIRPORT_HELIPAD.x+11,minZ:AIRPORT_HELIPAD.z-11,maxZ:AIRPORT_HELIPAD.z+11};
export const STREET_SOLIDS=[VERSE_SHELTER,HELIPAD_SUPPORT_BOUNDS,...SOLIDS.slice(1+buildingSolidCount).filter(r=>!PARKED_CARS.some(p=>r.minX===p.x-1.04&&r.maxX===p.x+1.04&&r.minZ===p.z-2.35&&r.maxZ===p.z+2.35))];
export const intersects=(a:Rect,b:Rect,pad=0)=>a.minX<b.maxX+pad&&a.maxX>b.minX-pad&&a.minZ<b.maxZ+pad&&a.maxZ>b.minZ-pad;
export const inside=(r:Rect,p:Point)=>p.x>=r.minX&&p.x<=r.maxX&&p.z>=r.minZ&&p.z<=r.maxZ;
export function modelSolids(layout:VerseLayout){
 return layout.placements.filter(p=>p.enabled).flatMap(p=>{const b=BLOCKS.find(b=>b.id===p.id);return b?blockSolids(b).map(r=>transformRect(r,p)):p.id==='airport'?AIRPORT_PEDESTRIAN_SOLIDS.map(r=>transformRect(r,p)):[placementRect(p)];});
}
export function validateVerseLayout(value:unknown):VerseLayout{
 if(!value||typeof value!=='object')throw Error('Invalid city layout.');
 const v=value as Partial<VerseLayout>;
 if(v.version!==1||!Number.isSafeInteger(v.revision)||v.revision!<0||!Array.isArray(v.placements)||(v.placements.length!==VERSE_ASSETS.length&&v.placements.length!==VERSE_ASSETS.length-LANDMARK_IDS.length))throw Error('Invalid city layout version or inventory.');
 const seen=new Set<string>();
 const placements=v.placements.map(p=>{
  if(!p||!baseAsset(p.id)||seen.has(p.id)||typeof p.enabled!=='boolean'||![p.x,p.z].every(Number.isFinite)||!([0,90,180,270] as number[]).includes(p.rotation))throw Error('Invalid building placement.');
  seen.add(p.id);return {id:p.id,x:p.x,z:p.z,rotation:p.rotation,enabled:p.enabled};
 });
 // Upgrade only the exact previous inventory; never reset saved placements or street names.
 if(placements.length!==VERSE_ASSETS.length){
  if(VERSE_ASSETS.some(a=>!LANDMARK_IDS.some(id=>id===a.id)&&!seen.has(a.id))||LANDMARK_IDS.some(id=>seen.has(id)))throw Error('Invalid legacy inventory.');
  for(const id of LANDMARK_IDS){const a=baseAsset(id)!;const candidate:Placement={id,x:a.x,z:a.z,rotation:0,enabled:true};const b=placementRect(candidate);candidate.enabled=!placements.some(p=>p.enabled&&intersects(placementRect(p),b,.8));placements.push(candidate);}
 }
 const occupied:Rect[]=[];
 for(const p of placements){
  if(!p.enabled)continue;
  const bounds=placementRect(p),a=baseAsset(p.id)!;
  if(bounds.minX<EXPANSION_BOUNDS.minX+.5||bounds.maxX>EXPANSION_BOUNDS.maxX-.5||bounds.minZ<EXPANSION_BOUNDS.minZ+.5||bounds.maxZ>EXPANSION_BOUNDS.maxZ-.5)throw Error(a.name+' is outside the city.');
  if(ROAD_RECTS.some(r=>intersects(bounds,r,.45)))throw Error(a.name+' would block a street. Choose a clear lot.');
  if(intersects(bounds,HELIPAD_RESERVE,.5))throw Error(a.name+' would block the airport helipad.');
  if(occupied.some(r=>intersects(bounds,r,.8))||STREET_SOLIDS.some(r=>intersects(bounds,r,.4)))throw Error(a.name+' overlaps another asset or street fixture.');
  if(inside({minX:bounds.minX-1,maxX:bounds.maxX+1,minZ:bounds.minZ-1,maxZ:bounds.maxZ+1},SPAWN))throw Error(a.name+' blocks the visitor arrival.');
  occupied.push(bounds);
 }
 const streetNames:Record<string,string>={};
 if(v.streetNames!==undefined){if(!v.streetNames||typeof v.streetNames!=='object'||Array.isArray(v.streetNames))throw Error('Invalid street names.');
  const allowed=new Set(streetDefinitions().map(s=>s.id));
  for(const [id,name] of Object.entries(v.streetNames)){if(!allowed.has(id)||typeof name!=='string'||name.trim().length<1||name.trim().length>36||/[\u0000-\u001f\u007f]/.test(name))throw Error('Street names must contain 1–36 printable characters.');streetNames[id]=name.trim();}
 }
 return {version:1,revision:v.revision!,placements,...(Object.keys(streetNames).length?{streetNames}:{})};
}
type StorageLike=Pick<Storage,'getItem'|'setItem'>;
export function readVerseLayout(storage:Pick<Storage,'getItem'>,key:string){const raw=storage.getItem(key);return raw===null?defaultVerseLayout():parseVerseLayout(raw);}
export function parseVerseLayout(raw:string){if(raw.length>24000)throw Error('City backup is too large.');return validateVerseLayout(JSON.parse(raw));}
export function saveVerseLayout(storage:StorageLike,key:string,layout:VerseLayout,expectedRevision:number){
 if(readVerseLayout(storage,key).revision!==expectedRevision)throw Error('The saved layout changed in another tab. Reload before saving.');
 const next=validateVerseLayout({...layout,revision:expectedRevision+1}),raw=JSON.stringify(next);storage.setItem(key,raw);if(storage.getItem(key)!==raw)throw Error('Layout save could not be confirmed.');return next;
}
export function updatePlacement(layout:VerseLayout,id:string,patch:Partial<Omit<Placement,'id'>>):VerseLayout{return validateVerseLayout({...layout,placements:layout.placements.map(p=>p.id===id?{...p,...patch}:p)});}

export function updateStreetName(layout:VerseLayout,id:string,name:string){return validateVerseLayout({...layout,streetNames:{...layout.streetNames,[id]:name}});}

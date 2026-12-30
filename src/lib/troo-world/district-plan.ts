import {BLOCKS,buildingRect,type Block} from './district-layout';

export const DISTRICT_PLAN_VERSION=1;
export const DISTRICT_PLAN_KEY='troo-verse:meridian:plan:v1';
export const DISTRICT_SELECTION_KEY='troo-verse:preview-selection:v1';
export type BuildingNames=Record<string,string>;
export type DistrictPlan={version:1; names:BuildingNames};
export type PreviewWorld='troo-town'|'troo-verse';
export const previewPath=(world:PreviewWorld)=>world==='troo-verse'?'/troo-verse':'/troo-town';
export const previewWorld=(value:unknown):PreviewWorld=>value==='troo-verse'?'troo-verse':'troo-town';
export const defaultNames=():BuildingNames=>Object.fromEntries(BLOCKS.map(b=>[b.id,b.name]));
export function buildingName(b:Block,names:BuildingNames):string{return names[b.id]??b.name;}
export function validateNames(input:unknown):BuildingNames {
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Invalid district names.');
 const values=input as Record<string,unknown>;
 if(Object.keys(values).length!==BLOCKS.length||BLOCKS.some(b=>!Object.hasOwn(values,b.id)))throw Error('Building identities do not match Meridian Boulevard.');
 const names:BuildingNames={};
 for(const b of BLOCKS){
  const value=values[b.id];
  if(typeof value!=='string'||!value.trim()||value.trim().length>40||/[\x00-\x1f\x7f]/.test(value))throw Error('Building names must contain 1–40 printable characters.');
  names[b.id]=value.trim();
 }
 if(new Set(Object.values(names).map(n=>n.toLowerCase())).size!==BLOCKS.length)throw Error('Use a different name for each building.');
 return names;
}
export function readDistrictPlan(storage:Pick<Storage,'getItem'>,key=DISTRICT_PLAN_KEY):DistrictPlan {
 const raw=storage.getItem(key);if(raw===null)return {version:1,names:defaultNames()};
 if(raw.length>16_000)throw Error('District backup is too large.');
 return parseDistrictPlan(raw);
}
export function parseDistrictPlan(raw:string):DistrictPlan {
 if(raw.length>16_000)throw Error('District backup is too large.');
 const value=JSON.parse(raw);
 if(!value||value.version!==DISTRICT_PLAN_VERSION)throw Error('Unsupported district plan.');
 return {version:1,names:validateNames(value.names)};
}
export function saveDistrictPlan(storage:Pick<Storage,'setItem'>,names:unknown,key=DISTRICT_PLAN_KEY):DistrictPlan {
 const plan:DistrictPlan={version:1,names:validateNames(names)};
 storage.setItem(key,JSON.stringify(plan));return plan;
}
/** Survey snapshot: positions are authoritative, name edits cannot alter geometry or service identity. */
export function exportDistrictPlan(names:unknown) {
 const checked=validateNames(names);
 return {version:1,district:'meridian-boulevard',names:checked,buildings:BLOCKS.map(b=>({id:b.id,name:checked[b.id],footprint:buildingRect(b),floors:b.floors,style:b.style,interior:b.interior??null}))};
}

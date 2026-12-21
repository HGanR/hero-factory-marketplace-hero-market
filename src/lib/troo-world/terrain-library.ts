import type {GreenLayout} from './green-terrain-layout';
import {INTERSECTION_SPAWN} from './town-placement';

/** Admin's Green Terrain library only. These are not marketplace catalog entries. */
export const TERRAIN_LIBRARY_ASSETS=[
 {key:'troo-id-studio-v1',name:'TROO ID — Sovereign ID Studio',icon:'🏢',category:'Buildings',modelUrl:'/models/world-assets/TROO_ID_STUDIO_V1.glb',defaultScale:0.35,description:'Two-story sovereign identity pavilion with illuminated fingerprint signage, reception and upper gallery. Green Terrain placement only; interactive entry pending.'},
 {key:'smart-trust-hq-v5',name:'SMART TRUST Headquarters',icon:'🏢',category:'Buildings',modelUrl:'/models/world-assets/SMART_TRUST_HQ_V5.glb',defaultScale:1,description:'Black and gold headquarters with neon signage, elevator geometry and rooftop lounge. Interactive services pending. Green Terrain placement only.'},
 {key:'tax-preparation-center-v1',name:'Tax Preparation Center',icon:'🏢',category:'Buildings',modelUrl:'/models/world-assets/TAX_PREPARATION_CENTER_V1.glb',defaultScale:1,description:'Walk-in tax preparation center with furnished reception and neon architectural accents. Green Terrain placement only.'},
 {key:'nft-studio-v4',name:'NFT Studio V4',icon:'🏢',category:'Buildings',modelUrl:'/models/world-assets/NFT_STUDIO_V4.glb',defaultScale:1,description:'NFT Studio V4 for administrator placement in TROO-TOWN.'},
 {key:'troo-center-v6',name:'TROO CENTER',icon:'🏢',category:'Buildings',modelUrl:'/models/world-assets/TROO_CENTER_V6.glb',defaultScale:1,description:'TROO CENTER V6 for administrator placement in TROO-TOWN.'},
 {key:'troo-ai-studios-v7',name:'TROO AI STUDIOS V7',icon:'🎙️',category:'Buildings',modelUrl:'/models/world-assets/TROO_AI_STUDIOS_V7.glb',defaultScale:1,description:'TROO AI STUDIOS V7 for administrator placement in TROO-TOWN. Green Terrain placement only.'},
 {key:'troo-town-recording-studio-v9',name:'TROO AI STUDIOS V9',icon:'🎙️',category:'Buildings',modelUrl:'/models/world-assets/TROO-Studio-V9-Materials.glb',defaultScale:1,description:'Refined recording studio with neon signage and repaired stair landings. Recording functionality pending.'},
 {key:'troo-town-recording-studio',name:'TROO-TOWN Recording Studio',icon:'🎙️',category:'Buildings',modelUrl:'/models/world-assets/troo_town_recording_studio.glb',defaultScale:1,description:'Recording studio for administrator placement in TROO-TOWN.'},
 {key:'seal-maker-studios-v1',name:'SEAL MAKER STUDIOS',icon:'🏢',category:'Buildings',modelUrl:'/models/world-assets/SEAL_MAKER_STUDIOS_V1.glb',defaultScale:1,description:'Seven-building complex with illuminated front lawn signage and architectural neon piping. Green Terrain placement only.'},
 {key:'forest-habitat',name:'Forest Habitat',icon:'🌳',category:'Buildings',modelUrl:'/models/green-terrain/forest-habitat.glb',defaultScale:1,description:'Furnished forest habitat with patio, landscaping and architectural detail. Green Terrain placement only.'},
 {key:'for-rent-sign',name:'For Rent / For Sale Sign',icon:'🏷️',category:'Property Signs',modelUrl:'procedural:for-rent-sign',defaultScale:1,description:'Placeable property sign with nighttime spotlights. Position beside the listing building; link the property agent in Assign Property Agent.'},
 {key:'troo-transit-bus',name:'TROO Transit Bus',icon:'🚌',category:'Transport',modelUrl:'/models/green-terrain/troo-transit-bus.glb',defaultScale:1,description:'Detailed bus with passengers, destination signs and lights. Alternates North–South then East–West, obeys junction signals and takes a 30-minute break after each pair. Parked in Editor Mode; route settings in Save.'},
] as const;
export function terrainLibraryAssetForModel(url:string){return TERRAIN_LIBRARY_ASSETS.find(asset=>asset.modelUrl===url.split(/[?#]/)[0]);}
export function placeTerrainLibraryAsset(imports:GreenLayout['imports'],key:string,identity:string):GreenLayout['imports']{
 const asset=TERRAIN_LIBRARY_ASSETS.find(asset=>asset.key===key);if(!asset)throw new Error('Unknown Green Terrain asset.');
 if(imports.length>=100)throw new Error('The town supports 100 imported models.');
 if(!/^[a-zA-Z0-9-]{1,36}$/.test(identity))throw new Error('Invalid placement identity.');
 const elementKey=asset.key+'-'+identity;if(imports.some(p=>p.elementKey===elementKey))throw new Error('This placement already exists.');
 // Keep new assets clear of the central bus and previously placed imports.
 // Alternate between roadside staging slots; do not move any saved placement.
 const occupied=(x:number,z:number)=>imports.some(p=>Math.hypot(p.position[0]-x,p.position[2]-z)<8);
 const slots:Array<[number,number]>=[];
 for(let row=0;row<7;row++)for(let col=0;col<4;col++)slots.push([22+col*11,24+row*11]);
 const slot=slots.find(([x,z])=>!occupied(x,z))??[22,24];
 return[...imports,{elementKey,glbUrl:asset.modelUrl,position:[slot[0],INTERSECTION_SPAWN[1],slot[1]] as [number,number,number],scale:asset.defaultScale,rotationY:0}];
}

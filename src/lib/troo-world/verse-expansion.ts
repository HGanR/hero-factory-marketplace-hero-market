/** Review-only parcel plan based on the public TROO Town layout, revision 49.
 * No private property identifiers, service configurations, or legacy writes. */
export const SOURCE_TOWN_REVISION=49;
export const EXPANSION_BOUNDS={minX:-205,maxX:205,minZ:-218,maxZ:225};
export type ParcelKind='shared'|'member'|'landmark';
export type Parcel={id:string;name:string;x:number;z:number;w:number;d:number;kind:ParcelKind;model?:string;scale?:number;yaw?:number};
const model=(file:string)=>'/models/world-assets/'+file;
const p=(id:string,name:string,x:number,z:number,kind:ParcelKind,asset?:string,scale=1,yaw=0,w=60,d=48):Parcel=>({id,name,x,z,w,d,kind,...(asset?{model:asset,scale,yaw}:{})});
export const PARCELS:readonly Parcel[]=[
 p('airport','TROO Airport',0,-161,'shared',model('airport_cycle_30min.glb'),.49,0,320,76),
 p('center','TROO Center',-78,-63,'shared',model('TROO_CENTER_V6.glb'),1,Math.PI/2,60,44),
 p('smart-trust','Smart Trust HQ',78,-63,'shared',model('SMART_TRUST_HQ_V5.glb'),1,-Math.PI/2,60,44),
 p('seal-maker','Seal Maker Studios',-157,-63,'shared',model('SEAL_MAKER_STUDIOS_V1.glb'),1,Math.PI/2,64,44),
 p('nft','NFT Studio',157,-63,'shared',model('NFT_STUDIO_V4.glb'),1,-Math.PI/2,64,44),
 p('recording','Recording Studio V9',-78,0,'shared',model('TROO-Studio-V9-Materials.glb'),1.1,Math.PI/2),
 p('sovereign','Sovereign ID Studio',78,0,'shared',model('TROO_ID_STUDIO_V1.glb'),1.45,-Math.PI/2),
 p('ai','TROO AI Studios V7',-157,0,'shared',model('TROO_AI_STUDIOS_V7.glb'),1,Math.PI/2,64),
 p('tax','Tax Preparation Center',157,0,'shared',model('TAX_PREPARATION_CENTER_V1.glb'),1,-Math.PI/2,64),
 p('storefront-a','Storefront 1',-78,65,'shared',model('storefront-v2/storefront_v2.glb'),.65,Math.PI/2),
 p('storefront-b','Storefront 2',78,65,'shared',model('storefront-v2/storefront_v2.glb'),.65,-Math.PI/2),
 p('member-a','Member property 1',-157,65,'member',undefined,1,0,64),
 p('member-b','Member property 2',157,65,'member',undefined,1,0,64),
 p('storefront-c','Storefront 3',-78,130,'shared',model('storefront-v3/storefront_v3.glb'),1,Math.PI/2),
 p('forest','Forest Habitat',78,130,'shared','/models/green-terrain/forest-habitat.glb',1,-Math.PI/2),
 p('nexus','Nexus Tower',-157,130,'landmark',undefined,1,0,64),
 p('meridian-tower','Meridian Tower',157,130,'landmark',undefined,1,0,64),
 p('troothhurtz','Troothhurtz Tower',-78,192,'landmark'),
 p('veritas','Veritas School',78,192,'landmark'),
 p('stadium','Stadium Elyseum',-157,192,'landmark',undefined,1,0,64),
] as const;
export const LEGACY_TOWN_ROUTE='/troo-town';
/** Public street network: every axis connects to the next district, including the airport ring. */
// East apron: an original airliner exported at 0.62 uniform scale (24.5 m × 21.1 m).
// These coordinates and pedestrian obstacle bounds are in the airport's baked base frame.
export const AIRPORT_VIEWING_APRON={x:105,z:-160,w:36,d:32,view:{x:105,z:-142}} as const;
export const AIRPORT_PEDESTRIAN_SOLIDS=[
 {minX:-45.6,maxX:45.6,minZ:-142.7,maxZ:-125.9}, // terminal including roof/entrance
 {minX:66.2,maxX:71.6,minZ:-135.8,maxZ:-131.2}, // control tower
 {minX:-4.8,maxX:-3.1,minZ:-159.5,maxZ:-141.1}, // jet bridge
 {minX:10.9,maxX:14.5,minZ:-148.8,maxZ:-147.2}, // ground service truck
 {minX:-9.4,maxX:10.1,minZ:-169.2,maxZ:-152.3}, // gate aircraft
 {minX:93.1,maxX:117.8,minZ:-170.7,maxZ:-149.3}, // viewing apron aircraft
] as const;
export const HELIPAD_SUPPORT_BOUNDS={minX:166,maxX:178,minZ:-145,maxZ:-137} as const;
export const AIRPORT_HELIPAD={x:172,z:-160,radius:10} as const;
// Real paved pull-outs and corner clearances; not additional through-street axes.
export const AIRPORT_DROPOFFS={
 terminal:{x:0,z:-121.6,w:48,d:5.2,stop:{x:18,z:-122},yaw:Math.PI/2},
 helipad:{x:189.75,z:-160,w:8.5,d:30,stop:{x:188.5,z:-160},yaw:Math.PI}
} as const;
export const TURN_CLEARANCES=[{x:-40.5,z:33,w:13,d:12},{x:40.5,z:33,w:13,d:12}] as const;
export const EXPANSION_ROADS:readonly {x:number;z:number;w:number;d:number}[]=[
 ...[-197,197].map(x=>({x,z:8.5,w:10,d:433})),
 ...[-117,-42,42,117].map(x=>({x,z:54.5,w:10,d:341})),
 ...[-116,-98,98,162].map(z=>({x:0,z,w:404,d:10})), {x:0,z:220,w:404,d:8},
 {x:0,z:-208,w:404,d:10},
 ...[-35,33].flatMap(z=>[-119,119].map(x=>({x,z,w:166,d:10}))),
 // A human-scale six-meter connection fits the gap between the Meridian buildings.
 {x:0,z:33,w:84,d:6},
 {x:0,z:-94.5,w:12.8,d:47},{x:0,z:147,w:12.8,d:154},
];
export const MODEL_LIMIT_BYTES=32*1024*1024;
export const MODEL_MAX_TRIANGLES=200000;
export const MODEL_MAX_DRAWS=350;
export const MODEL_MAX_IMAGE_PIXELS=12*1024*1024;
/** Validate self-contained GLB before decoding, reject unexpected remote requests. */
export function inspectExpansionGlb(data:ArrayBuffer){
 if(data.byteLength<20||data.byteLength>MODEL_LIMIT_BYTES)throw Error('Model exceeds the preview size budget.');
 const h=new DataView(data);if(h.getUint32(0,true)!==0x46546c67||h.getUint32(4,true)!==2||h.getUint32(8,true)!==data.byteLength||h.getUint32(16,true)!==0x4e4f534a)throw Error('Asset is not a valid GLB.');
 const len=h.getUint32(12,true);if(len>2*1024*1024||len+20>data.byteLength)throw Error('Model metadata exceeds the review budget.');
 const g=JSON.parse(new TextDecoder().decode(new Uint8Array(data,20,len)));
 if((g.buffers??[]).some((v:{uri?:unknown})=>v.uri!==undefined)||(g.images??[]).some((v:{uri?:unknown})=>v.uri!==undefined))throw Error('Only self-contained models are allowed.');
 if((g.images??[]).length>32||(g.nodes??[]).length>3000||(g.materials??[]).length>160)throw Error('Model complexity exceeds the review budget.');
 if(g.extensionsUsed?.some((e:string)=>/compression|meshopt|draco|basisu/i.test(e)))throw Error('Compressed models need a prepared review export.');
 let triangles=0,draws=0;
 for(const n of g.nodes??[]){
  if(n.extensions?.EXT_mesh_gpu_instancing)throw Error('Instanced model needs a prepared review export.');
  if(n.mesh===undefined)continue;
  for(const prim of g.meshes?.[n.mesh]?.primitives??[]){
   if(++draws>MODEL_MAX_DRAWS)throw Error('Model needs an optimized review export (too many draw calls).');
   const count=g.accessors?.[prim.indices??prim.attributes?.POSITION]?.count;
   if(!Number.isSafeInteger(count)||count<0)throw Error('Invalid mesh budget.');
   triangles+=prim.mode===undefined||prim.mode===4?count/3:count;
  }
  if(triangles>MODEL_MAX_TRIANGLES)throw Error('Model exceeds the triangle budget.');
 }
 return {triangles,draws};
}

/** Bounded, static LODs exported from the original town assets at their review placements.
 * The full source GLBs and published town remain untouched. */
export const POPULATED_ASSET_IDS=['airport','center','smart-trust','seal-maker','nft','recording','sovereign','ai','tax','storefront-a','storefront-b','storefront-c','forest'] as const;
const REFINISHED_ASSETS=new Set<string>(['airport','center','smart-trust','seal-maker','sovereign','ai']);
export const POPULATED_ASSETS=POPULATED_ASSET_IDS.map(id=>({id,url:'/troo-verse/'+(id==='airport'?'expansion-detail':REFINISHED_ASSETS.has(id)?'expansion-lod-v2':'expansion-lod')+'/'+id+'.glb'}));
export const POPULATED_BUDGET={bytes:10*1024*1024,triangles:420000,draws:280,imagePixels:4*1024*1024,perFileBytes:3*1024*1024} as const;

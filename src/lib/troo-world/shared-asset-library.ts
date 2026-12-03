import {STOREFRONT,LEVEL2_STORE} from '@/lib/world-assets/storefront';
import {AIRPORT} from './airport';
import {TERRAIN_LIBRARY_ASSETS} from './terrain-library';
type LibraryItem = {key:string;label:string;icon:string;category:string;description:string;kind:"building"|"env-object"|"glb";objectType?:"street"|"sidewalk"|"parkinglot"|"lake"|"pond"|"bench"|"lightpost"};
export const OBJECT_LIBRARY: LibraryItem[] = [
  ...TERRAIN_LIBRARY_ASSETS.map(asset=>({key:asset.key,label:asset.name,icon:asset.icon,category:asset.category,description:asset.description,kind:'glb' as const})),
  {key:LEVEL2_STORE.key,label:LEVEL2_STORE.name,icon:'🏬',category:'Buildings',description:'Three floors, balconies, stair tower and roof deck.',kind:'glb'},
  {key:STOREFRONT.key,label:STOREFRONT.name,icon:'🏬',category:'Buildings',description:'Three floors, wall art and furnishing slots.',kind:'glb'},
  {key:AIRPORT.key,label:AIRPORT.name,icon:'✈',category:'Buildings',description:'Airport with departures to member worlds. Enable Editor Mode to manage flight routes.',kind:'glb'},
  // ── Buildings ──
  {
    key: "nexus-corporate-tower",
    label: "Nexus Corporate Tower",
    icon: "🏢",
    category: "Buildings",
    description: "5-floor luxury corporate office with AI agents, elevator & lobby",
    kind: "building",
  },
  {
    key: "meridian-tower",
    label: "Meridian Tower",
    icon: "🏙️",
    category: "Buildings",
    description: "9-floor glassmorphic tower with animated workers, elevator & rooftop",
    kind: "building",
  },
  {
    key: "troothhertz-tower",
    label: "TROOTHHERTZ LLC.",
    icon: "🏛️",
    category: "Buildings",
    description: "2-floor executive building with Evaana (receptionist) & Trooth (CEO)",
    kind: "building",
  },
  {
    key: "stadium-elyseum",
    label: "Stadium Elyseum",
    icon: "🏟️",
    category: "Buildings",
    description: "Large venue for concerts, seminars, lectures. 424 audience markers; event capacity configured separately. Purchasable from World Explorer catalog.",
    kind: "building",
  },
  {
    key: "veritas-school",
    label: "School of Veritas",
    icon: "🏫",
    category: "Buildings",
    description: "Veritas Education campus — brick school building with classrooms K–12.",
    kind: "building",
  },
  // ── Infrastructure ──
  {
    key: "street",
    label: "Street",
    icon: "🛣️",
    category: "Infrastructure",
    description: "Two-lane asphalt road with lane markings and kerb",
    kind: "env-object",
    objectType: "street",
  },
  {
    key: "sidewalk",
    label: "Sidewalk",
    icon: "🚶",
    category: "Infrastructure",
    description: "Concrete pavement slab with tile pattern and kerb edge",
    kind: "env-object",
    objectType: "sidewalk",
  },
  {
    key: "parkinglot",
    label: "Parking Lot",
    icon: "🅿️",
    category: "Infrastructure",
    description: "Paved lot with 18 stalls, lane divider, and kerb",
    kind: "env-object",
    objectType: "parkinglot",
  },
  // ── Scenery ──
  {
    key: "lake",
    label: "Lake",
    icon: "🏞️",
    category: "Scenery",
    description: "Large animated water body with shoreline and reeds",
    kind: "env-object",
    objectType: "lake",
  },
  {
    key: "pond",
    label: "Pond",
    icon: "🌊",
    category: "Scenery",
    description: "Small circular pond with lily pads and rocks",
    kind: "env-object",
    objectType: "pond",
  },
  {
    key: "bench",
    label: "Bench",
    icon: "🪑",
    category: "Scenery",
    description: "Park bench with wooden slats and metal legs",
    kind: "env-object",
    objectType: "bench",
  },
  {
    key: "lightpost",
    label: "Light Post",
    icon: "💡",
    category: "Scenery",
    description: "Street lamp with glowing head and point light",
    kind: "env-object",
    objectType: "lightpost",
  },
];
export function libraryModelUrl(key:string):string|undefined {
 return TERRAIN_LIBRARY_ASSETS.find(a=>a.key===key)?.modelUrl ?? [STOREFRONT,LEVEL2_STORE,AIRPORT].find(a=>a.key===key)?.modelUrl ?? (key==="stadium-elyseum"?"/models/world-assets/stadium-elyseum.glb":OBJECT_LIBRARY.some(a=>a.key===key)?"procedural:"+key:undefined);
}

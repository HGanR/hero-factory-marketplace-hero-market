import { TERRAIN_LIBRARY_ASSETS } from './terrain-library';
/** Shared immutable model references, independent placement instances; no procedural/legacy runtime assets. */
export const CITY_ASSETS = TERRAIN_LIBRARY_ASSETS.filter(asset => asset.modelUrl.endsWith('.glb'));
export const CITY_ASSET_KEYS: ReadonlySet<string> = new Set(CITY_ASSETS.map(asset => asset.key));

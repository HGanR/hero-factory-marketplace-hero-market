import type {Point} from './district-layout';
export type GeoPoint={lat:number;lon:number};
export const DEFAULT_WORLD_ANCHOR:GeoPoint={lat:35,lon:-40}; // fictional island in the North Atlantic, outside the continental United States.
export const ATLAS_KEY='troo-verse:atlas-anchor:v2';
export const MAX_MAP_LAT=85.05112878;
export const clampLat=(lat:number)=>Math.max(-MAX_MAP_LAT,Math.min(MAX_MAP_LAT,lat));
export const wrapLon=(lon:number)=>((lon+180)%360+360)%360-180;
export function validGeo(value:unknown):value is GeoPoint{
 const v=value as GeoPoint;return !!v&&typeof v==='object'&&Number.isFinite(v.lat)&&Number.isFinite(v.lon)&&Math.abs(v.lat)<=MAX_MAP_LAT&&Math.abs(v.lon)<=180;
}
export function projectGeo(p:GeoPoint,zoom:number){
 const size=256*2**zoom,lat=clampLat(p.lat)*Math.PI/180;
 return{x:(p.lon+180)/360*size,y:(1-Math.asinh(Math.tan(lat))/Math.PI)/2*size};
}
export function unprojectGeo(x:number,y:number,zoom:number):GeoPoint{
 const size=256*2**zoom;return {lat:clampLat(Math.atan(Math.sinh(Math.PI*(1-2*Math.max(0,Math.min(size,y))/size)))*180/Math.PI),lon:wrapLon(x/size*360-180)};
}
export function localToGeo(origin:GeoPoint,p:Point):GeoPoint{
 return{lat:clampLat(origin.lat-p.z/111320),lon:wrapLon(origin.lon+p.x/(111320*Math.cos(origin.lat*Math.PI/180)))};
}
// Visible tiles only, with indices wrapped on longitude and clipped at poles.
export function visibleTiles(center:GeoPoint,zoom:number,width:number,height:number){
 const c=projectGeo(center,zoom),x0=c.x-width/2,y0=c.y-height/2,n=2**zoom,tiles:{key:string;x:number;y:number;tileX:number;tileY:number}[]=[];
 for(let y=Math.floor(y0/256);y<=Math.floor((y0+height-.01)/256);y++)for(let x=Math.floor(x0/256);x<=Math.floor((x0+width-.01)/256);x++)if(y>=0&&y<n)tiles.push({key:zoom+':'+x+':'+y,x:x*256-x0,y:y*256-y0,tileX:((x%n)+n)%n,tileY:y});
 return tiles;
}

// A policy gate, not a hardware benchmark. Never probe the GPU to choose safe mode.
export type TownGraphicsMode='safe'|'low'|'standard';
export type TownGraphicsDecision={mode:TownGraphicsMode;reason:'affected-browser'|'interrupted'|'requested'|'default'};
export const TOWN_GRAPHICS_MARKER='troo-town-graphics-startup-v1';
export function chooseTownGraphics(input:{userAgent:string;platform:string;search:string;interrupted:boolean}):TownGraphicsDecision{
 const mac=/Macintosh|Mac OS X/i.test(input.userAgent)||/^Mac/i.test(input.platform);
 const firefox=/\bFirefox\//i.test(input.userAgent);
 const requested=new URLSearchParams(input.search).get('graphics');
 // UA strings cannot distinguish every Intel Mac/GPU. Gate the entire affected
 // browser family conservatively; neither a query parameter nor GPU probing bypasses it.
 if(mac&&firefox)return {mode:'safe',reason:'affected-browser'};
 if(input.interrupted)return {mode:'safe',reason:'interrupted'};
 if(requested==='safe'||requested==='low')return {mode:requested,reason:'requested'};
 return {mode:'standard',reason:'default'};
}
export function readTownGraphicsMarker(storage:Pick<Storage,'getItem'>|undefined){
 try{return storage?storage.getItem(TOWN_GRAPHICS_MARKER)!==null:false}catch{return false}
}
export function markTownGraphicsStartup(storage:Pick<Storage,'setItem'>|undefined,token:string){
 try{storage?.setItem(TOWN_GRAPHICS_MARKER,token)}catch{/* unavailable storage must not break public entry */}
}
export function clearTownGraphicsStartup(storage:Pick<Storage,'getItem'|'removeItem'>|undefined,token:string){
 try{if(storage?.getItem(TOWN_GRAPHICS_MARKER)===token)storage.removeItem(TOWN_GRAPHICS_MARKER)}catch{/* do not remove another tab's marker */}
}
// Deliberate recovery clears only this local diagnostic marker; it never starts WebGL.
export function resetTownGraphicsWarning(storage:Pick<Storage,'removeItem'>|undefined){
 try{storage?.removeItem(TOWN_GRAPHICS_MARKER)}catch{/* remain in compatibility view */}
}

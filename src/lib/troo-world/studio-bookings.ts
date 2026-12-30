export type StudioKind='recording'|'nft';
export const STUDIO_SLOT_MS=30*60*1000;
export function studioKind(value:unknown):StudioKind|null{return value==='recording'||value==='nft'?value:null}
export function currentStudioSlot(now:number){return Math.floor(now/STUDIO_SLOT_MS)*STUDIO_SLOT_MS}
export function parseStudioBooking(value:unknown,now:number){
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const p=value as Record<string,unknown>,studio=studioKind(p.studio);
 if(!studio||typeof p.start!=='string')return null;
 const start=Date.parse(p.start);
 if(!Number.isFinite(start)||start%STUDIO_SLOT_MS!==0||start<=now||start>now+30*24*60*60*1000||new Date(start).toISOString()!==p.start)return null;
 const fields=studio==='nft'?['title','purpose','quantity','visualDirection','rights','network','delivery']:['title','purpose'];
 const brief:Record<string,string>={};
 if(!p.brief||typeof p.brief!=='object'||Array.isArray(p.brief))return null;
 const raw=p.brief as Record<string,unknown>;
 for(const field of fields){const v=raw[field];if(typeof v!=='string'||v.length>1000||!v.trim()||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v))return null;brief[field]=v.trim()}
 if(brief.title.length>160)return null;
 if(studio==='nft'&&(!/^[1-9]\d{0,4}$/.test(brief.quantity)||!['Original or authorized assets','Rights to be reviewed'].includes(brief.rights)||!['Undecided','Polygon','Ethereum','Solana','XRPL'].includes(brief.network)))return null;
 return {studio,start,brief};
}
export function recordingAccess(bookingOwner:number|null,visitor:number|null){return bookingOwner===null?'available':bookingOwner===visitor?'reserved-for-you':'reserved'}

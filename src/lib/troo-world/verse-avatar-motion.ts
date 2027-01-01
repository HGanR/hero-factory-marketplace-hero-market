export const MAX_WALKING_AVATAR_BYTES=20*1024*1024;
export type AvatarChoice={id:string;name:string;byteLength:number};
export type Locomotion='idle'|'walk'|'run'|'jump';
export function clipForMotion(names:readonly string[],motion:Locomotion){
 const match=(pattern:RegExp)=>names.findIndex(n=>pattern.test(n));
 const idle=match(/idle|stand|breath/i),walk=match(/walk|walking/i),run=match(/run|jog|sprint/i);
 if(motion==='jump')return match(/jump|leap|(?:^|[^a-z])hop(?:[^a-z]|$)/i);
 return motion==='idle'?idle:motion==='walk'?walk:run>=0?run:walk;
}
export function defaultAvatar(items:readonly AvatarChoice[]){
 return items.length===1&&items[0].byteLength<=MAX_WALKING_AVATAR_BYTES?items[0].id:'';
}
export function walkingMotion(before:{x:number;z:number},position:{x:number;z:number},yaw:number,running:boolean):{heading:number;motion:Locomotion}{
 const dx=position.x-before.x,dz=position.z-before.z;
 const moving=Math.hypot(dx,dz)>.0001;
 return {heading:moving?Math.atan2(-dx,-dz):yaw,motion:moving?(running?'run':'walk'):'idle'};
}

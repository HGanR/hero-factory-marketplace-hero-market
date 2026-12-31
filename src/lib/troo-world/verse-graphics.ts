/** Per-device render preferences. They never modify an authored world, member access or world storage. */
export const GRAPHICS_KEY='troo-verse:graphics:v1';
export const GRAPHICS_PROFILES=['mobile','balanced','high','cinematic'] as const;
export type GraphicsProfile=typeof GRAPHICS_PROFILES[number];
export type GraphicsSettings={profile:GraphicsProfile;bloom:number;contact:number;normals:number;roughness:number;reflections:number;environment:number;shadows:number;haze:number};
export const GRAPHICS_BUDGETS={
 mobile:{width:800,height:540,fps:24,shadowSize:0,mirrorSize:0,advanced:false},
 balanced:{width:1280,height:720,fps:30,shadowSize:0,mirrorSize:0,advanced:false},
 high:{width:1440,height:810,fps:30,shadowSize:512,mirrorSize:256,advanced:true},
 cinematic:{width:1600,height:900,fps:30,shadowSize:1024,mirrorSize:512,advanced:true}
} as const;
const presets:Record<GraphicsProfile,GraphicsSettings>={
 mobile:{profile:'mobile',bloom:0,contact:0,normals:0,roughness:100,reflections:0,environment:100,shadows:0,haze:0},
 balanced:{profile:'balanced',bloom:32,contact:0,normals:35,roughness:92,reflections:0,environment:105,shadows:0,haze:0},
 high:{profile:'high',bloom:48,contact:38,normals:65,roughness:83,reflections:15,environment:120,shadows:55,haze:30},
 cinematic:{profile:'cinematic',bloom:65,contact:60,normals:85,roughness:74,reflections:30,environment:140,shadows:80,haze:38}
};
export function graphicsPreset(profile:GraphicsProfile):GraphicsSettings{return {...presets[profile]};}
export function isGraphicsProfile(v:unknown):v is GraphicsProfile{return typeof v==='string'&&(GRAPHICS_PROFILES as readonly string[]).includes(v);}
export function normalizeGraphics(value:unknown,defaultProfile:GraphicsProfile='balanced'):GraphicsSettings{
 const v=value&&typeof value==='object'?value as Record<string,unknown>:{};
 const profile=isGraphicsProfile(v.profile)?v.profile:defaultProfile;
 const base=graphicsPreset(profile),budget=GRAPHICS_BUDGETS[profile];
 function number(key:Exclude<keyof GraphicsSettings,'profile'>,min=0,max=100){const n=v[key];return typeof n==='number'&&Number.isFinite(n)?Math.min(max,Math.max(min,Math.round(n))):base[key];}
 return {profile,bloom:profile==='mobile'?0:number('bloom'),contact:budget.advanced?number('contact'):0,normals:profile==='mobile'?0:number('normals'),roughness:number('roughness',60,140),reflections:budget.advanced?number('reflections',0,45):0,environment:number('environment',50,150),shadows:budget.advanced?number('shadows'):0,haze:budget.advanced?number('haze',0,65):0};
}
export function graphicsDimensions(w:number,h:number,profile:GraphicsProfile){
 const b=GRAPHICS_BUDGETS[profile],width=Math.max(1,Number.isFinite(w)?w:1),height=Math.max(1,Number.isFinite(h)?h:1),scale=Math.min(1,b.width/width,b.height/height);
 return {width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale))};
}
export function readGraphics(storage:Pick<Storage,'getItem'>,profile:GraphicsProfile):GraphicsSettings{
 try{const raw=storage.getItem(GRAPHICS_KEY);return normalizeGraphics(raw&&raw.length<4096?JSON.parse(raw):null,profile);}catch{return graphicsPreset(profile);}
}
/** Pack a tangent-space normal from the original tile luminance. Wrap edges to match repeating UVs. */
export function deriveNormalPixels(rgba:Uint8ClampedArray|Uint8Array,w:number,h:number){
 if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||w>512||h>512||rgba.length!==w*h*4)throw Error('Invalid normal tile');
 const height=(x:number,y:number)=>{const i=(((y+h)%h)*w+(x+w)%w)*4;return (rgba[i]*.2126+rgba[i+1]*.7152+rgba[i+2]*.0722)/255;};
 const output=new Uint8Array(rgba.length);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const dx=(height(x+1,y)-height(x-1,y))*2.1,dy=(height(x,y+1)-height(x,y-1))*2.1,n=Math.hypot(dx,dy,1),i=(y*w+x)*4;
  output[i]=Math.round((-dx/n*.5+.5)*255);output[i+1]=Math.round((dy/n*.5+.5)*255);output[i+2]=Math.round((1/n*.5+.5)*255);output[i+3]=255;
 }
 return output;
}

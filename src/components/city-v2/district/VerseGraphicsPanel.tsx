'use client';
import {GRAPHICS_BUDGETS,GRAPHICS_PROFILES,graphicsPreset,normalizeGraphics,type GraphicsSettings,type GraphicsProfile} from '../../../lib/troo-world/verse-graphics';
const labels:Record<GraphicsProfile,string>={mobile:'Mobile',balanced:'Balanced',high:'High',cinematic:'Cinematic'};
const captions:Record<GraphicsProfile,string>={mobile:'Direct rendering',balanced:'Glow + detail',high:'Shadows + reflections',cinematic:'Maximum detail'};
const fields:{key:Exclude<keyof GraphicsSettings,'profile'>;label:string;description:string;min:number;max:number;advanced?:boolean;desktop?:boolean}[]=[
 {key:'bloom',label:'Neon bloom',description:'Glow from luminous signs and vehicle lights',min:0,max:100,desktop:true},
 {key:'contact',label:'Contact shading',description:'Approximate ambient occlusion at nearby edges',min:0,max:100,advanced:true},
 {key:'normals',label:'Surface detail',description:'Normal maps derived from existing street textures',min:0,max:100,desktop:true},
 {key:'roughness',label:'Material roughness',description:'Lower values make surfaces more polished',min:60,max:140},
 {key:'environment',label:'Environmental reflections',description:'Reflected sky and urban highlights on physical materials',min:50,max:150},
 {key:'reflections',label:'Road reflections',description:'Live, softened planar reflections on asphalt',min:0,max:45,advanced:true},
 {key:'shadows',label:'Soft shadows',description:'Nearby directional shadows; zero disables them',min:0,max:100,advanced:true},
 {key:'haze',label:'Atmospheric light haze',description:'Distance-based light scattering approximation',min:0,max:65,advanced:true},
];
export default function VerseGraphicsPanel({value,onChange,brightness,fogDensity,onBrightness,onFog,notice}:{value:GraphicsSettings;onChange:(value:GraphicsSettings)=>void;brightness:number;fogDensity:number;onBrightness:(value:number)=>void;onFog:(value:number)=>void;notice:string}){
 const budget=GRAPHICS_BUDGETS[value.profile];
 return <section aria-label="TROO-VERSE graphics engine" className="rounded-2xl border border-cyan-500/30 bg-gradient-to-br from-[#142638]/95 to-[#0b1327]/95 p-3 sm:p-4 shadow-[0_0_20px_rgba(34,211,238,.08)]">
  <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-semibold text-cyan-100">Graphics engine</h2><p className="text-xs text-slate-300">Choose your device quality before entering 3D.</p></div><span className="text-xs text-cyan-200">{budget.width} × {budget.height} max · {budget.fps} FPS cap</span></div>
  <div role="group" aria-label="Graphics profiles" className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2">
   {GRAPHICS_PROFILES.map(profile=><button key={profile} type="button" aria-pressed={value.profile===profile} onClick={()=>onChange(graphicsPreset(profile))} className={'rounded-xl border px-3 py-2 text-left min-h-14 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300 '+(value.profile===profile?'border-cyan-300 bg-cyan-950/90 shadow-[0_0_12px_rgba(34,211,238,.28)]':'border-slate-700 bg-slate-950/60 hover:border-violet-400')}><strong className="block text-sm text-white">{labels[profile]}</strong><small className="block text-xs text-slate-300">{captions[profile]}</small></button>)}
  </div>
  <details className="mt-3 rounded-xl border border-white/10 bg-slate-950/30 px-3 py-2"><summary className="cursor-pointer text-sm font-semibold text-cyan-100">Advanced visual controls</summary>
   <div className="grid gap-3 pt-3 sm:grid-cols-2">
    {fields.map(f=>{const locked=Boolean(f.advanced&&!budget.advanced||f.desktop&&value.profile==='mobile');return <label key={f.key} className={'block rounded-lg bg-slate-950/40 p-2 '+(locked?'opacity-50':'')}><span className="flex justify-between gap-2 text-sm font-medium"><span>{f.label}</span><span className="text-cyan-200">{locked?'Unavailable':value[f.key]+'%'}</span></span><input aria-label={f.label} className="mt-1 block w-full accent-cyan-400" type="range" min={f.min} max={f.max} disabled={locked} value={value[f.key]} onChange={e=>onChange(normalizeGraphics({...value,[f.key]:Number(e.target.value)}))}/><small className="text-xs text-slate-300">{locked?'Choose a higher profile to enable.':f.description}</small></label>})}
    <label className="block rounded-lg bg-slate-950/40 p-2"><span className="flex justify-between text-sm">Brightness <span className="text-cyan-200">{brightness}%</span></span><input aria-label="Brightness" className="mt-1 block w-full accent-cyan-400" type="range" min={80} max={135} value={brightness} onChange={e=>onBrightness(Number(e.target.value))}/></label>
    <label className="block rounded-lg bg-slate-950/40 p-2"><span className="flex justify-between text-sm">Fog density <span className="text-cyan-200">{fogDensity}%</span></span><input aria-label="Fog density" className="mt-1 block w-full accent-cyan-400" type="range" min={0} max={100} value={fogDensity} onChange={e=>onFog(Number(e.target.value))}/></label>
   </div>
   <button type="button" className="mt-3 rounded-lg border border-slate-500 px-3 py-2 text-sm text-slate-100 hover:border-cyan-300" onClick={()=>{onChange(graphicsPreset(value.profile));onBrightness(100);onFog(35);}}>Reset profile</button>
  </details>
  <p className="mt-2 text-xs text-slate-400">Quality profiles and advanced effects are saved on this device. High and Cinematic are opt-in; switch to Mobile if performance is poor.</p>
  {notice&&<p role="status" className="mt-2 text-xs text-amber-200">{notice}</p>}
 </section>
}

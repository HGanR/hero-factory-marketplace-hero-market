'use client';
export type WorkspaceWorld='troo-town'|'troo-verse';
export function WorldWorkspaceSelector({world,onChange}:{world:WorkspaceWorld;onChange:(world:WorkspaceWorld)=>void}){
 return <div aria-label="Green Terrain world selector" className="flex flex-wrap gap-1 rounded-xl border border-cyan-700/70 bg-[#0b2031]/95 p-1 text-sm text-white">
  {(['troo-town','troo-verse'] as const).map(id=><button key={id} type="button" aria-pressed={world===id} onClick={()=>onChange(id)} className={'rounded-lg px-3 py-2 font-semibold '+(world===id?'bg-cyan-200 text-slate-950':'hover:bg-cyan-900')}>{id==='troo-town'?'TROO Town':'TROO-VERSE'}</button>)}
 </div>
}

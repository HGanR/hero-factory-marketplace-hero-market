'use client';
import { CITY_ASSETS } from '@/lib/troo-world/city-assets';
import type { CityLayout } from '@/lib/troo-world/city-catalog';
export default function CityMap({ layout, selected, onSelect }: { layout: CityLayout; selected?: string; onSelect?: (id: string) => void }) {
  return <div className="relative aspect-square max-h-[55vh] w-full overflow-hidden rounded-xl border border-cyan-900/70 bg-[#18262b]" role="group" aria-label="City placement map"
    style={{backgroundImage:'linear-gradient(#67e8f91a 1px, transparent 1px), linear-gradient(90deg, #67e8f91a 1px, transparent 1px)',backgroundSize:'10% 10%'}}>
    <span className="absolute left-2 top-2 text-xs text-cyan-100">↑ North</span>
    <span className="absolute bottom-2 left-2 text-xs text-cyan-100">300 × 300 m planning area</span>
    {!layout.placements.length && <div className="absolute inset-0 flex items-center justify-center text-sm text-slate-300">Empty city — add an asset to begin</div>}
    {layout.placements.map(p => {
      const asset = CITY_ASSETS.find(a => a.key === p.assetKey);
      return <button key={p.id} type="button" onClick={() => onSelect?.(p.id)} disabled={!onSelect}
        aria-label={asset?.name ?? 'Asset'} title={asset?.name} aria-pressed={onSelect ? selected === p.id : undefined}
        className={`absolute size-5 -translate-x-1/2 -translate-y-1/2 rounded-sm border text-[8px] ${selected === p.id ? 'border-amber-200 bg-amber-400 text-black z-10' : 'border-cyan-300 bg-cyan-700 text-white'}`}
        style={{left:`${(p.x+150)/3}%`,top:`${(p.z+150)/3}%`}}>◆</button>;
    })}
  </div>;
}

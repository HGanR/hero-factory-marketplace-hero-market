import LegacyTownEntry from '@/components/city-v2/LegacyTownEntry';
import PublishedCityPreview from '@/components/city-v2/PublishedCityPreview';
import { activeCityView } from '@/lib/troo-world/city-catalog';
import { loadCityCatalog } from '@/lib/troo-world/city-store';
import { cityBrowserDraftMode } from '@/lib/troo-world/city-preview-mode';
export const dynamic='force-dynamic';
/** Original production route stays unchanged; switching is scoped to an isolated preview. */
export default async function TrooTownPage() {
  if (process.env.VERCEL_ENV !== 'preview' || cityBrowserDraftMode()) return <LegacyTownEntry/>;
  try {
    const view = activeCityView(await loadCityCatalog());
    if (view.original) return <LegacyTownEntry/>;
    return <PublishedCityPreview name={view.name} layout={view.layout} revision={view.revision}/>;
  } catch (error) {
    // Before the additive preview schema has been installed, retain the original preview.
    const e = error as { code?:string; cause?:{code?:string} };
    if (e?.code==='ER_NO_SUCH_TABLE'||e?.cause?.code==='ER_NO_SUCH_TABLE') return <LegacyTownEntry/>;
    return <main className="p-8 text-slate-200" role="alert">City preview catalog unavailable. Check the isolated city storage and reload.</main>;
  }
}

import {cookies} from 'next/headers';
import {redirect} from 'next/navigation';
import {engineRouteActor} from '@/lib/security/engine-route-access';
import {cityBrowserDraftMode} from '@/lib/troo-world/city-preview-mode';
import DistrictWalkthrough from '@/components/city-v2/district/DistrictWalkthrough';
export const dynamic='force-dynamic';
export default async function DistrictPage(){
 if(!cityBrowserDraftMode())redirect('/green-terrain/worlds');
 const store=await cookies();let admin=false;try{admin=(await engineRouteActor({cookies:store})).admin;}catch{/* fail closed */}
 if(!admin)redirect('/green-terrain');
 return <main className="min-h-screen bg-gradient-to-b from-[#07121f] to-[#111b2b] px-4 py-6 text-slate-100 md:px-8"><section className="mx-auto max-w-7xl space-y-5"><header><a href="/green-terrain/worlds" className="text-sm text-cyan-300 hover:underline">← World Manager</a><h1 className="mt-2 text-3xl font-semibold tracking-tight">Troo-Verse · Meridian Boulevard</h1><p className="text-sm text-slate-300">Private district preview · Original TROO Town preserved</p></header><DistrictWalkthrough/></section></main>;
}

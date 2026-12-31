import {cookies} from 'next/headers';
import {redirect} from 'next/navigation';
import {verseMemberAccess} from '@/lib/troo-world/verse-member-access';
import {cityBrowserDraftMode} from '@/lib/troo-world/city-preview-mode';
import {layoutKey} from '@/lib/troo-world/verse-layout';
import DistrictWalkthrough from '@/components/city-v2/district/DistrictWalkthrough';
export const dynamic='force-dynamic';
// Prepared social artwork for the future public route; access remains gated.
export const metadata={title:'TROO-VERSE | Your World. Your Possibilities.',description:'Explore a new virtual city by TroothHurtz.',openGraph:{title:'TROO-VERSE',description:'Your world. Your possibilities.',url:'https://troothhurtz.app/troo-verse',images:[{url:'https://troothhurtz.app/troo-verse/social.jpg',width:1200,height:630,alt:'TROO-VERSE promotional city concept'}]},twitter:{card:'summary_large_image',title:'TROO-VERSE',description:'Your world. Your possibilities.',images:['https://troothhurtz.app/troo-verse/social.jpg']}};
/** The exact preview branch supports walking for all visitors; original production remains unavailable. */
export default async function TrooVersePage(){
 if(!cityBrowserDraftMode())redirect('/troo-town');
 const {actor,canOperate}=await verseMemberAccess({cookies:await cookies()});
 const canEdit=actor?.admin===true;
 const userId=canEdit?actor!.userId:undefined;

 return <main className="min-h-screen bg-gradient-to-b from-[#07121f] to-[#111b2b] px-4 py-6 text-slate-100 md:px-8"><section className="mx-auto max-w-7xl space-y-5"><header className="flex flex-wrap items-end justify-between gap-3"><div>{canEdit&&<a href="/green-terrain?world=troo-verse" className="inline-block rounded-lg border border-amber-200 bg-amber-300 px-4 py-2 text-sm font-bold text-slate-950 shadow-[0_0_18px_rgba(253,224,71,.3)]">Move / add buildings · World Editor</a>}<h1 className="mt-2 text-3xl font-semibold tracking-tight">TROO-VERSE · Expanded city</h1><p className="text-sm text-slate-300">{canEdit?'Saved Green Terrain layout · private city review':'City preview · pedestrian access for everyone'} · Original TROO Town preserved</p></div><a href="/troo-town" className="rounded-lg border border-slate-600 px-3 py-2 text-sm hover:border-cyan-300">Return to TROO Town</a></header><DistrictWalkthrough canDrive={canOperate} canEdit={canEdit} layoutStorageKey={userId?layoutKey(userId):undefined} storageKey={userId?'troo-verse:meridian:plan:v1:'+userId:undefined}/></section></main>;
}

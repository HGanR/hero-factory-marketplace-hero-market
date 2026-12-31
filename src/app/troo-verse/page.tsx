import {cookies} from 'next/headers';
import {redirect} from 'next/navigation';
import {verseMemberAccess} from '@/lib/troo-world/verse-member-access';
import {verseWorldAvailable} from '@/lib/troo-world/city-preview-mode';
import {layoutKey} from '@/lib/troo-world/verse-layout';
import {loadVersePublication} from '@/lib/troo-world/verse-publication-store';
import {defaultVersePublication} from '@/lib/troo-world/verse-publication';
import LegacyTownEntry from '@/components/city-v2/LegacyTownEntry';
import DistrictWalkthrough from '@/components/city-v2/district/DistrictWalkthrough';
export const dynamic='force-dynamic';
// Prepared social artwork for the future public route; access remains gated.
export const metadata={title:'TROO-VERSE | Your World. Your Possibilities.',description:'Explore a new virtual city by TroothHurtz.',openGraph:{title:'TROO-VERSE',description:'Your world. Your possibilities.',url:'https://troothhurtz.app/troo-verse',images:[{url:'https://troothhurtz.app/troo-verse/social.jpg',width:1200,height:630,alt:'TROO-VERSE promotional city concept'}]},twitter:{card:'summary_large_image',title:'TROO-VERSE',description:'Your world. Your possibilities.',images:['https://troothhurtz.app/troo-verse/social.jpg']}};
/** Standalone published world, isolated from the original TROO Town route. */
export default async function TrooVersePage({searchParams}:{searchParams:Promise<{destination?:string}>}){
 if(!verseWorldAvailable())redirect('/troo-town');
 const {destination}=await searchParams;
 if(destination==='stadium'||destination==='executive-office')return <><div className="bg-[#081725] p-3 text-slate-100"><a className="inline-block rounded-lg border border-cyan-400 px-4 py-2" href="/troo-verse">← Return to TROO-VERSE streets</a></div><LegacyTownEntry/></>;
 const {actor,canOperate}=await verseMemberAccess({cookies:await cookies()});
 const canEdit=actor?.admin===true;
 const userId=canEdit?actor!.userId:undefined;
 let publication=defaultVersePublication(),storageUnavailable=false;
 try{publication=await loadVersePublication();}catch{storageUnavailable=true;}
 if(storageUnavailable&&process.env.VERCEL_ENV==='production')return <main className="p-6 text-slate-100"><h1>TROO-VERSE</h1><p>Published world storage is temporarily unavailable. Please reload shortly.</p></main>;

 return <main className="min-h-screen bg-gradient-to-b from-[#07121f] to-[#111b2b] px-4 py-6 text-slate-100 md:px-8"><section className="mx-auto max-w-7xl space-y-5"><header className="flex flex-wrap items-end justify-between gap-3"><div>{canEdit&&<a href="/green-terrain?world=troo-verse" className="inline-block rounded-lg border border-amber-200 bg-amber-300 px-4 py-2 text-sm font-bold text-slate-950 shadow-[0_0_18px_rgba(253,224,71,.3)]">Move / add buildings · World Editor</a>}<h1 className="mt-2 text-3xl font-semibold tracking-tight">TROO-VERSE · Expanded city</h1><p className="text-sm text-slate-300">{canEdit?'Published Green Terrain layout · administrator access':'Published city · pedestrian access for everyone'} · Original TROO Town preserved</p></div><a href="/troo-town" className="rounded-lg border border-slate-600 px-3 py-2 text-sm hover:border-cyan-300">Return to TROO Town</a></header>{storageUnavailable&&<p role="alert" className="rounded-lg border border-amber-500 p-3 text-amber-200">Published storage unavailable. Showing the default preview only; saving is disabled until storage responds.</p>}<DistrictWalkthrough canDrive={canOperate} canEdit={canEdit} publishedLayout={publication.layout} publishedNames={publication.names} layoutStorageKey={userId?layoutKey(userId):undefined}/></section></main>;
}

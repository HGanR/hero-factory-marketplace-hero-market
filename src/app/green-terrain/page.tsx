import {cookies} from 'next/headers';
import {redirect} from 'next/navigation';
import {AuthGate} from '@/components/AuthGate';
import GreenTerrainExperience from '@/components/green-terrain/GreenTerrainExperience';
import VerseTerrainEditor from '@/components/green-terrain/VerseTerrainEditor';
import {cityBrowserDraftMode} from '@/lib/troo-world/city-preview-mode';
import {engineRouteActor} from '@/lib/security/engine-route-access';

export default async function GreenTerrainPage({searchParams}:{searchParams:Promise<{world?:string}>}){
 const world=(await searchParams).world;let verseUser:number|undefined;
 if(cityBrowserDraftMode()){
  try{const actor=await engineRouteActor({cookies:await cookies()});if(actor.admin)verseUser=actor.userId;}catch{/* restricted mode remains unavailable */}
 }
 if(world==='troo-verse'){
  if(!verseUser)redirect('/green-terrain');
  return <VerseTerrainEditor userId={verseUser}/>;
 }
 return <AuthGate redirectTo="/green-terrain" showWalletAuth={false}><GreenTerrainExperience verseEditorAvailable={Boolean(verseUser)}/></AuthGate>;
}

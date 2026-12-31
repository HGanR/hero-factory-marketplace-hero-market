import {cookies} from 'next/headers';
import {redirect} from 'next/navigation';
import {AuthGate} from '@/components/AuthGate';
import GreenTerrainExperience from '@/components/green-terrain/GreenTerrainExperience';
import VerseTerrainEditor from '@/components/green-terrain/VerseTerrainEditor';
import {cityBrowserDraftMode} from '@/lib/troo-world/city-preview-mode';
import {verseMemberAccess} from '@/lib/troo-world/verse-member-access';

export default async function GreenTerrainPage({searchParams}:{searchParams:Promise<{world?:string;building?:string}>}){
 const {world,building}=await searchParams;let verseUser:number|undefined,canOperate=false;
 if(cityBrowserDraftMode()){
  try{const access=await verseMemberAccess({cookies:await cookies()});if(access.actor?.admin)verseUser=access.actor.userId;canOperate=access.canOperate;}catch{/* restricted mode remains unavailable */}
 }
 if(world==='troo-verse'){
  if(!verseUser)redirect('/green-terrain');
  return <VerseTerrainEditor userId={verseUser} canOperate={canOperate} initialAssetId={building}/>;
 }
 return <AuthGate redirectTo="/green-terrain" showWalletAuth={false}><GreenTerrainExperience verseEditorAvailable={Boolean(verseUser)}/></AuthGate>;
}

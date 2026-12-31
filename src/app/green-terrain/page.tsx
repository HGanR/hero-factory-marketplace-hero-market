import {cookies} from 'next/headers';
import {redirect} from 'next/navigation';
import {AuthGate} from '@/components/AuthGate';
import GreenTerrainExperience from '@/components/green-terrain/GreenTerrainExperience';
import GreenTerrainWorkspace from '@/components/green-terrain/GreenTerrainWorkspace';
import {verseWorldAvailable} from '@/lib/troo-world/city-preview-mode';
import {verseMemberAccess} from '@/lib/troo-world/verse-member-access';

export default async function GreenTerrainPage({searchParams}:{searchParams:Promise<{world?:string;building?:string}>}){
 const {world,building}=await searchParams;let verseUser:number|undefined,canOperate=false;
 if(verseWorldAvailable()){
  try{const access=await verseMemberAccess({cookies:await cookies()});if(access.actor?.admin)verseUser=access.actor.userId;canOperate=access.canOperate;}catch{/* restricted mode remains unavailable */}
 }
 if(world==='troo-verse'&&!verseUser)redirect('/green-terrain');
 return <AuthGate redirectTo="/green-terrain" showWalletAuth={false}>{verseUser?<GreenTerrainWorkspace userId={verseUser} canOperate={canOperate} initialWorld={world==='troo-verse'?'troo-verse':'troo-town'} initialAssetId={building}/>:<GreenTerrainExperience/>}</AuthGate>;
}

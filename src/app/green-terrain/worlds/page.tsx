import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { engineRouteActor } from '@/lib/security/engine-route-access';
import CityWorldManager from '@/components/city-v2/CityWorldManager';
import { cityBrowserDraftMode } from '@/lib/troo-world/city-preview-mode';
export const dynamic = 'force-dynamic';
export default async function WorldManagerPage({searchParams}:{searchParams:Promise<{drafts?:string}>}) {
  const cookieStore = await cookies();
  let authorized = false;
  try { authorized = (await engineRouteActor({cookies:cookieStore})).admin; } catch { /* fail closed */ }
  if (!authorized) redirect('/green-terrain');
  if(cityBrowserDraftMode()&&(await searchParams).drafts!=='1')redirect('/green-terrain?world=troo-verse');
  return <CityWorldManager browserDraftMode={cityBrowserDraftMode()}/>;
}

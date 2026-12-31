import {eq} from 'drizzle-orm';
import {getDb,withDbTimeout} from '@/lib/db';
import {marketplaceUsers} from '@/lib/db/schema';
import {engineRouteActor,type EngineRouteActor} from '@/lib/security/engine-route-access';

type CookieRequest=Parameters<typeof engineRouteActor>[0];
export type VerseAccess={actor:EngineRouteActor|null;canOperate:boolean};
/** Read only the current member's approval flags; a signed token alone does not grant
 * operating privileges. Guests, pending, suspended and unverifiable accounts walk only. */
export async function verseMemberAccess(request:CookieRequest):Promise<VerseAccess>{
 let actor:EngineRouteActor;
 try{actor=await engineRouteActor(request);}catch{return {actor:null,canOperate:false};}
 try{
  const id=actor.userId;
  const rows=await withDbTimeout((async()=>{
   const db=await getDb();
   return await db.select({isActive:marketplaceUsers.isActive,isApproved:marketplaceUsers.isApproved})
    .from(marketplaceUsers).where(eq(marketplaceUsers.id,id)).limit(1);
  })(),5000,'TROO-VERSE membership');
  return {actor,canOperate:rows[0]?.isActive===true&&rows[0]?.isApproved===true};
 }catch{return {actor,canOperate:false};}
}

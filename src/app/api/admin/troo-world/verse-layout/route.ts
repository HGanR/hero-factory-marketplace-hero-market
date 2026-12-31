import {NextRequest,NextResponse} from 'next/server';
import {engineRouteActor,requireSameOrigin,EngineAccessError} from '@/lib/security/engine-route-access';
import {verseWorldAvailable} from '@/lib/troo-world/city-preview-mode';
import {loadVersePublication,saveVersePublication,VersePublicationConflict} from '@/lib/troo-world/verse-publication-store';
import {loadGreenLayout} from '@/lib/troo-world/green-terrain-store';
import {memberCatalog} from '@/lib/troo-world/verse-layout';
import {validateVersePublication} from '@/lib/troo-world/verse-publication';
export const dynamic='force-dynamic';
export const runtime='nodejs';
const headers={'Cache-Control':'private, no-store, max-age=0'};
const result=(body:object,status=200)=>NextResponse.json(body,{status,headers});
async function authorize(request:NextRequest){
 if(!verseWorldAvailable())throw new EngineAccessError('World unavailable',404);
 const actor=await engineRouteActor(request);
 if(!actor.admin)throw new EngineAccessError('Administrator access required',403);
}
function failure(e:unknown){
 if(e instanceof EngineAccessError)return result({ok:false,error:e.message},e.status);
 if(e instanceof VersePublicationConflict||(e as {code?:string})?.code==='ER_DUP_ENTRY')return result({ok:false,error:'The published world changed. Reload before saving.'},409);
 return result({ok:false,error:'World storage unavailable. No save was confirmed.'},503);
}
export async function GET(request:NextRequest){
 try{await authorize(request);const publication=await loadVersePublication();let members:ReturnType<typeof memberCatalog>=[];try{members=memberCatalog((await loadGreenLayout())?.layout);}catch{/* Existing world remains editable even if its member catalog cannot load. */}return result({ok:true,publication,members});}catch(e){return failure(e);}
}
export async function PUT(request:NextRequest){
 try{
  await authorize(request);requireSameOrigin(request);
  if(Number(request.headers.get('content-length'))>32000)return result({ok:false,error:'Layout too large'},413);
  // Bound the input before JSON parsing, including chunked requests.
  const reader=request.body?.getReader();if(!reader)return result({ok:false,error:'Missing layout'},400);
  let size=0,text='';const decoder=new TextDecoder();
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>32000){await reader.cancel();return result({ok:false,error:'Layout too large'},413);}text+=decoder.decode(value,{stream:true});}text+=decoder.decode();}finally{reader.releaseLock();}
  let draft,expected;
  try{const body=JSON.parse(text);if(!body||typeof body!=='object'||Object.keys(body).some(k=>!['publication','expectedRevision'].includes(k))||!Number.isSafeInteger(body.expectedRevision)||body.expectedRevision<0||body.expectedRevision>=2147483647)throw Error('Invalid revision');expected=body.expectedRevision;draft=validateVersePublication(body.publication);}catch{return result({ok:false,error:'Invalid world layout or revision'},400);}
  if(Object.keys(draft.layout.memberAssets??{}).length){const members=memberCatalog((await loadGreenLayout())?.layout);if(Object.values(draft.layout.memberAssets??{}).some(a=>!members.some(m=>m.url===a.url&&m.name===a.name&&m.scale===a.scale)))return result({ok:false,error:'Select only member assets currently published in Green Terrain.'},400);}
  return result({ok:true,publication:await saveVersePublication(draft,expected)});
 }catch(e){return failure(e);}
}

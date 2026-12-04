import { NextRequest, NextResponse } from "next/server";
import { get } from "@vercel/blob";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
const missing=()=>new NextResponse(null,{status:404,headers});
export async function GET(request:NextRequest,{params}:{params:Promise<{id:string}>}){
 const {id}=await params;
 if(!/^[0-9a-f-]{36}(?:-[A-Za-z0-9]+)?\.(mp4|gif)$/.test(id))return missing();
 try{
 const catalog=await get("reality-media/catalog/"+id+".json",{access:"private"});
 if(!catalog||catalog.statusCode!==200)return missing();
 const entry=JSON.parse(await new Response(catalog.stream).text());
 const mime=id.endsWith(".mp4")?"video/mp4":"image/gif";
 if(entry.published!==true||entry.pathname!=="reality-media/drafts/"+id||entry.mime!==mime)return missing();
 const media=await get(entry.pathname,{access:"private"});
 if(!media||media.statusCode!==200)return missing();
 if(media.blob.contentType!==mime){await media.stream.cancel();return missing();}
 return new NextResponse(media.stream,{headers:{...headers,"Content-Type":mime,"Accept-Ranges":"none","Content-Disposition":"inline"}});
 }catch{return new NextResponse(null,{status:503,headers});}
}

import { NextRequest, NextResponse } from "next/server";
import { list, get } from "@vercel/blob";
import { selectPresentation, type RealityPresentation } from "@/lib/reality-media/select-presentation";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function POST(req:NextRequest){
 const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"no-store"}});
 if(req.headers.get("origin")!==req.nextUrl.origin)return reply({error:"Invalid origin"},403);
 try{
 const body=await req.json();
 if(typeof body.topic!=="string"||body.topic.length>1000)return reply({error:"Invalid topic"},400);
 const catalog=await list({prefix:"reality-media/catalog/",limit:100});
 const entries=await Promise.all(catalog.blobs.map(async b=>{const item=await get(b.pathname,{access:"private"});if(!item||item.statusCode!==200)return null;const e=JSON.parse(await new Response(item.stream).text()) as RealityPresentation;return e.published===true&&typeof e.title==="string"&&typeof e.service==="string"&&typeof e.keywords==="string"&&/^reality-media\/drafts\/[0-9a-f-]{36}(?:-[A-Za-z0-9]+)?\.(mp4|gif)$/.test(e.pathname)?e:null;}));
 const selected=selectPresentation(body.topic,entries.filter((e):e is RealityPresentation=>e!==null));
 return reply({presentation:selected?{url:"/api/public/reality-media/"+selected.pathname.split("/").pop(),mime:selected.mime}:null});
 }catch{return reply({presentation:null},503);}
}

import { NextRequest, NextResponse } from "next/server";
import { list, put, head, get } from "@vercel/blob";
import { resolveNpcAdminSession } from "@/lib/admin/require-npc-admin";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const prefix="reality-media/catalog/";
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"no-store"}});
const valid=(s:unknown):s is string=>typeof s==="string"&&/^reality-media\/drafts\/[0-9a-f-]{36}(?:-[A-Za-z0-9]+)?\.(mp4|gif)$/.test(s);
export async function GET(req:NextRequest){
 if(!await resolveNpcAdminSession(req))return reply({error:"Unauthorized"},401);
 try{const result=await list({prefix,limit:100});const entries=await Promise.all(result.blobs.map(async b=>{const item=await get(b.pathname,{access:"private"});if(!item||item.statusCode!==200)throw new Error("Catalog entry unavailable");return JSON.parse(await new Response(item.stream).text());}));return reply({entries,hasMore:result.hasMore});}catch{return reply({error:"Catalog unavailable"},503);}
}
export async function POST(req:NextRequest){
 if(!await resolveNpcAdminSession(req))return reply({error:"Unauthorized"},401);
 if(req.headers.get("origin")!==req.nextUrl.origin)return reply({error:"Invalid origin"},403);
 try{
 const p=await req.json();
 if(!valid(p.pathname)||typeof p.title!=="string"||!p.title.trim()||p.title.length>160||typeof p.service!=="string"||p.service.length>120||typeof p.keywords!=="string"||p.keywords.length>500||typeof p.published!=="boolean")return reply({error:"Invalid presentation"},400);
 const media=await head(p.pathname);
 if(media.pathname!==p.pathname||media.size>100*1024*1024||media.contentType!==(p.pathname.endsWith(".mp4")?"video/mp4":"image/gif"))return reply({error:"Invalid stored media"},400);
 const id=p.pathname.split("/").pop()!;
 await put(prefix+id+".json",JSON.stringify({pathname:p.pathname,title:p.title.trim(),service:p.service.trim(),keywords:p.keywords.trim(),published:p.published,mime:media.contentType}),{access:"private",contentType:"application/json",addRandomSuffix:false,allowOverwrite:true});
 return reply({saved:true,published:p.published});
 }catch{return reply({error:"Catalog save failed"},503);}
}

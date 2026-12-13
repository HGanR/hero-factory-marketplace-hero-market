"use client";
import React,{useState,useRef} from "react";
import {Dialog,DialogContent,DialogHeader,DialogTitle} from "@/components/ui/dialog";
export function ProfileImageEditor({kind,current,onClose,onSaved}:{kind:"banner"|"avatar";current:string|null;onClose:()=>void;onSaved:(image:string|null)=>void}){
 const [src,setSrc]=useState(current),[zoom,setZoom]=useState(1),[x,setX]=useState(50),[y,setY]=useState(50),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const drag=useRef<{x:number;y:number;px:number;py:number}|null>(null);
 const img=useRef<HTMLImageElement>(null);
 const aspect=kind==="banner"?5:1;
 const clamp=(v:number)=>Math.max(0,Math.min(100,v));
 async function pick(file?:File){if(!file)return;setError("");if(!["image/jpeg","image/png","image/webp"].includes(file.type)||file.size>12000000){setError("Choose a JPEG, PNG or WebP under 12 MB.");return;}const reader=new FileReader();reader.onload=()=>{setSrc(String(reader.result));setZoom(1);setX(50);setY(50)};reader.onerror=()=>setError("Image could not be read.");reader.readAsDataURL(file);}
 async function save(remove=false){setBusy(true);setError("");try{
 let image:string|null=null;
 if(!remove){const i=img.current;if(!i?.naturalWidth)throw new Error("Select an image first.");
 const c=document.createElement("canvas");c.width=kind==="banner"?1600:512;c.height=c.width/aspect;
 const ctx=c.getContext("2d");if(!ctx)throw new Error("Image processing unavailable.");
 const scale=Math.max(c.width/i.naturalWidth,c.height/i.naturalHeight)*zoom;
 const w=i.naturalWidth*scale,h=i.naturalHeight*scale;
 ctx.fillStyle="#071426";ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(i,(c.width-w)*x/100,(c.height-h)*y/100,w,h);image=c.toDataURL("image/jpeg",.86);}
 const r=await fetch("/api/member/profile-images",{method:"PUT",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({kind,image})});if(!r.ok)throw new Error("Profile storage unavailable or session expired. Your existing image is unchanged.");onSaved(image);onClose();
 }catch(e){setError(e instanceof Error?e.message:"Save failed");}finally{setBusy(false)}}
 return <Dialog open onOpenChange={v=>{if(!v&&!busy)onClose()}}><DialogContent className="bg-slate-950 text-cyan-50 border-cyan-500 max-w-2xl"><DialogHeader><DialogTitle>Edit {kind}</DialogTitle></DialogHeader>
 <label className="block">Upload image<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={e=>void pick(e.target.files?.[0])}/></label>
 <div className="relative overflow-hidden bg-slate-900 border border-cyan-400 mx-auto touch-none" style={{aspectRatio:aspect,width:kind==="avatar"?"min(240px,100%)":"100%",borderRadius:kind==="avatar"?"50%":8}} onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);drag.current={x:e.clientX,y:e.clientY,px:x,py:y}}} onPointerMove={e=>{if(!drag.current)return;setX(clamp(drag.current.px-(e.clientX-drag.current.x)/e.currentTarget.clientWidth*100));setY(clamp(drag.current.py-(e.clientY-drag.current.y)/e.currentTarget.clientHeight*100))}} onPointerUp={()=>drag.current=null} onPointerCancel={()=>drag.current=null}>
 {src&&<img ref={img} src={src} alt="Crop preview" draggable={false} className="w-full h-full object-cover pointer-events-none" style={{objectPosition:x+"% "+y+"%",transform:"scale("+zoom+")",transformOrigin:x+"% "+y+"%"}}/>}</div>
 <label>Zoom<input className="w-full" type="range" min={1} max={4} step={.01} value={zoom} onChange={e=>setZoom(Number(e.target.value))}/></label>
 <label>Horizontal position<input className="w-full" type="range" min={0} max={100} value={x} onChange={e=>setX(Number(e.target.value))}/></label>
 <label>Vertical position<input className="w-full" type="range" min={0} max={100} value={y} onChange={e=>setY(Number(e.target.value))}/></label>
 {error&&<p role="alert" className="text-red-300">{error}</p>}
 <div className="flex flex-wrap gap-3"><button disabled={busy} onClick={()=>{setZoom(1);setX(50);setY(50)}}>Reset position</button><button disabled={busy} onClick={()=>void save(true)}>Remove</button><button disabled={busy} onClick={onClose}>Cancel</button><button className="border border-cyan-400 rounded px-4 py-2" disabled={busy||!src} onClick={()=>void save()}> {busy?"Saving…":"Save image"}</button></div></DialogContent></Dialog>
}

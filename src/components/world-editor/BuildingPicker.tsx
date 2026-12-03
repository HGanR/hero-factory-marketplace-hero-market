"use client";
import {Component,useEffect,useState,type ReactNode} from "react";
import dynamic from "next/dynamic";
import {OwnedAssetLibrary,type OwnedAsset} from "./OwnedAssetLibrary";
import {WalletConnectButton} from "./WalletConnectButton";
const Preview=dynamic(()=>import("./BuildingPreview"),{ssr:false,loading:()=> <p>Loading 3D viewer…</p>});
class PreviewBoundary extends Component<{children:ReactNode},{failed:boolean}>{
 state={failed:false};
 static getDerivedStateFromError(){return {failed:true};}
 render(){return this.state.failed?<p role="status">3D preview unavailable for this building. Use Previous or Next to continue browsing.</p>:this.props.children;}
}
import {OBJECT_LIBRARY,libraryModelUrl} from "@/lib/troo-world/shared-asset-library";
type Asset=OwnedAsset & {tokenPrice:number};
type BrowseAsset={id:string;name:string;modelUrl?:string|null;tokenPrice?:number;libraryOnly?:boolean};
function mergeLibrary(assets:Asset[]):BrowseAsset[]{return [...assets,...OBJECT_LIBRARY.filter(item=>!assets.some(a=>libraryModelUrl(item.key)&&a.modelUrl===libraryModelUrl(item.key))).map(item=>({id:"library:"+item.key,name:item.label,modelUrl:libraryModelUrl(item.key),libraryOnly:true}))];}
export default function BuildingPicker({authenticated}:{authenticated:boolean}){
 const [catalog,setCatalog]=useState<BrowseAsset[]>([]),[owned,setOwned]=useState<OwnedAsset[]>([]);
 const [index,setIndex]=useState(0),[stage,setStage]=useState(0),[wall,setWall]=useState("#a1a1aa"),[trim,setTrim]=useState("#243342"),[sign,setSign]=useState(""),[error,setError]=useState(""),[loading,setLoading]=useState(true);
 async function inventory(){const r=await fetch("/api/world-assets/me",{cache:"no-store"});if(!r.ok)throw new Error("Inventory unavailable");const d=await r.json();setOwned(d.assets??[]);}
 useEffect(()=>{let active=true;Promise.all([fetch("/api/world-assets",{cache:"no-store"}),fetch("/api/world-assets/visibility",{cache:"no-store"})]).then(async ([r,v])=>{if(!r.ok||!v.ok)throw new Error("Catalog or visibility settings unavailable");return [await r.json(),await v.json()]}).then(([d,v])=>{if(active){const hidden=new Set<string>(v.hidden??[]);setCatalog(mergeLibrary(d.assets??[]).filter(a=>!hidden.has(a.id)&&!OBJECT_LIBRARY.some(item=>hidden.has("library:"+item.key)&&libraryModelUrl(item.key)===a.modelUrl)));setIndex(0)}}).catch(e=>{if(active)setError(e.message)}).finally(()=>{if(active)setLoading(false)});if(authenticated)void inventory().catch(e=>{if(active)setError(e.message)});else setOwned([]);return()=>{active=false}},[authenticated]);
 const asset=catalog[index];const isOwned=authenticated&&!!asset&&owned.some(a=>a.id===asset.id);
 const [draftBusy,setDraftBusy]=useState(false),[draftNotice,setDraftNotice]=useState("");
 useEffect(()=>{if(stage!==1||!isOwned||!asset)return;let active=true;setDraftBusy(true);setDraftNotice("");fetch("/api/world-assets/property-draft?assetId="+encodeURIComponent(asset.id),{cache:"no-store"}).then(async r=>{if(!r.ok)throw Error("Saved customization unavailable");return r.json()}).then(d=>{if(active&&d.draft){setSign(d.draft.sign);setWall(d.draft.wall);setTrim(d.draft.trim)}}).catch(e=>{if(active)setDraftNotice(e.message)}).finally(()=>{if(active)setDraftBusy(false)});return()=>{active=false}},[stage,isOwned,asset?.id]);
 async function saveDraft(){if(!asset||!isOwned||draftBusy)return;setDraftBusy(true);setDraftNotice("");try{const r=await fetch("/api/world-assets/property-draft",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({assetId:asset.id,sign,wall,trim})});const d=await r.json();if(!r.ok||!d.success)throw Error(d.error||"Save failed");setDraftNotice("Customization saved.");}catch(e){setDraftNotice(e instanceof Error?e.message:"Save failed")}finally{setDraftBusy(false)}}
 const change=(n:number)=>{setIndex(i=>(i+n+catalog.length)%catalog.length);setStage(0);setSign("");setWall("#a1a1aa");setTrim("#243342");};
 return <section className="building-picker">
 <h2>Welcome to TROO-TOWN</h2><p>Pick a storefront, make it yours, give it an AI agent, and place it in the world.</p>
 <nav>{["Building","Customize","Agent","World"].map((s,i)=><button key={s} disabled={i>1||i===1&&!isOwned} aria-current={stage===i?"step":undefined} onClick={()=>setStage(i)}>{i+1}. {s}</button>)}</nav>
 {error&&<p role="alert">{error}</p>}
 {loading?<p>Loading buildings…</p>:!asset?<p>No published buildings available.</p>:<div className="picker-grid">
 <div><div className="picker-view">{asset.modelUrl?<PreviewBoundary key={asset.id}><Preview url={asset.modelUrl} wall={stage===1?wall:""} trim={stage===1?trim:""}/></PreviewBoundary>:<p>3D model unavailable</p>}</div><div className="picker-nav"><button onClick={()=>change(-1)} disabled={stage!==0}>Previous</button><span>{index+1} / {catalog.length}</span><button onClick={()=>change(1)} disabled={stage!==0}>Next</button></div></div>
 <aside><h3>{asset.name}</h3><p>{isOwned?"Owned":asset.libraryOnly?"Preview only":asset.tokenPrice?.toLocaleString()+" TROO"}</p>
 {stage===0?<><WalletConnectButton/>{asset.libraryOnly?<p>This Green Terrain asset is not currently listed for purchase.</p>:!authenticated?<p>Sign in through the <a href="/dashboard">member dashboard</a> to obtain and customize buildings.</p>:isOwned?<button onClick={()=>setStage(1)}>Customize building</button>:<><p>Obtain this building using the existing asset checkout below.</p><OwnedAssetLibrary key={asset.id} checkoutAssetId={asset.id} embedded assets={owned} selectedAssetId={null} onSelectAsset={()=>{}} onAssetPurchased={()=>{void inventory().catch(e=>setError(e.message))}}/></>}</>:<><fieldset disabled={draftBusy||!isOwned}><label>Sign name<input maxLength={80} value={sign} onChange={e=>setSign(e.target.value)}/></label><label>Wall color<input type="color" value={wall} onChange={e=>setWall(e.target.value)}/></label><label>Trim color<input type="color" value={trim} onChange={e=>setTrim(e.target.value)}/></label><p>Sign preview: {sign||asset.name}</p><button onClick={()=>void saveDraft()} disabled={draftBusy||!isOwned}>Save Customization</button></fieldset><p role="status">{draftBusy?"Working…":draftNotice}</p><p>Agent assignment and world placement are not connected yet.</p><button disabled={draftBusy} onClick={()=>setStage(0)}>Back to buildings</button></>}
 </aside></div>}
 <style>{`.building-picker{padding:24px;border:1px solid #24566b;border-radius:16px;background:#0b131e;color:#e0f4ff;margin-bottom:24px}.building-picker nav,.picker-nav{display:flex;gap:8px;justify-content:space-between;flex-wrap:wrap;margin:16px 0}.building-picker button{border:1px solid #29899e;background:#142b38;color:#d9faff;padding:9px 12px;border-radius:8px}.building-picker button[aria-current]{background:#087d94}.building-picker button:disabled{opacity:.45}.picker-grid{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr);gap:20px}.building-picker aside{padding:16px;border:1px solid #24566b;border-radius:12px}.building-picker label{display:flex;flex-direction:column;gap:6px;margin:12px 0}.building-picker input{background:#142b38;color:white;border:1px solid #29899e;border-radius:6px;padding:8px;max-width:100%}@media(max-width:760px){.picker-grid{grid-template-columns:1fr}}`}</style>
 </section>
}

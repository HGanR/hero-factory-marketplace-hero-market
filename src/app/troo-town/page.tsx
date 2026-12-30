"use client";
import dynamic from "next/dynamic";
import {Component,useCallback,useEffect,useRef,useState,type ReactNode} from "react";
import {startTownLayoutRequest,type TownLayoutRequest} from "@/components/green-terrain/town-layout-request";
import {chooseTownGraphics,readTownGraphicsMarker,markTownGraphicsStartup,clearTownGraphicsStartup,resetTownGraphicsWarning,type TownGraphicsDecision} from "@/lib/troo-world/graphics-safety";
import TownCompatibilityView from "@/components/green-terrain/TownCompatibilityView";
import TrooPortal from "@/components/green-terrain/TrooPortal";
function PortalLoading(){return <TrooPortal/>}
const GreenTerrainExperience=dynamic(()=>import("@/components/green-terrain/GreenTerrainExperience"),{ssr:false,loading:PortalLoading});
function browserStorage(){try{return window.localStorage}catch{return undefined}}
function keepCompatibilityUrl(){try{const url=new URL(window.location.href);url.searchParams.set('graphics','safe');window.history.replaceState(window.history.state,'',url)}catch{/* stay in this view */}}
class GraphicsBoundary extends Component<{children:ReactNode;onFailure:()=>void},{failed:boolean}>{
 state={failed:false};
 static getDerivedStateFromError(){return {failed:true}}
 componentDidCatch(){this.props.onFailure()}
 render(){return this.state.failed?null:this.props.children}
}
export default function TrooTownPage(){
 const [initialRequest,setInitialRequest]=useState<TownLayoutRequest>();
 const [decision,setDecision]=useState<TownGraphicsDecision>();
 const [failed,setFailed]=useState(false);
 const token=useRef('');
 const selectedForMount=useRef<TownGraphicsDecision|undefined>(undefined);
 // No hardware probe and no dynamic viewer mount until the policy has been evaluated.
 // Keep the decision stable through React Strict Mode's effect replay.
 useEffect(()=>{
  const selected=selectedForMount.current??chooseTownGraphics({userAgent:navigator.userAgent,platform:navigator.platform,search:window.location.search,interrupted:readTownGraphicsMarker(browserStorage())});
  selectedForMount.current=selected;setDecision(selected);
  if(selected.mode==='safe')return;
  const controller=new AbortController();
  token.current=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
  markTownGraphicsStartup(browserStorage(),token.current);
  setInitialRequest(startTownLayoutRequest(controller.signal));
  return()=>controller.abort();
 },[]);
 const ready=useCallback(()=>{clearTownGraphicsStartup(browserStorage(),token.current)},[]);
 const failure=useCallback(()=>{markTownGraphicsStartup(browserStorage(),token.current||'interrupted');setFailed(true)},[]);
 const safe=useCallback(()=>{clearTownGraphicsStartup(browserStorage(),token.current);keepCompatibilityUrl();setDecision({mode:'safe',reason:'requested'})},[]);
 const reset=useCallback(()=>{resetTownGraphicsWarning(browserStorage());keepCompatibilityUrl();setDecision({mode:'safe',reason:'requested'});setFailed(false)},[]);
 if(!decision)return <main style={{minHeight:'100dvh',padding:30,background:'#0a1324',color:'#ecf8ff'}} role="status">Preparing Troo Town…</main>;
 if(failed||decision.mode==='safe')return <TownCompatibilityView reason={failed?'graphics-failure':decision.reason} onReset={decision.reason==='affected-browser'?undefined:reset}/>;
 return initialRequest
  ? <><GraphicsBoundary onFailure={failure}><GreenTerrainExperience readOnly initialLayoutRequest={initialRequest} graphicsProfile={decision.mode} onGraphicsReady={ready} onGraphicsFailure={failure}/></GraphicsBoundary><button type="button" onClick={safe} style={{position:'fixed',bottom:14,right:14,zIndex:700,border:'1px solid #80d9f4',background:'#10263a',color:'#e8faff',padding:'8px 12px',borderRadius:7,cursor:'pointer'}}>Compatibility view</button></>
  : <PortalLoading/>;
}

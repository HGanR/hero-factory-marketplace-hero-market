"use client";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { startTownLayoutRequest, type TownLayoutRequest } from "@/components/green-terrain/town-layout-request";
import TrooPortal from "@/components/green-terrain/TrooPortal";
function PortalLoading(){return <TrooPortal/>}
const GreenTerrainExperience=dynamic(()=>import("@/components/green-terrain/GreenTerrainExperience"),{ssr:false,loading:PortalLoading});
/** Same renderer and saved green-terrain snapshot as the editor. No localStorage fallback. */
export default function TrooTownPage(){
  const [initialRequest,setInitialRequest]=useState<TownLayoutRequest>();
  useEffect(()=>{
    const controller=new AbortController();
    // Start the fresh published-layout request before mounting the heavy viewer.
    setInitialRequest(startTownLayoutRequest(controller.signal));
    return()=>controller.abort();
  },[]);
  return initialRequest
    ? <GreenTerrainExperience readOnly initialLayoutRequest={initialRequest}/>
    : <PortalLoading/>;
}


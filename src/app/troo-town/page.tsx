"use client";
import dynamic from "next/dynamic";
import TrooPortal from "@/components/green-terrain/TrooPortal";
function PortalLoading(){return <TrooPortal/>}
const GreenTerrainExperience=dynamic(()=>import("@/components/green-terrain/GreenTerrainExperience"),{ssr:false,loading:PortalLoading});
/** Same renderer and saved green-terrain snapshot as the editor. No localStorage fallback. */
export default function TrooTownPage(){return <GreenTerrainExperience readOnly/>}

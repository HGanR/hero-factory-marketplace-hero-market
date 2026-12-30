/**
 * Green Terrain World Page — ADMIN ONLY
 * Protected editing environment for the green terrain world.
 * Shared renderer: Green Terrain edits, Troo Town reads the same saved snapshot.
 * 
 * Features: Building dropdown labels, fly-in camera, first-person navigation,
 * functional elevators, seated agents with animations, WASD controls
 */

"use client";
import TownIntersection from './TownIntersection';
import PropertyListings from "./PropertyListings";
import { OasisPlatform, MetropolisRim, OASIS_HEIGHT, type WorldTier } from "./OasisTier";

import {moveAirportPart,airportPartOrigin,type AirportPartId} from '@/lib/troo-world/airport-parts';
import BuildingInteriorLayer from '../world-viewer/BuildingInteriorLayer';
import {officeEntry,officeWalker,isOffice,isRecordingStudio,isStudioV9,isNFTStudio,isSovereignID,importedBuildingName,BUILDING_NAMES} from '@/lib/troo-world/office-building';
import {sovereignIDExterior} from "@/lib/troo-world/sovereign-id-navigation";
import { findLandingStudioPlacement, parseLandingDestination } from "@/lib/troo-world/landing-destination";
import type {InteriorItem} from '@/lib/world-assets/interior';
import {STOREFRONT,STOREFRONTS} from '@/lib/world-assets/storefront';

import NeonBulletExpress from "./NeonBulletExpress";
import TrooPortal from "./TrooPortal";
import { useState, useCallback, useEffect, useRef, useMemo, Suspense, lazy } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls, Html, Text, useProgress } from "@react-three/drei";
import * as THREE from "three";
import dynamic from "next/dynamic";
import { GREEN_WORLD_ID, DEFAULT_BUILDINGS, validateLayout, modelUrl, type GreenLayout, type BuildingId, type BuildingState } from "@/lib/troo-world/green-terrain-layout";
import {admissionEvent,type StadiumEvent} from '@/lib/troo-world/stadium-events';
import {rotateTownSelection,INTERSECTION_SPAWN,type TownSelection} from "@/lib/troo-world/town-placement";
import TownPresenceLayer from './TownPresenceLayer';
import TownWalkingView from './TownWalkingView';
import type {TownBox,Point3} from '@/lib/troo-world/town-collision';
import TownEnvironment from "./TownEnvironment";
import TownRenderQuality from "./TownRenderQuality";
import TownVoicePanel from './TownVoicePanel';
import {useTownPresence,type EventConnection} from './useTownPresence';
import {eyeHeightFor,presenceLocked,presencePlacementKey,type PresenceIdentity,type PresencePose} from '@/lib/troo-world/presence-model';
import TouchWalkControls from "./TouchWalkControls";
import type {WalkInput} from "@/lib/troo-world/touch-navigation";
import AmbientTown from "@/components/green-terrain/AmbientTown";
import {AIRPORT,isAirport,placeAirport,airportView,type ImportedPlacement} from '@/lib/troo-world/airport';
import {TERRAIN_LIBRARY_ASSETS,placeTerrainLibraryAsset} from '@/lib/troo-world/terrain-library';
import ImportedTownModels from "@/components/green-terrain/ImportedTownModels";
import { WorldObjectRenderer, type WorldObjectType } from "@/components/green-terrain/WorldObjects";
import { useSavedTownLayout } from "./useSavedTownLayout";
import type { TownLayoutRequest } from "./town-layout-request";
import { FLAT_RADIUS, PLAIN_CENTERS, terrainHeight } from "@/lib/troo-world/terrain-height";
import { TROOTHHERTZ_AGENTS, type TroothAgent } from "@/components/green-terrain/TroothhertzTower";
import CameraController, { type CameraState, type BuildingTarget, type PlainTarget } from "@/components/green-terrain/CameraController";
import FirstPersonControls, { type BuildingBounds, type HoveredAgentInfo, type CollisionBox } from "@/components/green-terrain/FirstPersonControls";
import {stadiumEntry,fromInteriorLocal,stadiumFloorAt,constrainStadiumMotion,constrainRoomMotion,worldOrbitEnabled,type InteriorFrame} from "@/lib/troo-world/stadium-navigation";
import TownCameraCollision from "@/components/green-terrain/TownCameraCollision";
import WorldFirstPersonControls from "@/components/green-terrain/WorldFirstPersonControls";
import FunctionalElevator from "@/components/green-terrain/FunctionalElevator";
import SeatedAgent from "@/components/green-terrain/SeatedAgent";
import type { AgentData } from "@/data/greenTerrainBuildingData";
import { BUILDING_CONFIG, getAgentsByFloor } from "@/data/greenTerrainBuildingData";

// Keep editor tools and on-demand panels out of the public viewer's initial bundle.
const PropertyAgentAssignmentEditor = dynamic(() => import("./PropertyAgentAssignmentEditor"), {ssr:false});
const BuildingInteriorEditor = dynamic(() => import("../world-editor/BuildingInteriorEditor"), {ssr:false});
const SelectionRotationControls = dynamic(() => import("./SelectionRotationControls"), {ssr:false});
const AirportRoutesEditor = dynamic(() => import("./AirportRoutesEditor"), {ssr:false});
const WorldManagementUI = dynamic(() => import("./WorldManagementUI"), {ssr:false});
const BuildingInfoPanel = dynamic(() => import("./BuildingInfoPanel"), {ssr:false});
const TroothhertzInfoPanel = dynamic(() => import("./TroothhertzInfoPanel"), {ssr:false});
const PropertyVisitorChat = dynamic(() => import("./PropertyVisitorChat"), {ssr:false});
const AgentChatPanel = dynamic(() => import("./AgentChatPanel"), {ssr:false});
const InteractionController = lazy(() => import('./TownEditorInteraction'));

const StadiumAdmission = dynamic(() => import('./StadiumAdmission'), {ssr:false});
const CorporateBuilding = lazy(() => import("@/components/green-terrain/CorporateBuilding"));
const MeridianTower = lazy(() => import("@/components/green-terrain/MeridianTower"));
const TroothhertzTower = lazy(() => import("@/components/green-terrain/TroothhertzTower"));
const StadiumElyseum = lazy(() => import("@/components/green-terrain/StadiumElyseum"));
const VeritasSchool = lazy(() => import("@/components/green-terrain/VeritasSchool"));

// ─── Types ────────────────────────────────────────────────────────────────────
interface TreeData { id: number; pos: [number,number,number]; scale: number; phase: number; rotationY?:number; }
interface PlacedObject {
  id: string;
  type: WorldObjectType;
  position: [number,number,number];
  rotation: [number,number,number];
  scale?: number;
}

function isInFlatZone(x: number, z: number): boolean {
  for (const [cx, cz] of PLAIN_CENTERS) {
    if (Math.sqrt((x - cx) ** 2 + (z - cz) ** 2) < FLAT_RADIUS) return true;
  }
  return false;
}

function generateInitialTrees(): TreeData[] {
  const rng=(s:number)=>{s=(s^0xdeadbeef)>>>0;s=Math.imul(s^(s>>>16),0x45d9f3b);s=Math.imul(s^(s>>>16),0x45d9f3b);return((s^(s>>>16))>>>0)/0xffffffff;};
  const out: TreeData[] = [];
  let id = 0;
  for (let i = 0; i < 200; i++) {
    const a = rng(i * 3) * Math.PI * 2, r = FLAT_RADIUS + 5 + rng(i * 3 + 1) * 55;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (isInFlatZone(x, z)) continue;
    out.push({ id: id++, pos: [x, terrainHeight(x, z), z] as [number, number, number], scale: 0.7 + rng(i * 3 + 2) * 0.8, phase: rng(i) * Math.PI * 2 });
  }
  return out;
}

// ─── Terrain ──────────────────────────────────────────────────────────────────
function Terrain({ stadiumPos }: { stadiumPos?: [number,number,number] }) {
  const geo = useMemo(() => {
    const depress = stadiumPos ? { pos: stadiumPos, radius: 45, depth: 3 } : undefined;
    const g = new THREE.PlaneGeometry(400,400,256,256);
    g.rotateX(-Math.PI/2);
    const pos=g.attributes.position as THREE.BufferAttribute;
    const cols=new Float32Array(pos.count*3);
    const cL=new THREE.Color(0x2d6a2d),cM=new THREE.Color(0x4a8a3a),cH=new THREE.Color(0x7ab84a);
    const c=new THREE.Color();
    for(let i=0;i<pos.count;i++){
      const h=terrainHeight(pos.getX(i),pos.getZ(i), depress);
      pos.setY(i,h);
      const t=Math.min(1,Math.max(0,h/8));
      if(t<0.5)c.copy(cL).lerp(cM,t*2);else c.copy(cM).lerp(cH,(t-0.5)*2);
      cols[i*3]=c.r;cols[i*3+1]=c.g;cols[i*3+2]=c.b;
    }
    g.setAttribute("color",new THREE.Float32BufferAttribute(cols,3));
    g.computeVertexNormals();
    return g;
  }, [stadiumPos?.[0], stadiumPos?.[1], stadiumPos?.[2]]);
  return <mesh geometry={geo} receiveShadow><meshLambertMaterial vertexColors /></mesh>;
}

// ─── Tree ─────────────────────────────────────────────────────────────────────
function Tree({data,isSelected}:{data:TreeData;isSelected:boolean}) {
  const ref=useRef<THREE.Group>(null);
  useFrame(({clock})=>{
    if(!ref.current)return;
    ref.current.rotation.z=Math.sin(clock.getElapsedTime()*0.8+data.phase)*0.04;
  });
  const f1=isSelected?0x4aaa4a:0x2d6a2d;
  const f2=isSelected?0x55bb50:0x3a7a35;
  const f3=isSelected?0x66cc55:0x4a8a3a;
  return (
    <group position={data.pos} scale={data.scale} rotation={[0,data.rotationY??0,0]}>
      <mesh userData={{townSolid:true}} position={[0,0.6,0]} castShadow><cylinderGeometry args={[0.08,0.14,1.2,6]}/><meshLambertMaterial color={0x5c3a1e}/></mesh>
      <group ref={ref} position={[0,1.2,0]}>
        <mesh castShadow><coneGeometry args={[0.9,1.6,7]}/><meshLambertMaterial color={f1}/></mesh>
        <mesh position={[0,0.8,0]} castShadow><coneGeometry args={[0.65,1.3,7]}/><meshLambertMaterial color={f2}/></mesh>
        <mesh position={[0,1.5,0]} castShadow><coneGeometry args={[0.4,1.0,7]}/><meshLambertMaterial color={f3}/></mesh>
      </group>
      {isSelected&&<mesh rotation={[-Math.PI/2,0,0]} position={[0,0.08,0]}><ringGeometry args={[0.9,1.1,32]}/><meshBasicMaterial color={0xffdd44} transparent opacity={0.8} side={THREE.DoubleSide}/></mesh>}
    </group>
  );
}

// ─── Sky dome ─────────────────────────────────────────────────────────────────
function Clouds() {
  const ref=useRef<THREE.Group>(null);
  const clouds=Array.from({length:14},(_,i)=>{const rng=(s:number)=>{s=(s^0xcafe1234)>>>0;s=Math.imul(s^(s>>>16),0x45d9f3b);return((s^(s>>>16))>>>0)/0xffffffff;};return{x:(rng(i*3)-0.5)*280,y:55+rng(i*3+1)*30,z:(rng(i*3+2)-0.5)*280,sx:18+rng(i)*20,sy:5+rng(i+1)*5,sz:12+rng(i+2)*14,sp:0.4+rng(i)*0.6};});
  useFrame(({clock})=>{if(!ref.current)return;const t=clock.getElapsedTime();ref.current.children.forEach((c,i)=>{c.position.x=clouds[i].x+Math.sin(t*0.05*clouds[i].sp+i)*8;});});
  return <group ref={ref}>{clouds.map((c,i)=><mesh key={i} position={[c.x,c.y,c.z]} scale={[c.sx,c.sy,c.sz]}><sphereGeometry args={[1,8,6]}/><meshLambertMaterial color={0xffffff} transparent opacity={0.65}/></mesh>)}</group>;
}

// Hills — only diagonals; no hills on bridge paths (N/S/E/W)
function DistantHills() {
  const hills = [
    { pos: [Math.cos(0.25 * Math.PI) * 150, -2, Math.sin(0.25 * Math.PI) * 150] as [number, number, number], scale: [28, 12, 28] as [number, number, number] },
    { pos: [Math.cos(0.75 * Math.PI) * 150, -2, Math.sin(0.75 * Math.PI) * 150] as [number, number, number], scale: [28, 17, 28] as [number, number, number] },
    { pos: [Math.cos(1.25 * Math.PI) * 150, -2, Math.sin(1.25 * Math.PI) * 150] as [number, number, number], scale: [36, 12, 36] as [number, number, number] },
    { pos: [Math.cos(1.75 * Math.PI) * 150, -2, Math.sin(1.75 * Math.PI) * 150] as [number, number, number], scale: [36, 17, 36] as [number, number, number] },
  ];
  return <>{hills.map((h,i)=><mesh key={i} position={h.pos} scale={h.scale}><sphereGeometry args={[1,8,6,0,Math.PI*2,0,Math.PI/2]}/><meshLambertMaterial color={0x3a7a2a} side={THREE.FrontSide}/></mesh>)}</>;
}

// ─── Building labels (dropdown with Enter Building + View Agents) ─────────────
function NexusLabel({ position, isSelected, onSelect, onViewAgents, onEnter }: {
  position:[number,number,number]; isSelected:boolean;
  onSelect:()=>void; onViewAgents:()=>void; onEnter:()=>void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Html position={[position[0], position[1]+22, position[2]]} center distanceFactor={60} zIndexRange={[50,60]}>
      <div style={{ fontFamily: "system-ui, sans-serif", userSelect: "none", textAlign: "center" }}>
        <div
          onClick={() => { onSelect(); setOpen(o => !o); }}
          style={{
            background: isSelected ? "rgba(255,221,68,0.95)" : "rgba(10,20,40,0.92)",
            border: `2px solid ${isSelected ? "#ffa500" : "#2a6fbd"}`,
            borderRadius: 10, padding: "6px 16px",
            color: isSelected ? "#000" : "#fff",
            fontSize: 13, fontWeight: 700,
            cursor: "pointer", whiteSpace: "nowrap",
            boxShadow: "0 4px 20px rgba(0,0,0,0.6)",
            letterSpacing: 0.5,
          }}
        >
          🏢 {BUILDING_CONFIG.name}
          <span style={{ marginLeft: 8, fontSize: 10, opacity: 0.7 }}>{open ? "▲" : "▼"}</span>
        </div>
        {open && (
          <div style={{
            marginTop: 6,
            background: "rgba(8,14,26,0.97)",
            border: "1px solid rgba(42,111,189,0.5)",
            borderRadius: 10,
            overflow: "hidden",
            boxShadow: "0 8px 32px rgba(0,0,0,0.7)",
            minWidth: 200,
          }}>
            <button
              onClick={() => { setOpen(false); onEnter(); }}
              style={{
                width: "100%", padding: "10px 16px",
                background: "linear-gradient(90deg,#1a3a6b,#2a6fbd)",
                border: "none", borderBottom: "1px solid rgba(255,255,255,0.08)",
                color: "#fff", fontSize: 13, fontWeight: 700,
                cursor: "pointer", textAlign: "left", display: "flex", alignItems: "center", gap: 8,
              }}
            >🚪 Enter Building</button>
            <button
              onClick={() => { setOpen(false); onViewAgents(); }}
              style={{
                width: "100%", padding: "10px 16px",
                background: "transparent",
                border: "none",
                color: "#5a9fd4", fontSize: 13, fontWeight: 600,
                cursor: "pointer", textAlign: "left", display: "flex", alignItems: "center", gap: 8,
              }}
            >👥 View AI Agents</button>
          </div>
        )}
      </div>
    </Html>
  );
}

function MeridianLabel({ position, isSelected, onSelect, onViewAgents, onEnter }: {
  position:[number,number,number]; isSelected:boolean;
  onSelect:()=>void; onViewAgents:()=>void; onEnter:()=>void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Html position={[position[0], position[1]+32, position[2]]} center distanceFactor={70} zIndexRange={[50,60]}>
      <div style={{ fontFamily: "system-ui, sans-serif", userSelect: "none", textAlign: "center" }}>
        <div
          onClick={() => { onSelect(); setOpen(o => !o); }}
          style={{
            background: isSelected ? "rgba(0,212,255,0.18)" : "rgba(5,15,35,0.92)",
            border: `2px solid ${isSelected ? "#00d4ff" : "#1a6fbd"}`,
            borderRadius: 10, padding: "6px 18px",
            color: isSelected ? "#00d4ff" : "#e0f4ff",
            fontSize: 13, fontWeight: 700,
            cursor: "pointer", whiteSpace: "nowrap",
            boxShadow: isSelected ? "0 0 20px rgba(0,212,255,0.4)" : "0 4px 20px rgba(0,0,0,0.7)",
            letterSpacing: 0.8,
            backdropFilter: "blur(8px)",
          }}
        >
          🏙️ Meridian Tower Agents
          <span style={{ marginLeft: 8, fontSize: 10, opacity: 0.7 }}>{open ? "▲" : "▼"}</span>
        </div>
        {open && (
          <div style={{
            marginTop: 6,
            background: "rgba(5,12,28,0.97)",
            border: "1px solid rgba(0,212,255,0.4)",
            borderRadius: 10,
            overflow: "hidden",
            boxShadow: "0 8px 32px rgba(0,0,0,0.7)",
            minWidth: 200,
          }}>
            <button
              onClick={() => { setOpen(false); onEnter(); }}
              style={{
                width: "100%", padding: "10px 16px",
                background: "linear-gradient(90deg,#003a5c,#0066aa)",
                border: "none", borderBottom: "1px solid rgba(0,212,255,0.15)",
                color: "#fff", fontSize: 13, fontWeight: 700,
                cursor: "pointer", textAlign: "left", display: "flex", alignItems: "center", gap: 8,
              }}
            >🚪 Enter Building</button>
            <button
              onClick={() => { setOpen(false); onViewAgents(); }}
              style={{
                width: "100%", padding: "10px 16px",
                background: "transparent",
                border: "none",
                color: "#00d4ff", fontSize: 13, fontWeight: 600,
                cursor: "pointer", textAlign: "left", display: "flex", alignItems: "center", gap: 8,
              }}
            >👥 View AI Agents</button>
          </div>
        )}
      </div>
    </Html>
  );
}

function StadiumLabel({ position, isSelected, onSelect, onEnter }: {
  position: [number, number, number];
  isSelected: boolean;
  onSelect: () => void;
  onEnter: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Html position={[position[0], position[1] + 18, position[2]]} center distanceFactor={60} zIndexRange={[50, 60]}>
      <div style={{ fontFamily: "system-ui, sans-serif", userSelect: "none", textAlign: "center" }}>
        <div
          onClick={() => { onSelect(); setOpen(o => !o); }}
          style={{
            background: isSelected ? "rgba(255,221,68,0.95)" : "rgba(10,20,40,0.92)",
            border: `2px solid ${isSelected ? "#ffa500" : "#2a6fbd"}`,
            borderRadius: 10,
            padding: "6px 16px",
            color: isSelected ? "#000" : "#fff",
            fontSize: 13,
            fontWeight: 700,
            cursor: "pointer",
            whiteSpace: "nowrap",
            boxShadow: "0 4px 20px rgba(0,0,0,0.6)",
            letterSpacing: 0.5,
          }}
        >
          🏟️ Stadium Elyseum
          <span style={{ marginLeft: 8, fontSize: 10, opacity: 0.7 }}>{open ? "▲" : "▼"}</span>
        </div>
        {open && (
          <div style={{
            marginTop: 6,
            background: "rgba(8,14,26,0.97)",
            border: "1px solid rgba(42,111,189,0.5)",
            borderRadius: 10,
            overflow: "hidden",
            boxShadow: "0 8px 32px rgba(0,0,0,0.7)",
            minWidth: 200,
          }}>
            <button
              onClick={() => { setOpen(false); onEnter(); }}
              style={{
                width: "100%", padding: "10px 16px",
                background: "linear-gradient(90deg,#1a3a6b,#2a6fbd)",
                border: "none", borderBottom: "1px solid rgba(255,255,255,0.08)",
                color: "#fff", fontSize: 13, fontWeight: 700,
                cursor: "pointer", textAlign: "left", display: "flex", alignItems: "center", gap: 8,
              }}
            >🚪 Enter Stadium</button>
          </div>
        )}
      </div>
    </Html>
  );
}

function VeritasLabel({ position, isSelected, onSelect }: {
  position: [number, number, number];
  isSelected: boolean;
  onSelect: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Html position={[position[0], position[1] + 18, position[2]]} center distanceFactor={60} zIndexRange={[50, 60]}>
      <div style={{ fontFamily: "Georgia, serif", userSelect: "none", textAlign: "center" }}>
        <div
          onClick={() => { onSelect(); setOpen(o => !o); }}
          style={{
            background: isSelected ? "rgba(240,208,128,0.95)" : "linear-gradient(135deg,#1a0a00,#3d1f00)",
            border: `2px solid ${isSelected ? "#ffa500" : "#c8a84b"}`,
            borderRadius: 8,
            padding: "6px 16px",
            color: isSelected ? "#1a0a00" : "#f0d080",
            fontSize: 13,
            fontWeight: 700,
            cursor: "pointer",
            whiteSpace: "nowrap",
            boxShadow: "0 4px 20px rgba(0,0,0,0.6)",
            letterSpacing: 1,
          }}
        >
          🏫 School of Veritas
          <span style={{ marginLeft: 8, fontSize: 10, opacity: 0.7 }}>{open ? "▲" : "▼"}</span>
        </div>
        {open && (
          <div style={{
            marginTop: 6,
            background: "rgba(26,10,0,0.97)",
            border: "1px solid rgba(200,168,75,0.5)",
            borderRadius: 10,
            overflow: "hidden",
            boxShadow: "0 8px 32px rgba(0,0,0,0.7)",
            minWidth: 220,
          }}>
            <a
              href="/veritas-3d/veritas-3d.html"
              target="_blank"
              rel="noopener noreferrer"
              style={{
                display: "block",
                width: "100%",
                padding: "10px 16px",
                background: "linear-gradient(90deg,#3d1f00,#6b3a1a)",
                border: "none",
                color: "#f0d080",
                fontSize: 13,
                fontWeight: 700,
                cursor: "pointer",
                textAlign: "left",
                textDecoration: "none",
              }}
            >🚪 Enter Building</a>
          </div>
        )}
      </div>
    </Html>
  );
}

// ─── Plain labels and bridge HUDs (direction name + Enter) ────────────────────
function TownStreetSign({position,name,onEnter,rotation=0}:{position:[number,number,number];name:string;onEnter:()=>void;rotation?:number}) {
  return <group position={position} rotation={[0,rotation,0]} onClick={e=>{e.stopPropagation();onEnter();}}>
    <mesh position={[0,1.6,0]}><cylinderGeometry args={[.09,.12,3.2,12]}/><meshStandardMaterial color="#82939c" metalness={.6} roughness={.4}/></mesh>
    <mesh position={[0,3.05,0]}><boxGeometry args={[4.4,1.05,.18]}/><meshStandardMaterial color="#e2eee7"/></mesh>
    <mesh position={[0,3.05,0]}><boxGeometry args={[4.24,.89,.21]}/><meshStandardMaterial color="#075b42" roughness={.6}/></mesh>
    {[0,Math.PI].map(angle=><group key={angle} position={[0,3.05,0]} rotation={[0,angle,0]}><Text position={[0,0,.12]} fontSize={.43} color="white" anchorX="center" anchorY="middle" maxWidth={4}>{name}</Text></group>)}
  </group>;
}

// Bridge/road connecting plains — street-style asphalt with center line (matches Street object)
function Bridge({ start, end, width = 10 }: { start: [number, number, number]; end: [number, number, number]; width?: number }) {
  const dx = end[0] - start[0], dz = end[2] - start[2];
  const len = Math.sqrt(dx * dx + dz * dz);
  const midX = (start[0] + end[0]) / 2, midZ = (start[2] + end[2]) / 2;
  const rotY = Math.atan2(-dx, dz);
  const dashLength = 2.2;
  const gapLength = 4;
  const period = dashLength + gapLength;
  const stripeCount = Math.max(3, Math.floor(len / period));
  return (
    <group position={[midX, 0.35, midZ]} rotation={[-Math.PI / 2, 0, rotY]} renderOrder={1}>
      <mesh>
        <planeGeometry args={[width, len]} />
        <meshStandardMaterial color="#252c40" roughness={.32} metalness={.28} />
      </mesh>
      {Array.from({ length: stripeCount }, (_, i) => {
        const along = (i + 0.5) * period - len / 2;
        if (Math.abs(along) > len / 2 - dashLength / 2) return null;
        return (
          <mesh key={`stripe-${i}`} position={[0, along, 0.01]}>
            <boxGeometry args={[0.2, dashLength, 0.02]} />
            <meshBasicMaterial color={0xffee44} />
          </mesh>
        );
      })}
      <mesh position={[width / 2 + 0.15, 0.02, 0]}>
        <planeGeometry args={[0.2, len]} />
        <meshBasicMaterial color={0xffffff} />
      </mesh>
      <mesh position={[-width / 2 - 0.15, 0.02, 0]}>
        <planeGeometry args={[0.2, len]} />
        <meshBasicMaterial color={0xffffff} />
      </mesh>
    </group>
  );
}

// ─── Interaction controller ───────────────────────────────────────────────────
// ─── Collision Boxes for buildings ────────────────────────────────────────────
// TROOTHHERTZ LLC Building dimensions (from TroothhertzTower.tsx)
const TROOTHHERTZ_W = 14;  // Width
const TROOTHHERTZ_D = 11;  // Depth
const WALL_THICKNESS = 0.3;
const DESK_WIDTH = 1.2;
const DESK_DEPTH = 0.7;

function getTroothhertzCollisionBoxes(
  buildingPos: [number, number, number],
  floor: number
): CollisionBox[] {
  const bx = buildingPos[0];
  const bz = buildingPos[2];
  const halfW = TROOTHHERTZ_W / 2;
  const halfD = TROOTHHERTZ_D / 2;
  
  // Common walls for all floors (exterior walls)
  const walls: CollisionBox[] = [
    // Back wall (far -Z side)
    { minX: bx - halfW, maxX: bx + halfW, minZ: bz - halfD - WALL_THICKNESS, maxZ: bz - halfD },
    // Left wall (-X side)
    { minX: bx - halfW - WALL_THICKNESS, maxX: bx - halfW, minZ: bz - halfD, maxZ: bz + halfD },
    // Right wall (+X side)
    { minX: bx + halfW, maxX: bx + halfW + WALL_THICKNESS, minZ: bz - halfD, maxZ: bz + halfD },
    // Front wall (+Z side) - with opening for elevator/entrance
    // Left section of front wall
    { minX: bx - halfW, maxX: bx + 3.5, minZ: bz + halfD, maxZ: bz + halfD + WALL_THICKNESS },
    // Right section of front wall (past elevator)
    { minX: bx + 6.5, maxX: bx + halfW, minZ: bz + halfD, maxZ: bz + halfD + WALL_THICKNESS },
  ];
  
  // Floor-specific obstacles
  if (floor === 0) {
    // Lobby floor - add reception desk collision
    // Reception desk is at [0, 0, -2.5] relative to building, with dimensions [4.5, 1.1, 1.0]
    const receptionDeskX = bx;
    const receptionDeskZ = bz - 2.5;
    walls.push({
      minX: receptionDeskX - 2.25,  // Half of 4.5 width
      maxX: receptionDeskX + 2.25,
      minZ: receptionDeskZ - 0.5,   // Half of 1.0 depth
      maxZ: receptionDeskZ + 0.5,
    });
    
    // Add Evaana's position as a small collision zone
    // Evaana (StandingReceptionist) is at [0, 0, -3.2] relative to lobby
    const evaanaX = bx;
    const evaanaZ = bz - 3.2;
    walls.push({
      minX: evaanaX - 0.3,
      maxX: evaanaX + 0.3,
      minZ: evaanaZ - 0.3,
      maxZ: evaanaZ + 0.3,
    });
  } else if (floor === 1) {
    // Executive floor - add CEO desk collision
    // CEO TroothSeatedAgent is at position [bx, y, bz - 2.5]
    // Desk within TroothSeatedAgent is at relative position [0, 0.72, -0.55]
    // So absolute desk position is [bx, y, (bz - 2.5) + (-0.55)] = [bx, y, bz - 3.05]
    const deskX = bx;
    const deskZ = bz - 2.5 - 0.55; // CEO Z position + desk relative offset
    walls.push({
      minX: deskX - DESK_WIDTH / 2,
      maxX: deskX + DESK_WIDTH / 2,
      minZ: deskZ - DESK_DEPTH / 2,
      maxZ: deskZ + DESK_DEPTH / 2,
    });
    
    // Add the CEO's chair as a collision object too
    // Chair is at same XZ as CEO: [bx, y, bz - 2.5]
    const chairX = bx;
    const chairZ = bz - 2.5;
    walls.push({
      minX: chairX - 0.4,
      maxX: chairX + 0.4,
      minZ: chairZ - 0.4,
      maxZ: chairZ + 0.4,
    });
  }
  
  return walls;
}

function getNexusCollisionBoxes(
  buildingPos: [number, number, number],
  _floor: number
): CollisionBox[] {
  const bx = buildingPos[0];
  const bz = buildingPos[2];
  const halfW = 5.5;  // Nexus building half-width
  const halfD = 5.0;  // Nexus building half-depth
  
  return [
    // Back wall
    { minX: bx - halfW, maxX: bx + halfW, minZ: bz - halfD - WALL_THICKNESS, maxZ: bz - halfD },
    // Left wall
    { minX: bx - halfW - WALL_THICKNESS, maxX: bx - halfW, minZ: bz - halfD, maxZ: bz + halfD },
    // Right wall
    { minX: bx + halfW, maxX: bx + halfW + WALL_THICKNESS, minZ: bz - halfD, maxZ: bz + halfD },
    // Front wall sections
    { minX: bx - halfW, maxX: bx + 4.0, minZ: bz + halfD, maxZ: bz + halfD + WALL_THICKNESS },
    { minX: bx + 6.5, maxX: bx + halfW, minZ: bz + halfD, maxZ: bz + halfD + WALL_THICKNESS },
  ];
}

function getMeridianCollisionBoxes(
  buildingPos: [number, number, number],
  _floor: number
): CollisionBox[] {
  const bx = buildingPos[0];
  const bz = buildingPos[2];
  const halfW = 6.5;  // Meridian building half-width
  const halfD = 6.0;  // Meridian building half-depth
  
  return [
    // Back wall
    { minX: bx - halfW, maxX: bx + halfW, minZ: bz - halfD - WALL_THICKNESS, maxZ: bz - halfD },
    // Left wall
    { minX: bx - halfW - WALL_THICKNESS, maxX: bx - halfW, minZ: bz - halfD, maxZ: bz + halfD },
    // Right wall
    { minX: bx + halfW, maxX: bx + halfW + WALL_THICKNESS, minZ: bz - halfD, maxZ: bz + halfD },
    // Front wall sections
    { minX: bx - halfW, maxX: bx + 5.0, minZ: bz + halfD, maxZ: bz + halfD + WALL_THICKNESS },
    { minX: bx + 7.5, maxX: bx + halfW, minZ: bz + halfD, maxZ: bz + halfD + WALL_THICKNESS },
  ];
}

/** Showroom exits use the actual scaled/rotated building frame, not a town-center spawn. */
function showroomExterior(frame:InteriorFrame,stadium=false){
  const position=fromInteriorLocal(stadium?[0,30,90]:[0,9,24],frame);
  const lookAt=fromInteriorLocal(stadium?[0,8,0]:[0,2,0],frame);
  return {position:new THREE.Vector3(...position),lookAt:new THREE.Vector3(...lookAt)};
}

// ─── Scene ────────────────────────────────────────────────────────────────────
interface SceneProps {
  deferDistantImports?:boolean;
  progressiveImports?:boolean;
  oasisPreview?: boolean;
  activeTier?: WorldTier;
  sideViewRequest?: number;
  onFocusAirport:(placement:ImportedPlacement)=>void;
  onEnterOffice:(placement:ImportedPlacement)=>void;
  insideOfficeKey:string|null;
  selectedAirportKey:string|null;
  selectedAirportPart:AirportPartId|"whole";
  onSelectAirport:(key:string|null,part?:AirportPartId|"whole")=>void;
  onMoveAirport:(key:string,pos:[number,number,number],saveHistory?:boolean,part?:AirportPartId)=>void;
  layout: GreenLayout;
  trees: TreeData[];
  placedObjects: PlacedObject[];
  selectedTreeId: number | null;
  selectedObjectId: string | null;
  nexusPos: [number,number,number];
  meridianPos: [number,number,number];
  troothhertzPos: [number,number,number];
  stadiumPos: [number,number,number];
  stadiumScale: number;
  veritasPos: [number,number,number];
  nexusSelected: boolean;
  meridianSelected: boolean;
  troothhertzSelected: boolean;
  stadiumSelected: boolean;
  veritasSelected: boolean;
  nexusElevatorFloor: number;
  meridianElevatorFloor: number;
  troothhertzElevatorFloor: number;
  isEditorMode: boolean;
  onSelectTree: (id: number | null) => void;
  onMoveTree: (id: number, pos: [number,number,number], saveHistory?: boolean) => void;
  onSelectObject: (id: string | null) => void;
  onMoveObject: (id: string, pos: [number,number,number], saveHistory?: boolean) => void;
  onSelectNexus: () => void;
  onSelectMeridian: () => void;
  onSelectTroothhertz: () => void;
  onSelectStadium: () => void;
  onSelectVeritas: () => void;
  onViewNexusAgents: () => void;
  onEnterNexus: () => void;
  onViewMeridianAgents: () => void;
  onEnterMeridian: () => void;
  onViewTroothhertzAgents: () => void;
  onEnterTroothhertz: () => void;
  onEnterStadium: () => void;
  onMoveNexus: (pos: [number,number,number], saveHistory?: boolean) => void;
  onMoveMeridian: (pos: [number,number,number], saveHistory?: boolean) => void;
  onMoveTroothhertz: (pos: [number,number,number], saveHistory?: boolean) => void;
  onMoveStadium: (pos: [number,number,number], saveHistory?: boolean) => void;
  onMoveVeritas: (pos: [number,number,number], saveHistory?: boolean) => void;
  onAgentClick: (agent: AgentData) => void;
  wavingAgentId: string | null;
  cameraState: CameraState;
  buildingTarget: BuildingTarget | null;
  plainTarget: PlainTarget | null;
  onEnterPlain: (name: string, position: [number, number, number]) => void;
  onCameraArrived: () => void;
  onCameraExited: () => void;
  nexusElevatorPadOpen: boolean;
  meridianElevatorPadOpen: boolean;
  troothhertzElevatorPadOpen: boolean;
  troothhertzElevatorUnlocked: boolean;
  onToggleNexusElevatorPad: () => void;
  onToggleMeridianElevatorPad: () => void;
  onToggleTroothhertzElevatorPad: () => void;
  onNexusFloorChange: (floor: number) => void;
  onMeridianFloorChange: (floor: number) => void;
  onTroothhertzFloorChange: (floor: number) => void;
  insideBuilding: "nexus" | "meridian" | "troothhertz" | "stadium" | "office" | null;
  targetFloorY: number | undefined;
  freeLook: boolean;
  onFreeLookChange: (v: boolean) => void;
  onHoverAgent: (info: HoveredAgentInfo | null) => void;
  onTroothhertzAgentChat: (agent: { id: string; name: string; role: string; floor: number; department: string; greeting: string }) => void;
  onTroothhertzElevatorAccessDenied: () => void;
  onTroothhertzElevatorCallWhileLocked: () => void;
  troothhertzElevatorState: import("@/components/green-terrain/FunctionalElevator").ElevatorState | null;
  onTroothhertzElevatorStateChange: (state: import("@/components/green-terrain/FunctionalElevator").ElevatorState) => void;
  playerNearTroothhertzElevator: boolean;
  onPlayerNearTroothhertzElevatorChange: (near: boolean) => void;
  collisionBoxes: import("@/components/green-terrain/FirstPersonControls").CollisionBox[];
  snapToPosition: [number, number, number] | null;
  onSnapComplete: () => void;
  worldFirstPerson: boolean;
  thirdPerson: boolean;
  touchInput: React.RefObject<WalkInput>;
  presenceView: ReturnType<typeof useTownPresence>;
  eventIdentity?:PresenceIdentity;
  worldFreeLook: boolean;
  onWorldFreeLookChange: (v: boolean) => void;
}

function BuildingPresentation({state,alreadyScaled=false,onSelect,children,footprintKey}:{state:BuildingState;alreadyScaled?:boolean;onSelect?:()=>void;children:React.ReactNode;footprintKey?:string}){
 if(!state.visible)return null;
 return <group onClick={onSelect?e=>{e.stopPropagation();onSelect()}:undefined} userData={{townSolid:true,staticBuildingKey:footprintKey,footprintScale:state.scale}} position={state.position} rotation={[0,state.rotationY,0]} scale={alreadyScaled?1:state.scale}><group position={[-state.position[0],-state.position[1],-state.position[2]]}>{children}</group></group>;
}

function townDiagnostic(layer:string){return process.env.NEXT_PUBLIC_VERCEL_ENV==="preview"&&typeof window!=="undefined"&&new URLSearchParams(window.location.search).get("isolate")?.split(",").includes(layer);}
function Scene(props: SceneProps) {
  const orbitRef = useRef<any>(null);
  const previousCameraState=useRef(props.cameraState);
  useEffect(() => {
    const justExited=previousCameraState.current==="flying-out"&&props.cameraState==="world";
    previousCameraState.current=props.cameraState;
    if (justExited || !props.oasisPreview || !orbitRef.current || !worldOrbitEnabled(props.cameraState,props.worldFirstPerson)) return;
    const upper = props.activeTier === "oasis";
    orbitRef.current.target.set(0,upper ? OASIS_HEIGHT + 2 : 2,0);
    camera.position.set(0,upper ? OASIS_HEIGHT + 32 : 24,upper ? 75 : 72);
    orbitRef.current.update();
  },[props.activeTier,props.oasisPreview,props.cameraState,props.worldFirstPerson]);
  useFrame(() => {
    if (!props.oasisPreview || !worldOrbitEnabled(props.cameraState,props.worldFirstPerson) || !orbitRef.current) return;
    const floor = props.activeTier === "oasis" ? OASIS_HEIGHT + 2 : 2;
    const ceiling = props.activeTier === "oasis" ? OASIS_HEIGHT + 180 : OASIS_HEIGHT - 4;
    camera.position.y = THREE.MathUtils.clamp(camera.position.y,floor,ceiling);
    orbitRef.current.target.y = THREE.MathUtils.clamp(orbitRef.current.target.y,floor,ceiling);
    if (props.activeTier === "oasis") camera.position.y = Math.max(camera.position.y,OASIS_HEIGHT + 2);
  });
  useEffect(() => {
    if (!props.oasisPreview || !props.sideViewRequest || !orbitRef.current || !worldOrbitEnabled(props.cameraState,props.worldFirstPerson)) return;
    // Deliberately frame both levels from the side without crossing either platform.
    camera.position.set(0, OASIS_HEIGHT - 12, 290);
    orbitRef.current.target.set(0, OASIS_HEIGHT / 2, 0);
    orbitRef.current.update();
  }, [props.sideViewRequest]);
  const { camera,scene } = useThree();
  // Keep the two walking positions independent of both the rendered camera and each other.
  const worldEye=useMemo(()=>camera.clone(),[camera]);
  const interiorEye=useMemo(()=>camera.clone(),[camera]);
  const walkingVolumes=useRef<TownBox[]>([]);
  const showPortrait=useRef(false);
  const returnToStreet=useRef<{position:Point3;lookAt:Point3}|null>(null);
  const lastExteriorWalk=useRef(false);
  const walkingOutside=props.cameraState==="world"&&props.worldFirstPerson&&!props.isEditorMode;
  const walkingInside=props.cameraState==="inside"&&!props.isEditorMode;
  const walking=walkingOutside||walkingInside;
  const eyeCamera=walkingOutside?worldEye:interiorEye;
  const thirdPerson=props.thirdPerson&&!presenceLocked(props.eventIdentity);
  const insideOffice=props.layout.imports.find(p=>p.elementKey===props.insideOfficeKey);
  const [studioWorkbenchOpen,setStudioWorkbenchOpen]=useState(false);
  const studioAccessUntil=useRef(0);
  const updateStudioAccess=useCallback((until:number)=>{studioAccessUntil.current=until},[]);
  const eyeHeight=walkingOutside?2:props.insideBuilding==="office"&&insideOffice?1.7*insideOffice.scale:props.eventIdentity?eyeHeightFor(props.eventIdentity.pose):1.7;
  useEffect(()=>{
    if(props.cameraState==="world"){
      lastExteriorWalk.current=walkingOutside;
      return;
    }
    if(props.cameraState!=="flying-out"||!props.worldFirstPerson||!thirdPerson||props.isEditorMode)return;
    // A visitor who entered on foot normally returns to the same spot.
    // A showroom exit or entry from orbit gets a safe exterior walking arrival.
    if(lastExteriorWalk.current&&!props.buildingTarget?.exitTarget)return;
    const id=props.insideBuilding==='stadium'?'stadium-elyseum':props.insideBuilding==='nexus'?'nexus-tower':props.insideBuilding==='meridian'?'meridian-tower':'troothhertz-tower';
    const frame=props.insideBuilding==='office'?insideOffice:props.layout.buildings[id];
    const destination=props.buildingTarget?.exitTarget??(frame?showroomExterior(frame,props.insideBuilding==='stadium'):undefined);
    if(destination)returnToStreet.current={position:destination.position.toArray() as Point3,lookAt:destination.lookAt.toArray() as Point3};
  },[props.cameraState,props.worldFirstPerson,thirdPerson,props.isEditorMode,props.buildingTarget,props.insideBuilding,props.layout,insideOffice,walkingOutside]);
  const interiorMotion=useMemo(()=>{
    if(props.insideBuilding==='office'&&insideOffice)return officeWalker(insideOffice,()=>scene.getObjectByName('Imported '+insideOffice.elementKey),()=>studioAccessUntil.current>Date.now());
    const id=props.insideBuilding==='stadium'?'stadium-elyseum':props.insideBuilding==='nexus'?'nexus-tower':props.insideBuilding==='meridian'?'meridian-tower':'troothhertz-tower';
    const frame=props.layout.buildings[id] as InteriorFrame;
    if(props.insideBuilding==='stadium'&&presenceLocked(props.eventIdentity)){const pose=props.eventIdentity!.pose;return{move:()=>[pose.position[0],pose.position[1]+eyeHeightFor(pose),pose.position[2]] as [number,number,number],floor:()=>pose.position[1]};}
    if(props.insideBuilding==='stadium'){const stageAccess=props.eventIdentity?props.eventIdentity.role==='host'&&props.eventIdentity.floorRole!=='audience':!!props.presenceView.profile?.admin;const hostFrame={...frame,eyeHeight:1.7,stageAccess};return{move:(from:[number,number,number],wanted:[number,number,number])=>constrainStadiumMotion(from,wanted,hostFrame),floor:(x:number,z:number)=>stadiumFloorAt(x,z,hostFrame)};}
    const dimensions=props.insideBuilding==='nexus'?[5.5,5]:props.insideBuilding==='meridian'?[6.5,6]:[7,5.5];
    return{move:(_from:[number,number,number],wanted:[number,number,number])=>constrainRoomMotion(wanted,frame,dimensions[0],dimensions[1]),floor:undefined};
  },[props.insideBuilding,props.layout,props.eventIdentity,props.presenceView.profile?.admin,insideOffice,scene]);
  
  // Snap camera to position when a new object is placed
  useEffect(() => {
    if (props.snapToPosition && orbitRef.current) {
      const [x, y, z] = props.snapToPosition;
      
      // Set the orbit controls target to the object position
      orbitRef.current.target.set(x, y + 2, z);
      
      // Position camera at a good viewing angle above and behind the object
      camera.position.set(x + 15, y + 20, z + 25);
      
      // Update the controls
      orbitRef.current.update();
      
      // Notify that snap is complete
      props.onSnapComplete();
    }
  }, [props.snapToPosition, camera, props.onSnapComplete]);
  
  return (
    <>
      <CameraController
        state={props.cameraState}
        buildingTarget={props.buildingTarget}
        plainTarget={props.plainTarget}
        onArrived={props.onCameraArrived}
        onExited={props.onCameraExited}
        orbitRef={orbitRef}
      />
      {!townDiagnostic("environment")&&<TownEnvironment interior={props.insideBuilding === "stadium"} fogDensity={props.layout.ambient.fogDensity??35}/>}
      <Clouds/>
      <DistantHills/>
      <Terrain stadiumPos={props.stadiumPos} />
      {props.oasisPreview && <><OasisPlatform /><MetropolisRim /></>}
      <TownIntersection/>{!townDiagnostic("ambient")&&<AmbientTown layout={props.layout}/>}
      {props.insideBuilding !== "stadium" && <Suspense fallback={null}><NeonBulletExpress width={props.layout.ambient.railWidth} depth={props.layout.ambient.railLength} x={props.layout.ambient.railX} z={props.layout.ambient.railZ} speed={props.layout.ambient.railSpeed}/></Suspense>}
      <ImportedTownModels deferDistant={props.deferDistantImports} progressive={props.progressiveImports} insideOfficeKey={walkingInside&&props.insideBuilding==='office'?props.insideOfficeKey:null} onStudioPanelChange={setStudioWorkbenchOpen} onStudioAccessChange={updateStudioAccess} visitorCamera={walking?eyeCamera:undefined} roads={props.layout.objects} onEnterBuilding={props.cameraState==="world"?props.onEnterOffice:undefined} selectedAirportKey={props.selectedAirportKey} selectedAirportPart={props.selectedAirportPart} onSelectAirport={props.onSelectAirport} editorMode={props.isEditorMode} placements={props.layout.imports.filter(p=>(props.oasisPreview||p.position[1]<OASIS_HEIGHT)&&!townDiagnostic("imports")&&!(townDiagnostic("bus")&&p.glbUrl.split(/[?#]/)[0]==="/models/green-terrain/troo-transit-bus.glb"))} onFocusAirport={props.onFocusAirport} canFocusAirport={props.cameraState==="world"}/>
      {Object.entries(props.layout.buildings).filter(([,frame])=>frame.visible).map(([id,frame])=><group key={'interior-'+id} position={frame.position} rotation={[0,frame.rotationY,0]} scale={frame.scale}><BuildingInteriorLayer value={frame.interior} allowPosition/>{props.isEditorMode&&(({'nexus-tower':props.nexusSelected,'meridian-tower':props.meridianSelected,'troothhertz-tower':props.troothhertzSelected,'stadium-elyseum':props.stadiumSelected,'veritas-school':props.veritasSelected} as Record<string,boolean>)[id])&&<mesh name={'Building selection ring '+id} position={[0,.12,0]} rotation={[-Math.PI/2,0,0]} raycast={()=>{}}><ringGeometry args={[id==='stadium-elyseum'?74:id==='veritas-school'?38:14,id==='stadium-elyseum'?74.5:id==='veritas-school'?38.5:14.3,96]}/><meshBasicMaterial color="#ffdd44" transparent opacity={.85} side={THREE.DoubleSide} depthWrite={false}/></mesh>}</group>)}
      {/* Bridges connecting TROO CENTER to N/S/E/W plains */}
      <Bridge start={[0, 0, 0]} end={[0, 0, -200]} />
      <Bridge start={[0, 0, 0]} end={[0, 0, 200]} />
      <Bridge start={[0, 0, 0]} end={[200, 0, 0]} />
      <Bridge start={[0, 0, 0]} end={[-200, 0, 0]} />
      {/* Single-sided lighting along the central north/south avenue, outside the carriageway. */}
      {[-48,-32,-16,16,32,48].map(z=><group key={'avenue-lamp-'+z} position={[6.3,.35,z]}><WorldObjectRenderer type="lightpost" position={[0,0,0]} rotation={[0,Math.PI,0]}/></group>)}
      {/* Roadside signs replace floating district HUDs. */}
      {props.cameraState==="world" && !props.isEditorMode && <>
        <TownStreetSign position={[7,0,20]} name="TROO CENTER" onEnter={()=>props.onEnterPlain("TROO CENTER",[0,0,0])}/>
        <TownStreetSign position={[7,0,-65]} name="TROO NORTH" onEnter={()=>props.onEnterPlain("TROO NORTH",[0,0,-95])}/>
        <TownStreetSign position={[-7,0,65]} name="TROO SOUTH" onEnter={()=>props.onEnterPlain("TROO SOUTH",[0,0,95])}/>
        <TownStreetSign position={[65,0,7]} rotation={Math.PI/2} name="TROO EAST" onEnter={()=>props.onEnterPlain("TROO EAST",[95,0,0])}/>
        <TownStreetSign position={[-65,0,-7]} rotation={Math.PI/2} name="TROO WEST" onEnter={()=>props.onEnterPlain("TROO WEST",[-95,0,0])}/>
      </>}
      {/* Procedural grass spikes and rocks retired: they crossed the stadium and its approach. */}

      {props.trees.map(t => <Tree key={t.id} data={t} isSelected={t.id === props.selectedTreeId}/>)}

      {props.placedObjects.map(obj => (
        <group userData={{townSolid:obj.type==='bench'||obj.type==='lightpost'}} key={obj.id} position={obj.position} scale={obj.scale??1}><WorldObjectRenderer
          key={obj.id}
          type={obj.type}
          position={[0,0,0]}
          rotation={obj.rotation}
          isSelected={obj.id === props.selectedObjectId}
          onSelect={() => props.onSelectObject(obj.id)}
        /></group>
      ))}

      <BuildingPresentation footprintKey="nexus-tower" onSelect={props.cameraState==="world"?props.onSelectNexus:undefined} state={props.layout.buildings["nexus-tower"]} >
      <Suspense fallback={null}>
        <CorporateBuilding
          position={props.nexusPos}
          onSelect={props.onSelectNexus}
          isSelected={!props.isEditorMode&&props.nexusSelected}
          currentElevatorFloor={props.nexusElevatorFloor}
        />
      </Suspense>
      {props.cameraState === "world" && props.nexusSelected && (<NexusLabel
        position={props.nexusPos}
        isSelected={props.nexusSelected}
        onSelect={props.onSelectNexus}
        onViewAgents={props.onViewNexusAgents}
        onEnter={props.onEnterNexus}
      />)}
      </BuildingPresentation>

      <BuildingPresentation footprintKey="meridian-tower" onSelect={props.cameraState==="world"?props.onSelectMeridian:undefined} state={props.layout.buildings["meridian-tower"]} >
      <Suspense fallback={null}>
        <MeridianTower
          position={props.meridianPos}
          isSelected={!props.isEditorMode&&props.meridianSelected}
          isEditorMode={props.isEditorMode}
          onSelect={props.onSelectMeridian}
          onShowInfo={props.onSelectMeridian}
          elevatorFloor={props.meridianElevatorFloor}
        />
      </Suspense>
      {props.cameraState === "world" && props.meridianSelected && (<MeridianLabel
        position={props.meridianPos}
        isSelected={props.meridianSelected}
        onSelect={props.onSelectMeridian}
        onViewAgents={props.onViewMeridianAgents}
        onEnter={props.onEnterMeridian}
      />)}
      </BuildingPresentation>

      <BuildingPresentation footprintKey="troothhertz-tower" onSelect={props.cameraState==="world"?props.onSelectTroothhertz:undefined} state={props.layout.buildings["troothhertz-tower"]} >
      <Suspense fallback={null}>
        <TroothhertzTower
          position={props.troothhertzPos}
          isSelected={!props.isEditorMode&&props.troothhertzSelected}
          onSelect={props.onSelectTroothhertz}
          showBuildingHud={props.cameraState==="world"&&props.troothhertzSelected}
          onEnterBuilding={props.onEnterTroothhertz}
          onViewAgents={props.onViewTroothhertzAgents}
          onAgentChat={props.onTroothhertzAgentChat}
          currentFloor={props.troothhertzElevatorFloor}
          onFloorChange={props.onTroothhertzFloorChange}
          elevatorUnlocked={props.troothhertzElevatorUnlocked}
          showElevatorPad={props.troothhertzElevatorPadOpen}
          onToggleElevatorPad={props.onToggleTroothhertzElevatorPad}
          wavingAgentId={props.wavingAgentId}
          insideBuilding={props.insideBuilding === "troothhertz"}
          onElevatorAccessDenied={props.onTroothhertzElevatorAccessDenied}
          onElevatorCallWhileLocked={props.onTroothhertzElevatorCallWhileLocked}
          onElevatorStateChange={props.onTroothhertzElevatorStateChange}
          playerNearElevator={props.playerNearTroothhertzElevator}
        />
      </Suspense>
      </BuildingPresentation>

      <BuildingPresentation footprintKey="stadium-elyseum" onSelect={props.cameraState==="world"?props.onSelectStadium:undefined} state={props.layout.buildings["stadium-elyseum"]} alreadyScaled >
      <Suspense fallback={null}>
        <StadiumElyseum
          position={props.stadiumPos}
          scale={props.stadiumScale}
          isSelected={!props.isEditorMode&&props.stadiumSelected}
          onSelect={props.onSelectStadium}
          animate={props.insideBuilding === "stadium"}
          interiorLighting={props.cameraState === "inside" && props.insideBuilding === "stadium"}
          showHud={props.stadiumSelected||props.insideBuilding === "stadium"}
          tickerText={props.layout.stadium?.tickerText}
          eventSettings={props.layout.stadium}
          onEnter={props.isEditorMode?undefined:props.onEnterStadium}
        />
      </Suspense>
      {props.cameraState === "world" && props.stadiumSelected && (<StadiumLabel
        position={props.stadiumPos}
        isSelected={props.stadiumSelected}
        onSelect={props.onSelectStadium}
        onEnter={props.onEnterStadium}
      />)}
      </BuildingPresentation>
      <BuildingPresentation footprintKey="veritas-school" onSelect={props.cameraState==="world"?props.onSelectVeritas:undefined} state={props.layout.buildings["veritas-school"]} >
      <Suspense fallback={null}>
      <VeritasSchool
        position={props.veritasPos}
        isSelected={!props.isEditorMode&&props.veritasSelected}
        onSelect={props.onSelectVeritas}
      />
      </Suspense>
      {props.cameraState === "world" && props.veritasSelected && (<VeritasLabel
        position={props.veritasPos}
        isSelected={props.veritasSelected}
        onSelect={props.onSelectVeritas}
      />)}
      </BuildingPresentation>

      {props.isEditorMode && props.cameraState==="world" && (
        <Suspense fallback={null}>
        <InteractionController
          imports={props.layout.imports}
          terrainHeight={terrainHeight}
          onSelectAirport={props.onSelectAirport}
          onMoveAirport={props.onMoveAirport}
          trees={props.trees}
          placedObjects={props.placedObjects}
          nexusPos={props.nexusPos}
          meridianPos={props.meridianPos}
          troothhertzPos={props.troothhertzPos}
          stadiumPos={props.stadiumPos}
          veritasPos={props.veritasPos}
          isEditorMode={props.isEditorMode}
          onSelectTree={props.onSelectTree}
          onMoveTree={props.onMoveTree}
          onSelectObject={props.onSelectObject}
          onMoveObject={props.onMoveObject}
          onMoveNexus={props.onMoveNexus}
          onMoveMeridian={props.onMoveMeridian}
          onMoveTroothhertz={props.onMoveTroothhertz}
          onMoveStadium={props.onMoveStadium}
          onMoveVeritas={props.onMoveVeritas}
          orbitRef={orbitRef}
        />
        </Suspense>
      )}

      {/* SeatedAgents on each floor of Nexus (10 floors: Lobby + 9 financial disciplines) */}
      {[0,1,2,3,4,5,6,7,8,9].map(floor => {
        const agents = getAgentsByFloor(floor);
        const floorY = props.nexusPos[1] + 0.5 + floor * 3.2;
        const bx = props.nexusPos[0];
        const bz = props.nexusPos[2];
        return agents.map((agent, idx) => {
          const spacing = 2.2;
          const totalW = (agents.length - 1) * spacing;
          const ax = bx - totalW / 2 + idx * spacing;
          return (
            <SeatedAgent
              key={agent.id}
              agent={agent}
              position={[ax, floorY, bz - 1.5]}
              rotation={0}
              onChat={props.onAgentClick}
              showHud={props.cameraState==="inside"&&props.insideBuilding==="nexus"}
              isWaving={props.wavingAgentId === agent.id}
            />
          );
        });
      })}

      {/* SeatedAgents on each floor of Meridian (10 floors) */}
      {[0,1,2,3,4,5,6,7,8,9].map(floor => {
        const agents = getAgentsByFloor(floor);
        const floorY = props.meridianPos[1] + 0.5 + floor * 4.0;
        const bx = props.meridianPos[0];
        const bz = props.meridianPos[2];
        return agents.map((agent, idx) => {
          const spacing = 2.4;
          const totalW = (agents.length - 1) * spacing;
          const ax = bx - totalW / 2 + idx * spacing;
          return (
            <SeatedAgent
              key={`meridian-${agent.id}`}
              agent={agent}
              position={[ax, floorY, bz - 1.5]}
              rotation={0}
              onChat={props.onAgentClick}
              showHud={props.cameraState==="inside"&&props.insideBuilding==="meridian"}
              isWaving={props.wavingAgentId === `meridian-${agent.id}`}
            />
          );
        });
      })}

      <FunctionalElevator
        showHud={props.cameraState==="inside"&&props.insideBuilding==="nexus"}
        position={[props.nexusPos[0] + 5.5, props.nexusPos[1], props.nexusPos[2] - 3]}
        floors={[
          { label: "Lobby",            y: props.nexusPos[1] + 0.0 },
          { label: "Floor 1 — Currency", y: props.nexusPos[1] + 3.2 },
          { label: "Floor 2 — Finance",  y: props.nexusPos[1] + 6.4 },
          { label: "Floor 3 — Transfer", y: props.nexusPos[1] + 9.6 },
          { label: "Floor 4 — Broker",    y: props.nexusPos[1] + 12.8 },
          { label: "Floor 5 — Compliance", y: props.nexusPos[1] + 16.0 },
          { label: "Floor 6 — Trustee",   y: props.nexusPos[1] + 19.2 },
          { label: "Floor 7 — Custodian", y: props.nexusPos[1] + 22.4 },
          { label: "Floor 8 — Clearing",  y: props.nexusPos[1] + 25.6 },
          { label: "Floor 9 — Architect", y: props.nexusPos[1] + 28.8 },
        ]}
        currentFloor={props.nexusElevatorFloor}
        onFloorChange={props.onNexusFloorChange}
        showPad={props.nexusElevatorPadOpen}
        onTogglePad={props.onToggleNexusElevatorPad}
      />

      <FunctionalElevator
        showHud={props.cameraState==="inside"&&props.insideBuilding==="meridian"}
        position={[props.meridianPos[0] + 6.5, props.meridianPos[1], props.meridianPos[2] - 4]}
        floors={[
          { label: "Lobby",            y: props.meridianPos[1] + 0.0 },
          { label: "Floor 1 — Currency", y: props.meridianPos[1] + 4.0 },
          { label: "Floor 2 — Finance",  y: props.meridianPos[1] + 8.0 },
          { label: "Floor 3 — Transfer", y: props.meridianPos[1] + 12.0 },
          { label: "Floor 4 — Broker",   y: props.meridianPos[1] + 16.0 },
          { label: "Floor 5 — Compliance", y: props.meridianPos[1] + 20.0 },
          { label: "Floor 6 — Trustee",   y: props.meridianPos[1] + 24.0 },
          { label: "Floor 7 — Custodian", y: props.meridianPos[1] + 28.0 },
          { label: "Floor 8 — Clearing",  y: props.meridianPos[1] + 32.0 },
          { label: "Floor 9 — Architect", y: props.meridianPos[1] + 36.0 },
        ]}
        currentFloor={props.meridianElevatorFloor}
        onFloorChange={props.onMeridianFloorChange}
        showPad={props.meridianElevatorPadOpen}
        onTogglePad={props.onToggleMeridianElevatorPad}
      />

      <FirstPersonControls
        inputPaused={studioWorkbenchOpen&&walkingInside&&props.insideBuilding==="office"&&!!insideOffice&&(isStudioV9(insideOffice)||isNFTStudio(insideOffice))}
        touchInput={props.touchInput}
        active={props.cameraState === "inside"}
        movementCamera={props.isEditorMode?undefined:interiorEye}
        bounds={props.insideBuilding === "office"&&insideOffice?{minX:insideOffice.position[0]-20*insideOffice.scale,maxX:insideOffice.position[0]+20*insideOffice.scale,minZ:insideOffice.position[2]-20*insideOffice.scale,maxZ:insideOffice.position[2]+20*insideOffice.scale,floorY:insideOffice.position[1]+.45*insideOffice.scale}:props.insideBuilding === "nexus" ? {
          minX: props.nexusPos[0] - 5.5, maxX: props.nexusPos[0] + 5.5,
          minZ: props.nexusPos[2] - 4.5, maxZ: props.nexusPos[2] + 5.5,
          floorY: props.nexusPos[1] + props.nexusElevatorFloor * 3.2,  // 10 floors, 3.2m each
        } : props.insideBuilding === "meridian" ? {
          minX: props.meridianPos[0] - 6.5, maxX: props.meridianPos[0] + 6.5,
          minZ: props.meridianPos[2] - 5.5, maxZ: props.meridianPos[2] + 6.5,
          floorY: props.meridianPos[1] + props.meridianElevatorFloor * 4.0,
        } : props.insideBuilding === "stadium" ? {
          minX: props.stadiumPos[0] - 72*props.stadiumScale, maxX: props.stadiumPos[0] + 72*props.stadiumScale,
          minZ: props.stadiumPos[2] - 72*props.stadiumScale, maxZ: props.stadiumPos[2] + 72*props.stadiumScale,
          floorY: props.stadiumPos[1],
        } : {
          minX: props.troothhertzPos[0] - 7, maxX: props.troothhertzPos[0] + 7,
          minZ: props.troothhertzPos[2] - 5.5, maxZ: props.troothhertzPos[2] + 5.5,
          floorY: props.troothhertzPos[1] + props.troothhertzElevatorFloor * 4.2,
        }}
        freeLook={props.freeLook}
        onFreeLookChange={props.onFreeLookChange}
        targetFloorY={props.targetFloorY}
        elevatorPos={props.insideBuilding === "office"?new THREE.Vector3(9999,0,9999):props.insideBuilding === "nexus"
          ? new THREE.Vector3(props.nexusPos[0] + 5.5, 0, props.nexusPos[2] - 3)
          : props.insideBuilding === "meridian"
          ? new THREE.Vector3(props.meridianPos[0] + 6.5, 0, props.meridianPos[2] - 4)
          : props.insideBuilding === "stadium"
          ? new THREE.Vector3(9999, 0, 9999)
          : new THREE.Vector3(props.troothhertzPos[0] + 5.2, 0, props.troothhertzPos[2] - 3.7)
        }
        onElevatorNear={(near) => {
          if (props.insideBuilding === "stadium"||props.insideBuilding === "office") return;
          if (props.insideBuilding === "troothhertz") {
            props.onPlayerNearTroothhertzElevatorChange(near);
            if (near) props.onToggleTroothhertzElevatorPad();
          } else if (props.insideBuilding === "nexus") {
            props.onToggleNexusElevatorPad();
          } else {
            props.onToggleMeridianElevatorPad();
          }
        }}
        onHoverAgent={props.onHoverAgent}
        elevatorState={props.insideBuilding === "troothhertz" ? props.troothhertzElevatorState : null}
        elevatorWorldPos={props.insideBuilding === "troothhertz" 
          ? [props.troothhertzPos[0] + 5.2, props.troothhertzPos[1], props.troothhertzPos[2] - 3.7]
          : undefined
        }
        collisionBoxes={props.insideBuilding === "stadium"||props.insideBuilding === "office" ? [] : props.collisionBoxes}
        relocation={props.eventIdentity?{key:presencePlacementKey(props.eventIdentity),position:[props.eventIdentity.pose.position[0],props.eventIdentity.pose.position[1]+eyeHeightFor(props.eventIdentity.pose),props.eventIdentity.pose.position[2]],lookAt:[props.eventIdentity.pose.position[0]+Math.sin(props.eventIdentity.pose.yaw)*8,props.eventIdentity.pose.position[1]+eyeHeightFor(props.eventIdentity.pose)-.15,props.eventIdentity.pose.position[2]+Math.cos(props.eventIdentity.pose.yaw)*8]}:undefined}
        constrainMotion={interiorMotion.move}
        floorAt={interiorMotion.floor}
        eyeHeight={props.insideBuilding==="office"&&insideOffice?1.7*insideOffice.scale:props.eventIdentity?eyeHeightFor(props.eventIdentity.pose):1.7}
        movementScale={props.insideBuilding==="office"&&insideOffice?insideOffice.scale:props.insideBuilding === "stadium" ? props.stadiumScale : 1}
      />

      {/* World first-person controls (when in world view and first-person mode enabled) */}
      <WorldFirstPersonControls
        touchInput={props.touchInput}
        active={walkingOutside}
        movementCamera={worldEye}
        resumeAt={returnToStreet}
        freeLook={props.worldFreeLook}
        onFreeLookChange={props.onWorldFreeLookChange}
        terrainBounds={{ minX: -199, maxX: 199, minZ: -199, maxZ: 199 }}
      />

      <OrbitControls
        ref={orbitRef}
        enabled={worldOrbitEnabled(props.cameraState,props.worldFirstPerson)}
        enablePan={worldOrbitEnabled(props.cameraState,props.worldFirstPerson)}
        enableZoom={worldOrbitEnabled(props.cameraState,props.worldFirstPerson)}
        enableRotate={worldOrbitEnabled(props.cameraState,props.worldFirstPerson)}
        minDistance={5} maxDistance={520}
        maxPolarAngle={Math.PI/2-0.05}
        target={[0,0,0]}
        enableDamping={false}
      />
      <TownCameraCollision active={props.cameraState === "world"} walking={walkingOutside} revision={props.layout} orbitRef={orbitRef} movementCamera={worldEye} walkingVolumes={walkingVolumes}/>
      <TownWalkingView active={walking} thirdPerson={thirdPerson} eyeCamera={eyeCamera} eyeHeight={eyeHeight} inside={walkingInside} volumes={walkingVolumes} interiorKey={props.insideBuilding==='stadium'?'stadium-elyseum':props.insideBuilding==='nexus'?'nexus-tower':props.insideBuilding==='meridian'?'meridian-tower':'troothhertz-tower'} officeKey={props.insideBuilding==='office'?props.insideOfficeKey:undefined} showPortrait={showPortrait}/>
      {!townDiagnostic("presence")&&<TownPresenceLayer active={!props.isEditorMode} trackCamera={walking} eyeCamera={walking?eyeCamera:undefined} cameraEyeHeight={eyeHeight} thirdPerson={thirdPerson&&walking} showPortrait={showPortrait} transitioning={props.cameraState==="flying-in"||props.cameraState==="flying-out"} selfPortraitUrl={props.presenceView.profile?.portraitUrl} avatar={props.eventIdentity?.avatar??props.presenceView.profile?.avatar} pose={props.presenceView.pose} peers={props.presenceView.peers} fixed={presenceLocked(props.eventIdentity)?props.eventIdentity:undefined} onSelectPeer={props.eventIdentity?.role==='host'?props.presenceView.selectPeer:undefined} zone={props.eventIdentity?.pose.zone??(props.cameraState==='inside'?(props.insideBuilding==='office'?'office:'+(props.insideOfficeKey??'office').replace(/[^a-zA-Z0-9_-]/g,'_'):props.insideBuilding??'world'):'world')}/>}
    </>
  );
}

// ─── Root ─────────────────────────────────────────────────────────────────────
// ─── Undo History Types ───────────────────────────────────────────────────────
interface HistoryState {
  presentation: GreenLayout["buildings"];
  imports: GreenLayout["imports"];
  ambient: GreenLayout["ambient"];
  stadiumScale: number;
  stadium?: GreenLayout["stadium"];
  trees: TreeData[];
  placedObjects: PlacedObject[];
  nexusPos: [number, number, number];
  meridianPos: [number, number, number];
  troothhertzPos: [number, number, number];
  stadiumPos: [number, number, number];
  veritasPos: [number, number, number];
}

const MAX_UNDO_HISTORY = 50;


function PortalFirstFrame({onReady}:{onReady:()=>void}) {
  const frames=useRef(0);
  useFrame(()=>{
    if(frames.current>=2)return;
    frames.current++;
    if(frames.current===2)onReady();
  });
  return null;
}

function TownLoadingBar({layoutPending=false,portal=false}:{layoutPending?:boolean;portal?:boolean}) {
  const {active,progress,loaded,total}=useProgress();
  if(!layoutPending&&(!active||(total>0&&loaded>=total)))return null;
  const known=!layoutPending&&total>0;
  if(portal)return <TrooPortal overlay message="Loading tracked world assets…" detail={known?loaded+" / "+total+" tracked assets":"Preparing 3D environment…"} progress={known?Math.min(100,Math.max(0,Math.round(progress))):undefined}/>;
  const percent=Math.min(100,Math.max(0,Math.round(progress)));
  return <div role="status" aria-live="polite" style={{position:'absolute',top:12,left:'50%',transform:'translateX(-50%)',width:'min(420px,70vw)',zIndex:500,padding:'12px 16px',border:'1px solid #36eaff',borderRadius:12,background:'#07162aee',color:'#d9faff',boxShadow:'0 0 18px #36eaff44',pointerEvents:'none'}}>
    <style>{'@keyframes trooLoadSweep{from{background-position:200% 0}to{background-position:0 0}}'}</style>
    <div style={{display:'flex',justifyContent:'space-between',fontSize:12,letterSpacing:1}}><strong>TROO-TOWN · {layoutPending?'CONNECTING':'LOADING ASSETS'}</strong><span>{known?percent+'%':''}</span></div>
    <div role="progressbar" aria-label="Town loading progress" aria-valuenow={known?percent:undefined} style={{height:5,marginTop:9,background:'#20354d',borderRadius:5,overflow:'hidden'}}><div style={{height:'100%',width:known?percent+'%':'100%',background:'linear-gradient(90deg,#36eaff,#ad66ff,#36eaff)',backgroundSize:'200% 100%',animation:'trooLoadSweep 1.4s linear infinite',transition:'width .2s'}}/></div>
    <div style={{fontSize:11,marginTop:7}}>{layoutPending?'Retrieving saved world layout…':known?loaded+' / '+total+' tracked assets loaded':'Preparing 3D environment…'}</div>
  </div>;
}

function TownGraphicsWatch({onFailure}:{onFailure:()=>void}){
 const {gl}=useThree();
 useEffect(()=>{
  const canvas=gl.domElement;
  const lost=()=>onFailure();
  canvas.addEventListener('webglcontextlost',lost);
  if(gl.getContext().isContextLost())onFailure();
  return()=>canvas.removeEventListener('webglcontextlost',lost);
 },[gl,onFailure]);
 return null;
}
export default function GreenTerrainExperience({readOnly=false,initialLayoutRequest,graphicsProfile='standard',onGraphicsReady,onGraphicsFailure}:{readOnly?:boolean;initialLayoutRequest?:TownLayoutRequest;graphicsProfile?:'standard'|'low';onGraphicsReady?:()=>void;onGraphicsFailure?:()=>void}) {
  const lowGraphics=readOnly&&graphicsProfile==='low';

  const [presentation,setPresentation]=useState<GreenLayout['buildings']>(()=>structuredClone(DEFAULT_BUILDINGS));
  const [stadium,setStadium]=useState<GreenLayout['stadium']>();
  const [admission,setAdmission]=useState<StadiumEvent|null>(null);
  const [imports,setImports]=useState<GreenLayout['imports']>([]);
  const [newModelUrl,setNewModelUrl]=useState(''),[modelError,setModelError]=useState('');
  const [ambient,setAmbient]=useState<GreenLayout['ambient']>({enabled:false,sidewalks:false});
  const [revision,setRevision]=useState(0);
  const [previewMode,setPreviewMode]=useState(false);
  const [oasisPreview,setOasisPreview]=useState(false);
  const [activeTier,setActiveTier]=useState<WorldTier>("metropolis");
  const [sideViewRequest,setSideViewRequest]=useState(0);
  // The transporter operates only in the isolated editor preview. Public Troo Town
  // continues to render the saved single-level layout until publication is implemented.
  const transportTo = useCallback((tier: WorldTier) => {
    if (!oasisPreview) return;
    setActiveTier(tier);
    setCameraState("world");
    setWorldFirstPerson(false);
  }, [oasisPreview]);


  const [trees, setTrees] = useState<TreeData[]>(() => generateInitialTrees());
  const [selectedTreeId, setSelectedTreeId] = useState<number | null>(null);

  const [placedObjects, setPlacedObjects] = useState<PlacedObject[]>([]);
  const [selectedObjectId, setSelectedObjectId] = useState<string | null>(null);

  const [nexusPos, setNexusPos] = useState<[number,number,number]>([-25, 0, 0]);
  const [meridianPos, setMeridianPos] = useState<[number,number,number]>([25, 0, 0]);
  const [troothhertzPos, setTroothhertzPos] = useState<[number,number,number]>([0, 0, -35]);
  const [stadiumPos, setStadiumPos] = useState<[number,number,number]>([0, 0, 60]);
  const [stadiumScale, setStadiumScale] = useState(1);
  const [veritasPos, setVeritasPos] = useState<[number,number,number]>([-55, 0, 30]);

  // ─── Snap to Grid ───────────────────────────────────────────────────────────
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [gridSize, setGridSize] = useState(5);

  const snapPosition = useCallback((pos: [number, number, number]): [number, number, number] => {
    if (!snapToGrid) return pos;
    return [
      Math.round(pos[0] / gridSize) * gridSize,
      pos[1],
      Math.round(pos[2] / gridSize) * gridSize,
    ];
  }, [snapToGrid, gridSize]);

  // ─── Undo History ───────────────────────────────────────────────────────────
  const [undoHistory, setUndoHistory] = useState<HistoryState[]>([]);
  const [redoHistory, setRedoHistory] = useState<HistoryState[]>([]);
  const isUndoingRef = useRef(false);

  const saveToHistory = useCallback(() => {
    if (isUndoingRef.current) return;
    setUndoHistory(prev => {
      const newHistory = [...prev, {
        presentation: structuredClone(presentation), imports: structuredClone(imports), ambient: {...ambient}, stadiumScale, stadium: stadium?structuredClone(stadium):undefined,
        trees: JSON.parse(JSON.stringify(trees)),
        placedObjects: JSON.parse(JSON.stringify(placedObjects)),
        nexusPos: [...nexusPos] as [number, number, number],
        meridianPos: [...meridianPos] as [number, number, number],
        troothhertzPos: [...troothhertzPos] as [number, number, number],
        stadiumPos: [...stadiumPos] as [number, number, number],
        veritasPos: [...veritasPos] as [number, number, number],
      }];
      if (newHistory.length > MAX_UNDO_HISTORY) {
        return newHistory.slice(-MAX_UNDO_HISTORY);
      }
      return newHistory;
    });
    setRedoHistory([]);
  }, [presentation, imports, ambient, stadium, stadiumScale, trees, placedObjects, nexusPos, meridianPos, troothhertzPos, stadiumPos, veritasPos]);

  const undo = useCallback(() => {
    if (undoHistory.length === 0) return;
    
    isUndoingRef.current = true;
    const currentState: HistoryState = {
      presentation: structuredClone(presentation), imports: structuredClone(imports), ambient: {...ambient}, stadiumScale, stadium: stadium?structuredClone(stadium):undefined,
        trees: JSON.parse(JSON.stringify(trees)),
      placedObjects: JSON.parse(JSON.stringify(placedObjects)),
      nexusPos: [...nexusPos] as [number, number, number],
      meridianPos: [...meridianPos] as [number, number, number],
      troothhertzPos: [...troothhertzPos] as [number, number, number],
      stadiumPos: [...stadiumPos] as [number, number, number],
      veritasPos: [...veritasPos] as [number, number, number],
    };
    
    const previousState = undoHistory[undoHistory.length - 1];
    setUndoHistory(prev => prev.slice(0, -1));
    setRedoHistory(prev => [...prev, currentState]);
    
    setPresentation(previousState.presentation);setImports(previousState.imports);setAmbient(previousState.ambient);setStadiumScale(previousState.stadiumScale);setStadium(previousState.stadium);
    setTrees(previousState.trees);
    setPlacedObjects(previousState.placedObjects);
    setNexusPos(previousState.nexusPos);
    setMeridianPos(previousState.meridianPos);
    setTroothhertzPos(previousState.troothhertzPos);
    setStadiumPos(previousState.stadiumPos ?? [0, 0, 60]);
    setVeritasPos(previousState.veritasPos ?? [-55, 0, 30]);
    
    setTimeout(() => { isUndoingRef.current = false; }, 0);
  }, [presentation, imports, ambient, stadium, stadiumScale, undoHistory, trees, placedObjects, nexusPos, meridianPos, troothhertzPos, stadiumPos, veritasPos]);

  const redo = useCallback(() => {
    if (redoHistory.length === 0) return;
    
    isUndoingRef.current = true;
    const currentState: HistoryState = {
      presentation: structuredClone(presentation), imports: structuredClone(imports), ambient: {...ambient}, stadiumScale, stadium: stadium?structuredClone(stadium):undefined,
        trees: JSON.parse(JSON.stringify(trees)),
      placedObjects: JSON.parse(JSON.stringify(placedObjects)),
      nexusPos: [...nexusPos] as [number, number, number],
      meridianPos: [...meridianPos] as [number, number, number],
      troothhertzPos: [...troothhertzPos] as [number, number, number],
      stadiumPos: [...stadiumPos] as [number, number, number],
      veritasPos: [...veritasPos] as [number, number, number],
    };
    
    const nextState = redoHistory[redoHistory.length - 1];
    setRedoHistory(prev => prev.slice(0, -1));
    setUndoHistory(prev => [...prev, currentState]);
    
    setPresentation(nextState.presentation);setImports(nextState.imports);setAmbient(nextState.ambient);setStadiumScale(nextState.stadiumScale);setStadium(nextState.stadium);
    setTrees(nextState.trees);
    setPlacedObjects(nextState.placedObjects);
    setNexusPos(nextState.nexusPos);
    setMeridianPos(nextState.meridianPos);
    setTroothhertzPos(nextState.troothhertzPos);
    setStadiumPos(nextState.stadiumPos ?? [0, 0, 60]);
    setVeritasPos(nextState.veritasPos ?? [-55, 0, 30]);
    
    setTimeout(() => { isUndoingRef.current = false; }, 0);
  }, [presentation, imports, ambient, stadium, stadiumScale, redoHistory, trees, placedObjects, nexusPos, meridianPos, troothhertzPos, stadiumPos, veritasPos]);

  const layout=useMemo<GreenLayout>(()=>({version:1,terrainStyle:oasisPreview?"oasis":"square",buildings:{
    ...presentation,
    'nexus-tower':{...presentation['nexus-tower'],position:nexusPos},
    'meridian-tower':{...presentation['meridian-tower'],position:meridianPos},
    'troothhertz-tower':{...presentation['troothhertz-tower'],position:troothhertzPos},
    'stadium-elyseum':{...presentation['stadium-elyseum'],position:stadiumPos,scale:stadiumScale},
    'veritas-school':{...presentation['veritas-school'],position:veritasPos},
  },trees,objects:placedObjects.map(o=>({...o,scale:o.scale??1})),imports,ambient,...(stadium?{stadium}:{})}),[stadium,presentation,nexusPos,meridianPos,troothhertzPos,stadiumPos,stadiumScale,veritasPos,trees,placedObjects,imports,ambient,oasisPreview]);
  const applySavedLayout=useCallback(({layout:next,revision:savedRevision,preview}:{layout:GreenLayout;revision:number;preview?:boolean})=>{
      setOasisPreview(next.terrainStyle==="oasis");setActiveTier("metropolis");setPresentation(next.buildings);setNexusPos(next.buildings['nexus-tower'].position);setMeridianPos(next.buildings['meridian-tower'].position);
      setTroothhertzPos(next.buildings['troothhertz-tower'].position);setStadiumPos(next.buildings['stadium-elyseum'].position);setStadiumScale(next.buildings['stadium-elyseum'].scale);setVeritasPos(next.buildings['veritas-school'].position);
      setTrees(next.trees);setPlacedObjects(next.objects);setImports(next.imports);setAmbient(next.ambient);setStadium(next.stadium);setRevision(savedRevision);setPreviewMode(Boolean(preview));
  },[]);
  const {ready:layoutReady,error:layoutError,retry:retryLayout}=useSavedTownLayout(readOnly,applySavedLayout,initialLayoutRequest);
  const saveSnapshot=async()=>{
    if(readOnly||!layoutReady)throw new Error('Load the current saved layout before editing.');
    const response=await fetch('/api/admin/troo-world/green-terrain-layout',{method:'PUT',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({layout:validateLayout(layout),expectedRevision:revision})});
    const result=await response.json();if(!response.ok||!result.ok)throw new Error(result.error||'World was not saved');
    setRevision(result.revision);
  };

  const [nexusSelected, setNexusSelected] = useState(false);
  const [meridianSelected, setMeridianSelected] = useState(false);
  const [troothhertzSelected, setTroothhertzSelected] = useState(false);
  const [selectedAirportKey,setSelectedAirportKey]=useState<string|null>(null);
  const [selectedAirportPart,setSelectedAirportPart]=useState<AirportPartId|"whole">("whole");
  const [stadiumSelected, setStadiumSelected] = useState(false);
  const [veritasSelected, setVeritasSelected] = useState(false);
  const [showNexusPanel, setShowNexusPanel] = useState(false);
  const [showMeridianPanel, setShowMeridianPanel] = useState(false);
  const [showTroothhertzPanel, setShowTroothhertzPanel] = useState(false);
  const [nexusElevatorFloor, setNexusElevatorFloor] = useState(0);
  const [meridianElevatorFloor, setMeridianElevatorFloor] = useState(0);
  const [troothhertzElevatorFloor, setTroothhertzElevatorFloor] = useState(0);

  const [isEditorMode, setIsEditorMode] = useState(false);
  const [snapToPosition, setSnapToPosition] = useState<[number, number, number] | null>(null);
  const currentWorldId = GREEN_WORLD_ID;

  const [visitorProperty,setVisitorProperty]=useState<string|null>(null);
  useEffect(()=>{const open=(event:Event)=>{const id=(event as CustomEvent).detail;if(typeof id==="string"&&/^[0-9a-f-]{36}$/i.test(id))setVisitorProperty(id)};window.addEventListener("green-terrain:property-chat",open);return()=>window.removeEventListener("green-terrain:property-chat",open)},[]);
  const [chatActiveAgent, setChatActiveAgent] = useState<AgentData | null>(null);
  const [wavingAgentId, setWavingAgentId] = useState<string | null>(null);

  const [nexusElevatorPadOpen, setNexusElevatorPadOpen] = useState(false);
  const [meridianElevatorPadOpen, setMeridianElevatorPadOpen] = useState(false);
  const [troothhertzElevatorPadOpen, setTroothhertzElevatorPadOpen] = useState(false);
  const [troothhertzElevatorUnlocked, setTroothhertzElevatorUnlocked] = useState(false);
  const [troothhertzElevatorState, setTroothhertzElevatorState] = useState<import("@/components/green-terrain/FunctionalElevator").ElevatorState | null>(null);
  const [playerNearTroothhertzElevator, setPlayerNearTroothhertzElevator] = useState(false);

  const [targetFloorY, setTargetFloorY] = useState<number | undefined>(undefined);

  const [cameraState, setCameraState] = useState<CameraState>("world");
  const [buildingTarget, setBuildingTarget] = useState<BuildingTarget | null>(null);
  const [plainTarget, setPlainTarget] = useState<PlainTarget | null>(null);
  const [insideBuilding, setInsideBuilding] = useState<"nexus" | "meridian" | "troothhertz" | "stadium" | "office" | null>(null);

  const [insideOfficeKey,setInsideOfficeKey]=useState<string|null>(null);
  const [freeLook, setFreeLook] = useState(false);
  const [hoveredAgent, setHoveredAgent] = useState<HoveredAgentInfo | null>(null);
  const [eventConnection,setEventConnection]=useState<EventConnection|null>(null);
  const touchInput=useRef<WalkInput>({forward:0,strafe:0});
  const [worldFirstPerson, setWorldFirstPerson] = useState(false);
  const [thirdPerson, setThirdPerson] = useState(false);
  const [worldFreeLook, setWorldFreeLook] = useState(false);
  const presenceView=useTownPresence(!isEditorMode,eventConnection,readOnly);


  const handleAgentClick = useCallback((agent: AgentData) => {
    setChatActiveAgent(agent);
  }, []);

  // Troothhertz-specific handlers
  const [elevatorAccessDeniedMessage, setElevatorAccessDeniedMessage] = useState<string | null>(null);

  const handleTroothhertzAgentChat = useCallback((agent: { id: string; name: string; role: string; floor: number; department: string; greeting: string }) => {
    const agentData: AgentData = {
      id: agent.id,
      name: agent.name,
      role: agent.role,
      floor: agent.floor,
      department: agent.department,
      greeting: agent.greeting,
      expertise: agent.id === "troothhertz-evaana" 
        ? "Visitor screening, access control, executive scheduling, gatekeeper protocols"
        : "Company vision, strategic partnerships, business development, executive decisions",
      title: agent.id === "troothhertz-evaana" ? "Head Receptionist" : "President & CEO",
      avatarEmoji: agent.id === "troothhertz-evaana" ? "👩‍💼" : "👑",
      worldId: "green-terrain",
      buildingId: "troothhertz-tower",
    };
    setChatActiveAgent(agentData);
  }, []);

  const handleTroothhertzElevatorAccessDenied = useCallback(() => {
    setElevatorAccessDeniedMessage("Access denied. Please speak with Evaana to gain elevator access.");
    setTimeout(() => setElevatorAccessDeniedMessage(null), 3000);
  }, []);

  const handleTroothhertzElevatorCallWhileLocked = useCallback(() => {
    const evaana = TROOTHHERTZ_AGENTS[0];
    const agentData: AgentData = {
      id: evaana.id,
      name: evaana.name,
      role: evaana.role,
      floor: evaana.floor,
      department: evaana.department,
      greeting: "I noticed you're trying to use the elevator. Before I can grant you access to the executive floor, I need to verify your identity and purpose. Let me ask you a few questions.",
      expertise: "Visitor screening, access control, executive scheduling, gatekeeper protocols",
      title: "Head Receptionist",
      avatarEmoji: "👩‍💼",
      worldId: "green-terrain",
      buildingId: "troothhertz-tower",
    };
    setChatActiveAgent(agentData);
  }, []);

  const handleEnterOffice=useCallback((p:ImportedPlacement)=>{
    if(!isOffice(p)||cameraState!=='world')return;
    const target=officeEntry(p);setTargetFloorY(undefined);setInsideOfficeKey(p.elementKey);
    const studio=isRecordingStudio(p)||isStudioV9(p)||isNFTStudio(p);
    const idStudio=isSovereignID(p);
    const idExterior=idStudio?sovereignIDExterior(p):null;
    setBuildingTarget({
      position:new THREE.Vector3(...target.position),
      lookAt:new THREE.Vector3(...target.lookAt),
      ...(idExterior?{exitTarget:{position:new THREE.Vector3(...idExterior.position),lookAt:new THREE.Vector3(...idExterior.lookAt)}}:studio?{exitTarget:showroomExterior(p)}:{})
    });
    setPlainTarget(null);setInsideBuilding('office');setCameraState('flying-in');setFreeLook(false);
  },[cameraState]);
  const handleEnterNexus = useCallback(() => {
    setBuildingTarget({
      position: new THREE.Vector3(nexusPos[0], nexusPos[1] + 1.7, nexusPos[2] + 4),
      lookAt: new THREE.Vector3(nexusPos[0], nexusPos[1] + 1.7, nexusPos[2] - 2),
    });
    setInsideBuilding("nexus");
    setCameraState("flying-in");
    setNexusSelected(true);
    setMeridianSelected(false);
    setTroothhertzSelected(false);
  }, [nexusPos]);

  const handleEnterMeridian = useCallback(() => {
    setBuildingTarget({
      position: new THREE.Vector3(meridianPos[0], meridianPos[1] + 1.7, meridianPos[2] + 5),
      lookAt: new THREE.Vector3(meridianPos[0], meridianPos[1] + 1.7, meridianPos[2] - 3),
    });
    setInsideBuilding("meridian");
    setCameraState("flying-in");
    setMeridianSelected(true);
    setNexusSelected(false);
    setTroothhertzSelected(false);
  }, [meridianPos]);

  const handleEnterTroothhertz = useCallback(() => {
    console.log("[handleEnterTroothhertz] troothhertzPos:", troothhertzPos);
    console.log("[handleEnterTroothhertz] Camera target:", {
      position: [troothhertzPos[0], troothhertzPos[1] + 1.7, troothhertzPos[2] + 5],
      lookAt: [troothhertzPos[0], troothhertzPos[1] + 1.7, troothhertzPos[2] - 3],
    });
    setBuildingTarget({
      position: new THREE.Vector3(troothhertzPos[0], troothhertzPos[1] + 1.7, troothhertzPos[2] + 5),
      lookAt: new THREE.Vector3(troothhertzPos[0], troothhertzPos[1] + 1.7, troothhertzPos[2] - 3),
    });
    setInsideBuilding("troothhertz");
    setCameraState("flying-in");
    setTroothhertzSelected(true);
    setNexusSelected(false);
    setMeridianSelected(false);
  }, [troothhertzPos]);

  const enterStadiumCamera = useCallback((identity?:PresenceIdentity) => {
    const entry=stadiumEntry({...layout.buildings['stadium-elyseum'],eyeHeight:1.7});
    setTargetFloorY(undefined);
    if(identity){const p=identity.pose;entry.position=[p.position[0],p.position[1]+eyeHeightFor(p),p.position[2]];entry.lookAt=[p.position[0]+Math.sin(p.yaw)*8,entry.position[1]-.15,p.position[2]+Math.cos(p.yaw)*8];}
    setBuildingTarget({
      position:new THREE.Vector3(...entry.position),
      lookAt:new THREE.Vector3(...entry.lookAt),
      exitTarget:showroomExterior(layout.buildings['stadium-elyseum'],true)
    });
    setInsideBuilding("stadium");
    setCameraState("flying-in");
    setStadiumSelected(true);
    setNexusSelected(false);
    setMeridianSelected(false);
    setTroothhertzSelected(false);
  }, [layout]);

  const handleEnterStadium = useCallback(async () => {
    // Always use the published server policy, not a stale tab or unsaved editor changes.
    try {
      const response=await fetch('/api/troo-world/green-terrain-layout',{cache:'no-store'});
      if(!response.ok)throw new Error('Event admission could not be checked. Please retry.');
      const data=await response.json();const event=admissionEvent(data.layout?.stadium);
      if(event){setAdmission(event);return;}
      enterStadiumCamera();
    }catch(error){
      setPortalArrival(previous=>
        previous==="arriving"?"resolved":previous
      );
      setModelError(error instanceof Error?error.message:'Stadium admission unavailable');
    }
  },[enterStadiumCamera]);

  // A landing-page deep link is read once, only in public/read-only Troo Town.
  // Wait for the published snapshot and use existing entry/collision/admission logic.
  const handledLandingDestination = useRef(false);
  const [portalArrival,setPortalArrival]=useState<
    "pending"|"arriving"|"admission"|"resolved"
  >("pending");
  const [portalComplete,setPortalComplete]=useState(false);
  const [progressiveImports]=useState(()=>readOnly&&typeof window!=="undefined"&&!new URLSearchParams(window.location.search).has("destination"));
  const [portalSceneCreated,setPortalSceneCreated]=useState(false);
  const portalAssets=useProgress();
  useEffect(()=>{if(readOnly&&portalComplete)onGraphicsReady?.()},[readOnly,portalComplete,onGraphicsReady]);

  useEffect(()=>{
    if(!readOnly||portalComplete||!layoutReady||
       layoutError||!portalSceneCreated)return;
    if(portalArrival!=="resolved")return;
    if(portalAssets.active)return;
    if(portalAssets.total>0&&
       portalAssets.loaded<portalAssets.total)return;
    setPortalComplete(true);
  },[
    readOnly,portalComplete,layoutReady,layoutError,
    portalSceneCreated,portalArrival,portalAssets.active,
    portalAssets.total,portalAssets.loaded
  ]);

  useEffect(()=>{
    if(readOnly&&admission){
      setPortalArrival(previous=>
        previous==="arriving"?"admission":previous
      );
      setPortalComplete(true);
    }
  },[readOnly,admission]);
  useEffect(() => {
    if (!readOnly || !layoutReady || layoutError || cameraState !== "world" || handledLandingDestination.current) return;
    const raw = new URLSearchParams(window.location.search).get("destination");
    handledLandingDestination.current = true;
    if (raw === null) {
      setPortalArrival("resolved");
      return;
    }
    const destination = parseLandingDestination(raw);
    if (!destination) {
      setPortalArrival("resolved");
      setModelError("This showroom destination is unavailable. You can still explore Troo Town.");
      return;
    }
    if (destination === "stadium") {
      if (!presentation["stadium-elyseum"].visible) {
        setPortalArrival("resolved");
        setModelError("The stadium is not available in the published town yet.");
        return;
      }
      // Preserve the original server admission check for scheduled events.
      setPortalArrival("arriving");
      void handleEnterStadium();
      return;
    }
    const visibleImports = imports.filter(p => oasisPreview || p.position[1] < OASIS_HEIGHT);
    const placement = findLandingStudioPlacement(destination, visibleImports);
    if (!placement || !isOffice(placement)) {
      setPortalArrival("resolved");
      setModelError("This studio is not available for direct entry in the published town. You can still explore Troo Town.");
      return;
    }
    setPortalArrival("arriving");
    handleEnterOffice(placement);
  }, [readOnly, layoutReady, layoutError, cameraState, imports, oasisPreview, presentation, handleEnterOffice, handleEnterStadium]);

  const handleEnterPlain = useCallback((_name: string, position: [number, number, number]) => {
    if (cameraState === "inside" || cameraState === "flying-in" || cameraState === "flying-out") return;
    setBuildingTarget(null);
    // Fly to plain center — camera above plain center, looking slightly outward
    const [px, , pz] = position;
    const lookOffset = 15;
    const lookZ = pz !== 0 ? pz + (pz > 0 ? lookOffset : -lookOffset) : lookOffset;
    const lookX = px !== 0 ? px + (px > 0 ? lookOffset : -lookOffset) : 0;
    setPlainTarget({
      position: new THREE.Vector3(px, 22, pz),
      lookAt: new THREE.Vector3(lookX, 0, lookZ),
    });
    setCameraState("flying-in");
  }, [cameraState]);

  const handleFocusAirport=useCallback((placement:ImportedPlacement)=>{
    if(cameraState!=="world")return;
    const view=airportView(placement);
    setWorldFirstPerson(false);setWorldFreeLook(false);setBuildingTarget(null);
    setPlainTarget({position:new THREE.Vector3(...view.position),lookAt:new THREE.Vector3(...view.lookAt)});
    setCameraState("flying-in");
  },[cameraState]);

  const handleCameraArrived = useCallback(() => {
    if(readOnly){
      setPortalArrival(previous=>
        previous==="arriving"||previous==="admission"
          ?"resolved":previous
      );
    }
    if (plainTarget) {
      setPlainTarget(null);
      setCameraState("world");
    } else {
      setCameraState("inside");
    }
  }, [plainTarget,readOnly]);

  const handleCameraExited = useCallback(() => {
    setCameraState("world");
    setBuildingTarget(null);
    setInsideBuilding(null);
    setInsideOfficeKey(null);
    setTargetFloorY(undefined);
    setFreeLook(false);
  }, []);

  const handleExitBuilding = useCallback(() => {
    setShowNexusPanel(false);
    setShowMeridianPanel(false);
    setShowTroothhertzPanel(false);
    setNexusSelected(false);
    setMeridianSelected(false);
    setTroothhertzSelected(false);
    setStadiumSelected(false);
    setVeritasSelected(false);
    if(thirdPerson&&!isEditorMode&&!presenceLocked(eventConnection?presenceView.identity:undefined)){
      setWorldFirstPerson(true);
      setWorldFreeLook(false);
    }else if(buildingTarget?.exitTarget){
      setWorldFirstPerson(false);
      setWorldFreeLook(false);
    }
    setCameraState("flying-out");
  }, [buildingTarget,thirdPerson,isEditorMode,eventConnection,presenceView.identity]);

  const handleViewNexusAgents = useCallback(() => {
    setShowNexusPanel(true);
    setNexusSelected(true);
    setMeridianSelected(false);
    setTroothhertzSelected(false);
  }, []);

  const handleViewMeridianAgents = useCallback(() => {
    setShowMeridianPanel(true);
    setMeridianSelected(true);
    setNexusSelected(false);
    setTroothhertzSelected(false);
  }, []);

  const handleViewTroothhertzAgents = useCallback(() => {
    setShowTroothhertzPanel(true);
    setTroothhertzSelected(true);
    setNexusSelected(false);
    setMeridianSelected(false);
  }, []);

  const handlePlaceObject = useCallback((type: WorldObjectType) => {
    saveToHistory();
    const id = `${type}-${Date.now()}`;
    const basePos: [number, number, number] = [...INTERSECTION_SPAWN];
    setSelectedAirportKey(null);setIsEditorMode(true);
    const snappedPos = snapPosition(basePos);
    setPlacedObjects(prev => [...prev, {
      id, type,
      position: snappedPos,
      rotation: [0, 0, 0],
    }]);
    setSelectedObjectId(id);
    setSelectedTreeId(null);
    setNexusSelected(false);
    setMeridianSelected(false);
    setTroothhertzSelected(false);
    setStadiumSelected(false);
    setVeritasSelected(false);
    // Snap camera to the newly placed object
    setSnapToPosition(snappedPos);
  }, [placedObjects, saveToHistory, snapPosition]);

  const handleSelectTree = useCallback((id: number | null) => {
    setSelectedAirportKey(null);
    setSelectedTreeId(id);
    if (id !== null) { setTroothhertzSelected(false); setNexusSelected(false); setMeridianSelected(false); setStadiumSelected(false); setVeritasSelected(false); setSelectedObjectId(null); }
  }, []);

  const handleMoveTree = useCallback((id: number, pos: [number,number,number], saveHistory = false) => {
    if (saveHistory) saveToHistory();
    const snappedPos = snapPosition(pos);
    setTrees(prev => prev.map(t => t.id === id ? { ...t, pos: snappedPos } : t));
  }, [snapPosition, saveToHistory]);

  const handleDeleteTree = useCallback(() => {
    if (selectedTreeId === null) return;
    saveToHistory();
    setTrees(prev => prev.filter(t => t.id !== selectedTreeId));
    setSelectedTreeId(null);
  }, [selectedTreeId, saveToHistory]);

  const handleSelectObject = useCallback((id: string | null) => {
    setSelectedAirportKey(null);
    setSelectedObjectId(id);
    if (id !== null) { setTroothhertzSelected(false); setSelectedTreeId(null); setNexusSelected(false); setMeridianSelected(false); setStadiumSelected(false); setVeritasSelected(false); }
  }, []);

  const handleMoveObject = useCallback((id: string, pos: [number,number,number], saveHistory = false) => {
    if (saveHistory) saveToHistory();
    const snappedPos = snapPosition(pos);
    setPlacedObjects(prev => prev.map(o => o.id === id ? { ...o, position: snappedPos } : o));
  }, [snapPosition, saveToHistory]);

  const handleDeleteObject = useCallback(() => {
    if (!selectedObjectId) return;
    saveToHistory();
    setPlacedObjects(prev => prev.filter(o => o.id !== selectedObjectId));
    setSelectedObjectId(null);
  }, [selectedObjectId, saveToHistory]);

  const rotationTarget:TownSelection|null=selectedObjectId?{kind:'object',id:selectedObjectId}:selectedTreeId!==null?{kind:'tree',id:selectedTreeId}:selectedAirportKey?{kind:'import',id:selectedAirportKey}:nexusSelected?{kind:'building',id:'nexus-tower'}:meridianSelected?{kind:'building',id:'meridian-tower'}:troothhertzSelected?{kind:'building',id:'troothhertz-tower'}:stadiumSelected?{kind:'building',id:'stadium-elyseum'}:veritasSelected?{kind:'building',id:'veritas-school'}:null;
  const handleRotateObject = useCallback((delta:number)=>{
    if(readOnly)return;
    if(rotationTarget?.kind==='import'&&selectedAirportPart!=='whole'){
      const airport=imports.find(p=>p.elementKey===rotationTarget.id);if(airport?.airportParts){saveToHistory();const id=selectedAirportPart;setImports(rows=>rows.map(p=>p.elementKey!==airport.elementKey?p:{...p,airportParts:{...p.airportParts!,[id]:{...p.airportParts![id],rotationY:Math.atan2(Math.sin(p.airportParts![id].rotationY+delta),Math.cos(p.airportParts![id].rotationY+delta))}}}));return;}
    }
    if(!rotationTarget||readOnly)return;
    const next=rotateTownSelection(layout,rotationTarget,delta);saveToHistory();
    if(rotationTarget.kind==='object')setPlacedObjects(next.objects);
    else if(rotationTarget.kind==='tree')setTrees(next.trees);
    else if(rotationTarget.kind==='import')setImports(next.imports);
    else setPresentation(next.buildings);
  },[rotationTarget,layout,readOnly,saveToHistory,selectedAirportPart,imports]);

  const handleSelectNexus = useCallback(() => {
    setSelectedAirportKey(null);
    setNexusSelected(true);
    setMeridianSelected(false);
    setTroothhertzSelected(false);
    setStadiumSelected(false);
    setVeritasSelected(false);
    setSelectedTreeId(null);
    setSelectedObjectId(null);
  }, [isEditorMode]);

  const handleSelectMeridian = useCallback(() => {
    setSelectedAirportKey(null);
    setMeridianSelected(true);
    setNexusSelected(false);
    setTroothhertzSelected(false);
    setStadiumSelected(false);
    setVeritasSelected(false);
    setSelectedTreeId(null);
    setSelectedObjectId(null);
  }, [isEditorMode]);

  const handleSelectTroothhertz = useCallback(() => {
    setSelectedAirportKey(null);
    setTroothhertzSelected(true);
    setNexusSelected(false);
    setMeridianSelected(false);
    setStadiumSelected(false);
    setVeritasSelected(false);
    setSelectedTreeId(null);
    setSelectedObjectId(null);
  }, [isEditorMode]);

  const handleSelectStadium = useCallback(() => {
    setSelectedAirportKey(null);
    setStadiumSelected(true);
    setNexusSelected(false);
    setMeridianSelected(false);
    setTroothhertzSelected(false);
    setVeritasSelected(false);
    setSelectedTreeId(null);
    setSelectedObjectId(null);
  }, []);

  const handleSelectVeritas = useCallback(() => {
    setSelectedAirportKey(null);
    setVeritasSelected(true);
    setNexusSelected(false);
    setMeridianSelected(false);
    setTroothhertzSelected(false);
    setStadiumSelected(false);
    setSelectedTreeId(null);
    setSelectedObjectId(null);
  }, []);

  const handleMoveTroothhertz = useCallback((pos: [number,number,number], saveHistory = false) => {
    if (saveHistory) saveToHistory();
    const snappedPos = snapPosition(pos);
    setTroothhertzPos(snappedPos);
  }, [snapPosition, saveToHistory]);

  const handleMoveNexus = useCallback((pos: [number,number,number], saveHistory = false) => {
    if (saveHistory) saveToHistory();
    const snappedPos = snapPosition(pos);
    setNexusPos(snappedPos);
  }, [snapPosition, saveToHistory]);

  const handleMoveMeridian = useCallback((pos: [number,number,number], saveHistory = false) => {
    if (saveHistory) saveToHistory();
    const snappedPos = snapPosition(pos);
    setMeridianPos(snappedPos);
  }, [snapPosition, saveToHistory]);

  const selectedInterior=rotationTarget?.kind==='building'?layout.buildings[rotationTarget.id as BuildingId]:rotationTarget?.kind==='import'?imports.find(p=>p.elementKey===rotationTarget.id):undefined;
  const selectedInteriorName=rotationTarget?.kind==='building'?BUILDING_NAMES[rotationTarget.id as string]:rotationTarget?.kind==='import'&&selectedInterior?importedBuildingName(selectedInterior as ImportedPlacement):undefined;
  const selectedInteriorKey=rotationTarget&&(rotationTarget.kind==='building'||rotationTarget.kind==='import')?String(rotationTarget.id):null;
  const changeInterior=(items:InteriorItem[])=>{
    if(!layoutReady||readOnly||!selectedInteriorKey)return;saveToHistory();
    if(rotationTarget?.kind==='building')setPresentation(rows=>({...rows,[selectedInteriorKey]:{...rows[selectedInteriorKey as BuildingId],interior:items}}));
    else setImports(rows=>rows.map(p=>p.elementKey===selectedInteriorKey?{...p,interior:items}:p));
  };
  const handleSelectAirport=useCallback((key:string|null,part:AirportPartId|"whole"="whole")=>{
    setSelectedAirportPart(part);
    setSelectedAirportKey(key);
    if(key){setSelectedTreeId(null);setSelectedObjectId(null);setNexusSelected(false);setMeridianSelected(false);setTroothhertzSelected(false);setStadiumSelected(false);setVeritasSelected(false);}
  },[]);
  const handleMoveAirport=useCallback((key:string,pos:[number,number,number],saveHistory=false,part?:AirportPartId)=>{
    if(saveHistory)saveToHistory();const snapped=snapPosition(pos);snapped[1]=pos[1];
    setImports(rows=>rows.map(row=>row.elementKey===key?(part?moveAirportPart(row,part,snapped):{...row,position:snapped}):row));
  },[saveToHistory,snapPosition]);

  const handleMoveStadium = useCallback((pos: [number,number,number], saveHistory = false) => {
    if (saveHistory) saveToHistory();
    const snappedPos = snapPosition(pos);
    setStadiumPos(snappedPos);
  }, [snapPosition, saveToHistory]);

  const handleMoveVeritas = useCallback((pos: [number,number,number], saveHistory = false) => {
    if (saveHistory) saveToHistory();
    const snappedPos = snapPosition(pos);
    setVeritasPos(snappedPos);
  }, [snapPosition, saveToHistory]);

  const handleDeleteImport = useCallback(() => {
    if(readOnly || !isEditorMode || !selectedAirportKey || !imports.some(p=>p.elementKey===selectedAirportKey))return;
    saveToHistory();
    setImports(rows=>rows.filter(p=>p.elementKey!==selectedAirportKey));
    setSelectedAirportKey(null);
    setSelectedAirportPart("whole");
  },[readOnly,isEditorMode,selectedAirportKey,imports,saveToHistory]);

  // Arrow key movement step size (hold Shift for larger steps)
  const MOVE_STEP = 1;
  const MOVE_STEP_LARGE = 5;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if(readOnly)return;
      if(!isEditorMode)return;
      if(e.target instanceof Element&&e.target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"]'))return;
      if(e.isComposing || e.repeat && (e.key === "Delete" || e.key === "Backspace"))return;
      if(e.target instanceof Element&&e.target.closest('button,a') && !(selectedAirportKey !== null && (e.key === "Delete" || e.key === "Backspace")) && !((e.ctrlKey || e.metaKey) && ["z","y"].includes(e.key.toLowerCase())))return;
      if (e.key === "Delete" || e.key === "Backspace") {
        if (selectedAirportKey !== null) { e.preventDefault(); handleDeleteImport(); return; }
        if (selectedTreeId !== null) handleDeleteTree();
        else if (selectedObjectId !== null) handleDeleteObject();
      }
      if (e.key === "Escape") {
        setSelectedAirportKey(null);
        setSelectedTreeId(null); setSelectedObjectId(null);
        setNexusSelected(false); setMeridianSelected(false); setTroothhertzSelected(false); setStadiumSelected(false); setVeritasSelected(false);
        setShowNexusPanel(false); setShowMeridianPanel(false); setShowTroothhertzPanel(false);
      }
      if ((e.key === "q" || e.key === "Q") && rotationTarget) { e.preventDefault(); handleRotateObject(-Math.PI / 8); }
      if ((e.key === "e" || e.key === "E") && rotationTarget) { e.preventDefault(); handleRotateObject(Math.PI / 8); }
      
      // Arrow key movement for selected objects/trees
      const step = e.shiftKey ? MOVE_STEP_LARGE : MOVE_STEP;
      if (e.key === "ArrowUp" || e.key === "ArrowDown" || e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        
        // Move selected object
        if (selectedObjectId) {
          const obj = placedObjects.find(o => o.id === selectedObjectId);
          if (obj) {
            const [x, y, z] = obj.position;
            let newPos: [number, number, number] = [x, y, z];
            if (e.key === "ArrowUp") newPos = [x, y, z - step];
            if (e.key === "ArrowDown") newPos = [x, y, z + step];
            if (e.key === "ArrowLeft") newPos = [x - step, y, z];
            if (e.key === "ArrowRight") newPos = [x + step, y, z];
            handleMoveObject(selectedObjectId, newPos, true);
          }
        }
        // Move selected tree
        else if (selectedTreeId !== null) {
          const tree = trees.find(t => t.id === selectedTreeId);
          if (tree) {
            const [x, y, z] = tree.pos;
            let newPos: [number, number, number] = [x, y, z];
            if (e.key === "ArrowUp") newPos = [x, y, z - step];
            if (e.key === "ArrowDown") newPos = [x, y, z + step];
            if (e.key === "ArrowLeft") newPos = [x - step, y, z];
            if (e.key === "ArrowRight") newPos = [x + step, y, z];
            handleMoveTree(selectedTreeId, newPos, true);
          }
        }
        // Move stadium
        else if(selectedAirportKey){
          const airport=imports.find(row=>row.elementKey===selectedAirportKey);
          if(airport){const part=selectedAirportPart==='whole'?undefined:selectedAirportPart;const pos=[...(part?airportPartOrigin(airport,part):airport.position)] as [number,number,number];if(e.key==='ArrowUp')pos[2]-=step;if(e.key==='ArrowDown')pos[2]+=step;if(e.key==='ArrowLeft')pos[0]-=step;if(e.key==='ArrowRight')pos[0]+=step;handleMoveAirport(airport.elementKey,pos,true,part);}
        }
        else if (stadiumSelected) {
          const [x, y, z] = stadiumPos;
          let newPos: [number, number, number] = [x, y, z];
          if (e.key === "ArrowUp") newPos = [x, y, z - step];
          if (e.key === "ArrowDown") newPos = [x, y, z + step];
          if (e.key === "ArrowLeft") newPos = [x - step, y, z];
          if (e.key === "ArrowRight") newPos = [x + step, y, z];
          handleMoveStadium(newPos, true);
        }
        else if (veritasSelected) {
          const [x, y, z] = veritasPos;
          let newPos: [number, number, number] = [x, y, z];
          if (e.key === "ArrowUp") newPos = [x, y, z - step];
          if (e.key === "ArrowDown") newPos = [x, y, z + step];
          if (e.key === "ArrowLeft") newPos = [x - step, y, z];
          if (e.key === "ArrowRight") newPos = [x + step, y, z];
          handleMoveVeritas(newPos, true);
        }
      }
      
      // Undo: Ctrl+Z or Cmd+Z
      if ((e.ctrlKey || e.metaKey) && e.key === "z" && !e.shiftKey) {
        e.preventDefault();
        undo();
      }
      // Redo: Ctrl+Shift+Z or Cmd+Shift+Z or Ctrl+Y
      if ((e.ctrlKey || e.metaKey) && ((e.key === "z" && e.shiftKey) || e.key === "y")) {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [rotationTarget,readOnly,isEditorMode,selectedAirportKey,imports,handleMoveAirport, selectedTreeId, selectedObjectId, stadiumSelected, stadiumPos, veritasSelected, veritasPos, trees, placedObjects, handleDeleteTree, handleDeleteObject, handleDeleteImport, handleRotateObject, handleMoveTree, handleMoveObject, handleMoveStadium, handleMoveVeritas, undo, redo]);

  const selectedTree = trees.find(t => t.id === selectedTreeId) ?? null;
  const selectedObject = placedObjects.find(o => o.id === selectedObjectId) ?? null;

  if(!layoutReady && readOnly && !layoutError)return <TrooPortal message="Connecting to the published world…" detail="Retrieving saved world layout"/>;
  if(!layoutReady)return <main style={{padding:40,color:'white',background:'#102030',minHeight:'100vh',position:'relative'}}>{!layoutError&&<TownLoadingBar layoutPending/>}<h1>{readOnly?'Troo Town':'Green Terrain'}</h1><p role="status">{layoutError||'Loading the saved town…'}</p>{layoutError&&<button onClick={retryLayout}>Retry loading</button>}</main>;
  return (
    <div style={{ width: "100vw", height: "100dvh", background: "#6ab8d4", position: "relative", overflow: "hidden" }}>
      {layoutError&&<div role="status" style={{position:'absolute',top:12,left:12,right:12,zIndex:400,padding:12,background:'#102030',color:'white'}}>Could not refresh the saved town. The last loaded layout remains visible. <button type="button" onClick={retryLayout}>Retry refresh</button></div>}
      <Canvas
        shadows={!lowGraphics}
        onPointerMissed={()=>{if(cameraState!=="world" || isEditorMode)return;setNexusSelected(false);setMeridianSelected(false);setTroothhertzSelected(false);setStadiumSelected(false);setVeritasSelected(false);setSelectedAirportKey(null);}}
        camera={{ position: [0, 28, 65], fov: 55, near: 0.1, far: 1200 }}
        gl={{ antialias: !lowGraphics, powerPreference: lowGraphics?"low-power":"default", failIfMajorPerformanceCaveat: lowGraphics, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 0.85 }}
        scene={{ background: new THREE.Color("#6ab8d4") }}
        dpr={lowGraphics?1:[1, 1.5]}
        style={{ position: "absolute", inset: 0, touchAction: "none", userSelect: "none", WebkitUserSelect: "none" }}
      >
        {readOnly&&!portalComplete&&(
          <PortalFirstFrame onReady={()=>setPortalSceneCreated(true)}/>
        )}
        {readOnly&&onGraphicsFailure&&<TownGraphicsWatch onFailure={onGraphicsFailure}/>}
        {!lowGraphics&&<TownRenderQuality enhanced={readOnly&&!townDiagnostic("post")} />}
        <Scene
          oasisPreview={oasisPreview}
          activeTier={activeTier}
          sideViewRequest={sideViewRequest}
          layout={layout}
          trees={trees}
          placedObjects={placedObjects}
          selectedTreeId={selectedTreeId}
          selectedObjectId={selectedObjectId}
          nexusPos={nexusPos}
          meridianPos={meridianPos}
          troothhertzPos={troothhertzPos}
          stadiumPos={stadiumPos}
          stadiumScale={stadiumScale}
          veritasPos={veritasPos}
          nexusSelected={nexusSelected}
          meridianSelected={meridianSelected}
          troothhertzSelected={troothhertzSelected}
          stadiumSelected={stadiumSelected}
          veritasSelected={veritasSelected}
          nexusElevatorFloor={nexusElevatorFloor}
          meridianElevatorFloor={meridianElevatorFloor}
          troothhertzElevatorFloor={troothhertzElevatorFloor}
          deferDistantImports={progressiveImports&&!portalComplete}
          progressiveImports={progressiveImports}
          isEditorMode={!readOnly&&isEditorMode}
          onSelectTree={handleSelectTree}
          onMoveTree={handleMoveTree}
          onSelectObject={handleSelectObject}
          onMoveObject={handleMoveObject}
          onSelectNexus={handleSelectNexus}
          onSelectMeridian={handleSelectMeridian}
          onSelectTroothhertz={handleSelectTroothhertz}
          onSelectStadium={handleSelectStadium}
          onSelectVeritas={handleSelectVeritas}
          onViewNexusAgents={handleViewNexusAgents}
          onEnterNexus={handleEnterNexus}
          onViewMeridianAgents={handleViewMeridianAgents}
          onEnterMeridian={handleEnterMeridian}
          onViewTroothhertzAgents={handleViewTroothhertzAgents}
          onEnterTroothhertz={handleEnterTroothhertz}
          onEnterStadium={handleEnterStadium}
          onAgentClick={handleAgentClick}
          wavingAgentId={wavingAgentId}
          onMoveNexus={handleMoveNexus}
          onMoveMeridian={handleMoveMeridian}
          onMoveTroothhertz={handleMoveTroothhertz}
          onMoveStadium={handleMoveStadium}
          onMoveVeritas={handleMoveVeritas}
          cameraState={cameraState}
          buildingTarget={buildingTarget}
          selectedAirportPart={selectedAirportPart}
          selectedAirportKey={selectedAirportKey}
          onSelectAirport={handleSelectAirport}
          onMoveAirport={handleMoveAirport}
          onEnterOffice={handleEnterOffice}
          insideOfficeKey={insideOfficeKey}
          onFocusAirport={handleFocusAirport}
          plainTarget={plainTarget}
          onEnterPlain={handleEnterPlain}
          onCameraArrived={handleCameraArrived}
          onCameraExited={handleCameraExited}
          nexusElevatorPadOpen={nexusElevatorPadOpen}
          meridianElevatorPadOpen={meridianElevatorPadOpen}
          troothhertzElevatorPadOpen={troothhertzElevatorPadOpen}
          troothhertzElevatorUnlocked={troothhertzElevatorUnlocked}
          onToggleNexusElevatorPad={() => setNexusElevatorPadOpen(v => !v)}
          onToggleMeridianElevatorPad={() => setMeridianElevatorPadOpen(v => !v)}
          onToggleTroothhertzElevatorPad={() => setTroothhertzElevatorPadOpen(v => !v)}
          onNexusFloorChange={(floor) => {
            setNexusElevatorFloor(floor);
            setNexusElevatorPadOpen(false);
            setTargetFloorY(nexusPos[1] + floor * 3.2);
          }}
          onMeridianFloorChange={(floor) => {
            setMeridianElevatorFloor(floor);
            setMeridianElevatorPadOpen(false);
            setTargetFloorY(meridianPos[1] + floor * 4.0);
          }}
          onTroothhertzFloorChange={(floor) => {
            setTroothhertzElevatorFloor(floor);
            setTroothhertzElevatorPadOpen(false);
            // Only set targetFloorY if player is NOT riding the elevator
            // When riding, FirstPersonControls handles Y position via elevatorState
            if (!troothhertzElevatorState?.playerInside) {
              setTargetFloorY(troothhertzPos[1] + floor * 4.2);
            }
          }}
          insideBuilding={insideBuilding}
          targetFloorY={targetFloorY}
          freeLook={freeLook}
          onFreeLookChange={setFreeLook}
          onHoverAgent={setHoveredAgent}
          onTroothhertzAgentChat={handleTroothhertzAgentChat}
          onTroothhertzElevatorAccessDenied={handleTroothhertzElevatorAccessDenied}
          onTroothhertzElevatorCallWhileLocked={handleTroothhertzElevatorCallWhileLocked}
          troothhertzElevatorState={troothhertzElevatorState}
          onTroothhertzElevatorStateChange={setTroothhertzElevatorState}
          playerNearTroothhertzElevator={playerNearTroothhertzElevator}
          onPlayerNearTroothhertzElevatorChange={setPlayerNearTroothhertzElevator}
          collisionBoxes={
            insideBuilding === "troothhertz" 
              ? getTroothhertzCollisionBoxes(troothhertzPos, troothhertzElevatorFloor)
              : insideBuilding === "nexus"
              ? getNexusCollisionBoxes(nexusPos, nexusElevatorFloor)
              : insideBuilding === "meridian"
              ? getMeridianCollisionBoxes(meridianPos, meridianElevatorFloor)
              : []
          }
          snapToPosition={snapToPosition}
          onSnapComplete={() => setSnapToPosition(null)}
          touchInput={touchInput}
          presenceView={presenceView}
          eventIdentity={eventConnection?presenceView.identity:undefined}
          worldFirstPerson={worldFirstPerson}
          thirdPerson={thirdPerson}
          worldFreeLook={worldFreeLook}
          onWorldFreeLookChange={setWorldFreeLook}
        />
      </Canvas>

      {readOnly&&!portalComplete&&!admission&&!layoutError?(
        <TrooPortal
          overlay
          message={
            portalAssets.active
              ?"Transporting through Troo Portal…"
              :portalArrival==="arriving"
                ?"Arriving at your destination…"
                :"Preparing Troo Town…"
          }
          detail={
            portalAssets.active&&portalAssets.total>0
              ?portalAssets.loaded+" / "+portalAssets.total+" tracked assets"
              :"Waiting for destination readiness"
          }
          progress={
            portalAssets.active&&portalAssets.total>0
              ?Math.min(100,Math.max(0,Math.round(portalAssets.progress)))
              :undefined
          }
        />
      ):<TownLoadingBar/>}
      {/* Dashboard Button */}
      <a
        href="/dashboard"
        style={{
          position: "absolute",
          top: 18,
          left: 18,
          background: "linear-gradient(135deg, rgba(10,20,40,0.9), rgba(20,40,80,0.9))",
          backdropFilter: "blur(8px)",
          border: "1px solid rgba(42,111,189,0.5)",
          borderRadius: 10,
          padding: "10px 18px",
          color: "#a0d4ff",
          fontFamily: "system-ui, sans-serif",
          fontSize: 13,
          fontWeight: 700,
          cursor: "pointer",
          boxShadow: "0 4px 20px rgba(0,0,0,0.4)",
          textDecoration: "none",
          display: "flex",
          alignItems: "center",
          gap: 8,
          zIndex: 10,
          transition: "all 0.2s ease",
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.background = "linear-gradient(135deg, rgba(20,40,80,0.95), rgba(42,80,140,0.95))";
          e.currentTarget.style.borderColor = "rgba(42,111,189,0.8)";
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.background = "linear-gradient(135deg, rgba(10,20,40,0.9), rgba(20,40,80,0.9))";
          e.currentTarget.style.borderColor = "rgba(42,111,189,0.5)";
        }}
      >
        <span style={{ fontSize: 16 }}>📊</span>
        Dashboard
      </a>

      {readOnly&&modelError&&<p role="alert" style={{position:"fixed",top:100,left:20,zIndex:250,background:"#07192c",padding:15,color:"white"}}>{modelError}</p>}
      {admission&&<StadiumAdmission event={admission} operator={!!presenceView.profile?.admin} onAdmitted={enterStadiumCamera} onRoomReady={(room,credentials)=>setEventConnection({room,credentials})} onRoomEnded={()=>{setEventConnection(null);setAdmission(null);handleExitBuilding();}} onClose={()=>{setEventConnection(null);setAdmission(null);if(insideBuilding==='stadium')handleExitBuilding();}}/>}
      {!readOnly&&isEditorMode&&selectedAirportKey&&imports.some(p=>p.elementKey===selectedAirportKey)&&<button type="button" aria-label="Delete selected building" onClick={handleDeleteImport} style={{position:"absolute",left:"50%",bottom:100,transform:"translateX(-50%)",zIndex:40,background:"#8b2535",color:"white",border:"1px solid #e3a0aa",borderRadius:8,padding:"10px 16px",cursor:"pointer"}}>Delete selected building</button>}
      {/* World Management Sidebar */}
      {!readOnly&&<WorldManagementUI managementPanel={<>{!readOnly&&<details aria-label="Town presentation settings" className="town-command-section">
        <summary style={{cursor:"pointer",fontWeight:700,fontSize:13}}>Town presentation</summary><p>Saved revision {revision}. Switches take effect for visitors after Save World Layout.</p>
        <details><summary>Neon Bullet Express</summary>{([{key:'railWidth',label:'Route half-width',min:170,max:195,def:190},{key:'railLength',label:'Route half-length',min:170,max:195,def:190},{key:'railX',label:'East/west offset',min:-40,max:40,def:0},{key:'railZ',label:'North/south offset',min:-40,max:40,def:0},{key:'railSpeed',label:'Train speed',min:0,max:40,def:18}] as const).map(s=><label key={s.key} style={{display:'block'}}>{s.label}: {ambient[s.key]??s.def}<input aria-label={s.label} style={{width:'100%'}} type="range" min={s.min} max={s.max} value={ambient[s.key]??s.def} onPointerDown={()=>saveToHistory()} onChange={e=>setAmbient(v=>({...v,[s.key]:Number(e.target.value)}))}/></label>)}</details><label style={{display:'block'}}>Fog density {ambient.fogDensity??35}%<input aria-label="Fog density" style={{width:'100%'}} type="range" min={0} max={100} value={ambient.fogDensity??35} onPointerDown={()=>saveToHistory()} onChange={e=>setAmbient(v=>({...v,fogDensity:Number(e.target.value)}))}/></label><label><input type="checkbox" checked={ambient.sidewalks} onChange={e=>{saveToHistory();setAmbient(v=>({...v,sidewalks:e.target.checked,enabled:e.target.checked&&v.enabled}))}}/> Sidewalks alongside streets</label><br/>
        <label><input type="checkbox" disabled={!ambient.sidewalks} checked={ambient.enabled} onChange={e=>{saveToHistory();setAmbient(v=>({...v,enabled:e.target.checked}))}}/> Ambient pedestrians and gathering groups</label>
        <details><summary>Building visibility, size and rotation</summary><p>Review the interior walk-through after changing an exterior size.</p>{Object.entries(presentation).map(([id,b])=><fieldset key={id}><legend>{id}</legend><label><input type="checkbox" checked={b.visible} onChange={e=>{saveToHistory();setPresentation(v=>({...v,[id]:{...v[id as BuildingId],visible:e.target.checked}}))}}/> Visible</label><label> Scale <input type="number" min="0.05" max="20" step="0.05" value={id==='stadium-elyseum'?stadiumScale:b.scale} onChange={e=>{const n=Number(e.target.value);if(!Number.isFinite(n)||n<.05||n>20)return;saveToHistory();if(id==='stadium-elyseum')setStadiumScale(n);else setPresentation(v=>({...v,[id]:{...v[id as BuildingId],scale:n}}))}}/></label><label> Rotation ° <input type="number" value={Math.round(b.rotationY*180/Math.PI)} onChange={e=>{const n=Number(e.target.value);if(Number.isFinite(n)&&Math.abs(n)<=3600){saveToHistory();setPresentation(v=>({...v,[id]:{...v[id as BuildingId],rotationY:n*Math.PI/180}}))}}}/></label></fieldset>)}</details>
        {isEditorMode&&imports.filter(isAirport).map(airport=><details key={airport.elementKey}><summary>Airport flight routes</summary><AirportRoutesEditor destinations={airport.destinations??[]} onChange={destinations=>{saveToHistory();setImports(rows=>rows.map(row=>row.elementKey===airport.elementKey?{...row,destinations}:row));}}/></details>)}
        <details><summary>Additional saved buildings</summary>
          <label>Existing model URL <input value={newModelUrl} onChange={e=>setNewModelUrl(e.target.value)} placeholder="/models/…/building.glb"/></label>
          <button type="button" onClick={()=>{try{const url=modelUrl(newModelUrl),key='building-'+crypto.randomUUID().slice(0,8);saveToHistory();setImports(v=>[...v,{elementKey:key,glbUrl:url,position:oasisPreview&&activeTier==='oasis'?[0,OASIS_HEIGHT+0.23,0]:[...INTERSECTION_SPAWN],scale:1,rotationY:0}]);setIsEditorMode(true);handleSelectAirport(key);setSnapToPosition(oasisPreview&&activeTier==='oasis'?[0,OASIS_HEIGHT+0.23,0]:[...INTERSECTION_SPAWN]);setNewModelUrl('');setModelError('');}catch(error){setModelError(error instanceof Error?error.message:'Invalid model URL')}}}>Add model to town</button>
          {modelError&&<p role="alert">{modelError}</p>}
          {imports.map((model,index)=><fieldset key={model.elementKey}><legend>{importedBuildingName(model)}</legend>{!model.glbUrl.startsWith("procedural:")&&!isAirport(model)&&<div><strong>Town exterior colors</strong><label>Business sign<input maxLength={80} value={model.businessSign??''} onChange={e=>{const businessSign=e.target.value;setImports(v=>v.map(p=>p.elementKey===model.elementKey?{...p,businessSign}:p))}}/></label>{(["wall","trim"] as const).map(part=><label key={part}>{part}<input type="color" value={model.exterior?.[part]??(part==="wall"?"#a1a1aa":"#243342")} onChange={e=>{const value=e.target.value;saveToHistory();setImports(v=>v.map(p=>p.elementKey===model.elementKey?{...p,exterior:{wall:p.exterior?.wall??"#a1a1aa",trim:p.exterior?.trim??"#243342",[part]:value}}:p))}}/></label>)}<button type="button" onClick={()=>{saveToHistory();setImports(v=>v.map(p=>p.elementKey===model.elementKey?{...p,exterior:undefined}:p))}}>Restore original materials</button><details><summary>Architectural lighting</summary>{(()=>{const profile=model.lighting??{enabled:true,theme:'cyan' as const,pipe:75,glass:60};const update=(patch:Partial<typeof profile>)=>{saveToHistory();setImports(v=>v.map(p=>p.elementKey===model.elementKey?{...p,lighting:{...profile,...patch}}:p))};return <><label><input type="checkbox" checked={profile.enabled} onChange={e=>update({enabled:e.target.checked})}/> TROO-TOWN lighting</label><label>Color profile<select value={profile.theme} onChange={e=>update({theme:e.target.value as typeof profile.theme})}><option value="cobalt">Electric cobalt</option><option value="cyan">Ice-blue cyan</option><option value="violet">Neon violet</option><option value="neutral">Neutral white</option></select></label><label>Neon intensity {profile.pipe}%<input type="range" min={0} max={100} value={profile.pipe} onChange={e=>update({pipe:Number(e.target.value)})}/></label><label>Window illumination {profile.glass}%<input type="range" min={0} max={100} value={profile.glass} onChange={e=>update({glass:Number(e.target.value)})}/></label><button type="button" onClick={()=>{saveToHistory();setImports(v=>v.map(p=>p.elementKey===model.elementKey?{...p,lighting:undefined}:p))}}>Reset automatic lighting</button></>})()}</details><small>Changes apply only to this town placement. Save World Layout to publish.</small></div>}{model.glbUrl==='procedural:for-rent-sign'&&<label style={{display:'block',padding:8,background:'#12243b',color:'#fff'}}>Linked property building ID <input aria-label="Linked property building ID" type="text" maxLength={128} placeholder="Building element key" value={model.propertyBuildingId??''} onChange={e=>{const value=e.target.value;setImports(v=>v.map((p,i)=>i===index?{...p,propertyBuildingId:value||undefined}:p))}} style={{display:'block',width:'100%',background:'#1d344e',color:'#fff',border:'1px solid #6b8ba9',padding:6}}/><small>Use the building's exact element key from the world layout. Save World Layout to publish this link.</small></label>}{isAirport(model)&&<p>Source runway: 600 metres. Use Save → Airport parts for independent sizes and the NPC scale preset. Save World Layout to publish.</p>}{(['X','Y','Z'] as const).map((axis,n)=><label key={axis}>{axis}<input type="number" value={model.position[n]} onChange={e=>{const value=Number(e.target.value);if(Number.isFinite(value)&&Math.abs(value)<=1000)setImports(v=>v.map((p,i)=>i===index?{...p,position:p.position.map((x,j)=>j===n?value:x) as [number,number,number]}:p))}}/></label>)}
          <label>Scale<input type="number" min="0.05" max="20" step="0.05" value={model.scale} onChange={e=>{const value=Number(e.target.value);if(Number.isFinite(value)&&value>=.05&&value<=20)setImports(v=>v.map((p,i)=>i===index?{...p,scale:value}:p))}}/></label>
          <label>Rotation °<input type="number" value={Math.round(model.rotationY*180/Math.PI)} onChange={e=>{const value=Number(e.target.value);if(Number.isFinite(value)&&Math.abs(value)<=3600)setImports(v=>v.map((p,i)=>i===index?{...p,rotationY:value*Math.PI/180}:p))}}/></label>
          <button type="button" onClick={()=>{saveToHistory();setImports(v=>v.filter((_,i)=>i!==index))}}>Remove this building</button></fieldset>)}
          <p>Uses models already hosted on the site or supported IPFS gateways. New file hosting is separate.</p>
        </details>
        <p>Ambient figures are visual extras. They do not chat, use AI services or replace your interactive agents.</p>
        <a href="/troo-town" target="_blank" rel="noopener noreferrer">Open public town ↗</a>
      </details>}{(!readOnly||oasisPreview) && <details className="town-command-section"><summary>Worlds &amp; terrain transport</summary>
        {!readOnly&&<label style={{display:"grid",gap:5,fontSize:12}}>Terrain style<select value={oasisPreview?"oasis":"square"} onChange={e=>{setOasisPreview(e.target.value==="oasis");setActiveTier("metropolis");setCameraState("world");setWorldFirstPerson(false);}}><option value="square">Square Terrain</option><option value="oasis">Circular Oasis</option></select></label>}
        {oasisPreview&&<><details>
          <summary style={{cursor:"pointer",fontWeight:700,padding:"8px 12px",borderRadius:999,background:"#075e75"}}>⇅ Transport</summary>
          <div style={{display:"grid",gap:6,marginTop:8}}>
            <button type="button" onClick={()=>transportTo("oasis")} style={{background:"#10465a",color:"white",padding:8,borderRadius:8}}>↑ Go to Oasis</button>
            <button type="button" onClick={()=>transportTo("metropolis")} style={{background:"#10465a",color:"white",padding:8,borderRadius:8}}>↓ Go to Metropolis</button>
          </div>
        </details>
        <details style={{marginTop:6}}>
          <summary style={{cursor:"pointer",fontSize:12,color:"#b8eaff"}}>Orbit level · {activeTier==="oasis"?"Oasis":"Metropolis"}</summary>
          <div style={{display:"flex",gap:5,marginTop:6}}>
            <button type="button" onClick={()=>setActiveTier("metropolis")} style={{color:"white",background:"#173047",padding:6,borderRadius:6}}>Metropolis</button>
            <button type="button" onClick={()=>setActiveTier("oasis")} style={{color:"white",background:"#173047",padding:6,borderRadius:6}}>Oasis</button>
          </div>
        </details>
        <button type="button" onClick={()=>{setCameraState("world");setWorldFirstPerson(false);setSideViewRequest(n=>n+1)}} style={{display:"block",marginTop:8,color:"#d8faff",background:"#11475b",borderRadius:7,padding:"7px 10px",fontSize:12}}>View both levels · Side</button>
        </>}
      </details>}{isEditorMode&&<PropertyAgentAssignmentEditor worldId={currentWorldId} embedded/>}<details className="town-command-section"><summary>Rendering</summary><p>Direct WebGL · editor stability mode. Published town retains HDR bloom.</p></details></>}
        previewMode={previewMode}
        stadiumSettings={stadium}
        onStadiumSettingsChange={value=>{saveToHistory();setStadium(value);}}
        onOpenInterior={()=>{setIsEditorMode(true);setShowNexusPanel(false);setShowMeridianPanel(false);setShowTroothhertzPanel(false);}}
        interiorPanel={<><p style={{color:'#e0f4ff'}}>Selected building: <strong>{selectedInteriorName??'None'}</strong></p>{layoutReady?<BuildingInteriorEditor key={selectedInteriorKey??'none'} placement={selectedInteriorKey&&selectedInterior?{id:selectedInteriorKey,assetId:selectedInteriorKey,position:[0,0,0],rotation:[0,0,0],scale:[1,1,1],interior:selectedInterior.interior}:null} modelUrl={selectedInterior&&'glbUrl'in selectedInterior?selectedInterior.glbUrl:undefined} freePlacement={!(selectedInterior&&'glbUrl'in selectedInterior&&isOffice(selectedInterior))} saveHint="Changes belong to this building. Save World Layout to show them in Troo Town." onChange={changeInterior}/>:<p>Load the current saved world before editing.</p>}</>}
        onSaveSnapshot={saveSnapshot}
        saveReady={layoutReady}
        airportPlaced={imports.some(isAirport)}
        onStageMemberProperty={row=>{try{if(readOnly||!layoutReady||row.status!=="approved")throw Error("Approved property and loaded editor required");const key="member-"+row.propertyId;if(imports.some(p=>p.elementKey===key)){handleSelectAirport(key);setIsEditorMode(true);return;}if(imports.length>=100)throw Error("The town supports 100 imported models.");const url=modelUrl(row.modelUrl);const exterior=/^#[0-9a-fA-F]{6}$/.test(row.wall)&&/^#[0-9a-fA-F]{6}$/.test(row.trim)?{wall:row.wall,trim:row.trim}:undefined;saveToHistory();setImports(v=>v.some(p=>p.elementKey===key)?v:[...v,{elementKey:key,glbUrl:url,position:[...INTERSECTION_SPAWN] as [number,number,number],scale:1,rotationY:0,...(exterior?{exterior}:{}),businessSign:row.sign.slice(0,80)}]);setIsEditorMode(true);handleSelectAirport(key);setModelError("");}catch(e){setModelError(e instanceof Error?e.message:"Unable to stage property");}}}
        onPlaceGlbAsset={key=>{const asset=STOREFRONTS.find(a=>a.key===key),terrainAsset=TERRAIN_LIBRARY_ASSETS.find(a=>a.key===key);if(key!==AIRPORT.key&&!asset&&!terrainAsset)return;try{if(imports.length>=100)throw new Error('The town supports 100 imported models.');const next=key===AIRPORT.key?placeAirport(imports):terrainAsset?placeTerrainLibraryAsset(imports,key,crypto.randomUUID().slice(0,8)):[...imports,{elementKey:asset!.key+'-'+crypto.randomUUID().slice(0,8),glbUrl:asset!.modelUrl,position:[...INTERSECTION_SPAWN] as [number,number,number],scale:1,rotationY:0}];if(next===imports)return;if(oasisPreview&&activeTier==="oasis"){const last=next[next.length-1];if(isAirport(last))throw new Error("Airport placement is restricted to Metropolis.");next[next.length-1]={...last,position:[0,OASIS_HEIGHT+0.23,0]};}saveToHistory();setImports(next);setIsEditorMode(true);handleSelectAirport(next[next.length-1].elementKey);setSnapToPosition([...next[next.length-1].position]);setModelError('');}catch(error){setModelError(error instanceof Error?error.message:'Unable to place asset');}}}
        isEditorMode={isEditorMode}
        onToggleEditor={() => {setWorldFirstPerson(false);setWorldFreeLook(false);setIsEditorMode(e => !e);}}
        currentWorldId={currentWorldId}
        onWorldChange={id=>{if(id==="default")window.location.assign("/modeling");}}
        nexusPosition={nexusPos}
        meridianPosition={meridianPos}
        troothhertzPosition={troothhertzPos}
        stadiumPosition={stadiumPos}
        stadiumScale={stadiumScale}
        onStadiumScaleChange={value=>{saveToHistory();setStadiumScale(value);}}
        veritasScale={presentation['veritas-school'].scale}
        onVeritasScaleChange={value=>{saveToHistory();setPresentation(rows=>({...rows,'veritas-school':{...rows['veritas-school'],scale:value}}));}}
        selectedAirportPart={{key:selectedAirportKey??'',part:selectedAirportPart}}
        onAirportFocus={handleFocusAirport}
        onAirportPartSelect={handleSelectAirport}
        onAirportPartsChange={(key,parts)=>{saveToHistory();setImports(rows=>rows.map(p=>p.elementKey===key?{...p,airportParts:parts}:p));handleSelectAirport(key,selectedAirportPart);}}
        onTransitSettingsChange={(key,transit)=>{saveToHistory();setImports(rows=>rows.map(p=>p.elementKey===key?{...p,transit}:p));}}
        airportModels={imports}
        onAirportScaleChange={(key,value)=>{saveToHistory();setImports(rows=>rows.map(row=>row.elementKey===key?{...row,scale:value}:row));}}
        veritasPosition={veritasPos}
        trees={trees}
        placedObjects={placedObjects}
        onPlaceObject={handlePlaceObject}
        canUndo={undoHistory.length > 0}
        canRedo={redoHistory.length > 0}
        onUndo={undo}
        onRedo={redo}
        snapToGrid={snapToGrid}
        onSnapToGridChange={setSnapToGrid}
        gridSize={gridSize}
        onGridSizeChange={setGridSize}
      />}

      <TownVoicePanel value={presenceView} active={!isEditorMode} readinessOnly={!((worldFirstPerson&&cameraState==="world")||cameraState==="inside")}/>
      <TouchWalkControls input={touchInput} active={(!eventConnection||!presenceLocked(presenceView.identity))&&!isEditorMode&&((worldFirstPerson&&cameraState==="world")||cameraState==="inside")}/>
      {readOnly&&oasisPreview&&<div style={{position:"absolute",left:14,top:128,zIndex:90,background:"#081a2de8",border:"1px solid #13d9f5",borderRadius:12,padding:8,color:"#fff",maxWidth:225}}>
        {!readOnly&&<label style={{display:"grid",gap:5,fontSize:12}}>Terrain style<select value={oasisPreview?"oasis":"square"} onChange={e=>{setOasisPreview(e.target.value==="oasis");setActiveTier("metropolis");setCameraState("world");setWorldFirstPerson(false);}}><option value="square">Square Terrain</option><option value="oasis">Circular Oasis</option></select></label>}
        {oasisPreview&&<><details>
          <summary style={{cursor:"pointer",fontWeight:700,padding:"8px 12px",borderRadius:999,background:"#075e75"}}>⇅ Transport</summary>
          <div style={{display:"grid",gap:6,marginTop:8}}>
            <button type="button" onClick={()=>transportTo("oasis")} style={{background:"#10465a",color:"white",padding:8,borderRadius:8}}>↑ Go to Oasis</button>
            <button type="button" onClick={()=>transportTo("metropolis")} style={{background:"#10465a",color:"white",padding:8,borderRadius:8}}>↓ Go to Metropolis</button>
          </div>
        </details>
        <details style={{marginTop:6}}>
          <summary style={{cursor:"pointer",fontSize:12,color:"#b8eaff"}}>Orbit level · {activeTier==="oasis"?"Oasis":"Metropolis"}</summary>
          <div style={{display:"flex",gap:5,marginTop:6}}>
            <button type="button" onClick={()=>setActiveTier("metropolis")} style={{color:"white",background:"#173047",padding:6,borderRadius:6}}>Metropolis</button>
            <button type="button" onClick={()=>setActiveTier("oasis")} style={{color:"white",background:"#173047",padding:6,borderRadius:6}}>Oasis</button>
          </div>
        </details>
        <button type="button" onClick={()=>{setCameraState("world");setWorldFirstPerson(false);setSideViewRequest(n=>n+1)}} style={{display:"block",marginTop:8,color:"#d8faff",background:"#11475b",borderRadius:7,padding:"7px 10px",fontSize:12}}>View both levels · Side</button>
        </>}
      </div>}
      {!isEditorMode && <PropertyListings worldId={currentWorldId} />}
      {/* HUD overlays */}
      <div style={{ position: "absolute", inset: 0, pointerEvents: "none", zIndex: 5 }}>
        {/* Stats badge */}
        <div style={{
          position: "absolute", top: 18, right: 18,
          background: "rgba(10,20,40,0.75)", backdropFilter: "blur(6px)",
          border: "1px solid rgba(255,255,255,0.12)", borderRadius: 8,
          padding: "6px 14px", color: "rgba(255,255,255,0.85)",
          fontFamily: "system-ui, sans-serif", fontSize: 12,
        }}>
          🌲 {trees.length} · 🏢 Nexus · 🏙️ Meridian · 🏫 Veritas · 📦 {placedObjects.length}
        </div>

        {/* Camera selection stays available inside buildings; walking controls are shared. */}
        {!isEditorMode&&(cameraState==="world"||cameraState==="inside")&&!presenceLocked(eventConnection?presenceView.identity:undefined)&&(
          <div style={{position:"absolute",top:cameraState==="inside"?78:60,right:18,pointerEvents:"auto",display:"flex",gap:6,alignItems:"center"}}>
            <select
              aria-label="Camera view"
              value={cameraState==="world"&&!worldFirstPerson?"orbit":thirdPerson?"third":"first"}
              onChange={e=>{
                const mode=e.target.value;
                if(cameraState==="world"){
                  setWorldFirstPerson(mode!=="orbit");
                  if(mode==="orbit")setWorldFreeLook(false);
                }
                if(mode!=="orbit")setThirdPerson(mode==="third");
              }}
              style={{background:"rgba(10,20,40,0.88)",backdropFilter:"blur(8px)",border:"1px solid rgba(90,159,212,0.7)",borderRadius:8,padding:"8px 10px",color:"#d8edff",fontFamily:"system-ui, sans-serif",fontSize:12,fontWeight:600,cursor:"pointer"}}
            >
              {cameraState==="world"&&<option value="orbit">Orbit View</option>}
              <option value="first">First Person</option>
              <option value="third">Third Person</option>
            </select>
            {cameraState==="world"&&worldFirstPerson&&<button type="button" aria-pressed={worldFreeLook} onClick={()=>setWorldFreeLook(v=>!v)} style={{background:"rgba(10,20,40,0.88)",border:"1px solid rgba(90,159,212,0.7)",borderRadius:8,padding:"8px 10px",color:"#d8edff",fontSize:12,fontWeight:600,cursor:"pointer"}}>{worldFreeLook?"Free Look ON":"Free Look"}</button>}
          </div>
        )}

        {/* Fly-in progress overlay */}
        {(cameraState === "flying-in" || cameraState === "flying-out") && (
          <div style={{
            position: "absolute", inset: 0,
            display: "flex", alignItems: "center", justifyContent: "center",
            pointerEvents: "none",
          }}>
            {cameraState === "flying-in" && insideBuilding === "stadium" ? (
              <div style={{
                position: "absolute", inset: 0, background: "#000", display: "flex", flexDirection: "column",
                alignItems: "center", justifyContent: "center", gap: 16,
              }}>
                <h1 style={{
                  fontFamily: "system-ui, sans-serif", fontSize: 48, fontWeight: 900, letterSpacing: 4,
                  color: "#00E5FF", textShadow: "0 0 40px #00E5FF, 0 0 80px #00CCFF",
                  margin: 0,
                }}>
                  TROO STADIUM
                </h1>
                <p style={{
                  fontFamily: "system-ui, sans-serif", fontSize: 14, fontWeight: 400, letterSpacing: 3,
                  color: "rgba(255,255,255,0.9)", margin: 0,
                }}>
                  AI CONSULTING VENUE  ·  CAPACITY 424
                </p>
                <div style={{ marginTop: 24, color: "rgba(0,229,255,0.6)", fontSize: 12 }}>Entering...</div>
              </div>
            ) : (
              <div style={{
                background: "rgba(5,12,28,0.72)", backdropFilter: "blur(12px)",
                border: "1px solid rgba(42,111,189,0.4)", borderRadius: 14,
                padding: "14px 32px", color: "#a0c8f0",
                fontFamily: "system-ui, sans-serif", fontSize: 14, fontWeight: 600,
                letterSpacing: 0.5, boxShadow: "0 8px 32px rgba(0,0,0,0.5)",
              }}>
                {cameraState === "flying-in" ? "✈ Entering building..." : "✈ Returning to world..."}
              </div>
            )}
          </div>
        )}

        {/* Interior HUD (visible when inside a building) */}
        {cameraState === "inside" && (
          <>
            <div style={{
              position: "absolute", top: 18, left: "50%", transform: "translateX(-50%)",
              display: "flex", alignItems: "center", gap: 10,
              pointerEvents: "auto",
            }}>
              <button
                onClick={handleExitBuilding}
                style={{
                  background: "linear-gradient(135deg, rgba(5,15,35,0.95), rgba(20,40,80,0.95))",
                  backdropFilter: "blur(10px)",
                  border: "1px solid rgba(42,111,189,0.6)",
                  borderRadius: 10, padding: "9px 20px",
                  color: "#a0d4ff", fontFamily: "system-ui, sans-serif",
                  fontSize: 13, fontWeight: 700, cursor: "pointer",
                  boxShadow: "0 4px 20px rgba(0,0,0,0.5)",
                  letterSpacing: 0.4,
                }}
              >
                ← Exit Building
              </button>

              <button
                onClick={() => setFreeLook(v => !v)}
                style={{
                  background: freeLook
                    ? "linear-gradient(135deg, rgba(42,111,189,0.9), rgba(20,60,120,0.9))"
                    : "linear-gradient(135deg, rgba(5,15,35,0.92), rgba(20,40,80,0.92))",
                  backdropFilter: "blur(10px)",
                  border: freeLook
                    ? "1px solid rgba(100,180,255,0.8)"
                    : "1px solid rgba(42,111,189,0.45)",
                  borderRadius: 10, padding: "9px 20px",
                  color: freeLook ? "#e0f0ff" : "#6a9fc8",
                  fontFamily: "system-ui, sans-serif",
                  fontSize: 13, fontWeight: 700, cursor: "pointer",
                  boxShadow: freeLook ? "0 0 14px rgba(42,111,189,0.5)" : "0 4px 20px rgba(0,0,0,0.5)",
                  letterSpacing: 0.4,
                  transition: "all 0.2s",
                }}
              >
                {freeLook ? "🔓 Free Look ON" : "🔒 Free Look"}
              </button>

              {insideBuilding !== "stadium" && insideBuilding !== "office" && (
                <button
                  onClick={() => {
                    if (insideBuilding === "nexus") setShowNexusPanel(v => !v);
                    if (insideBuilding === "meridian") setShowMeridianPanel(v => !v);
                    if (insideBuilding === "troothhertz") setShowTroothhertzPanel(v => !v);
                  }}
                  style={{
                    background: (insideBuilding === "nexus" ? showNexusPanel : insideBuilding === "meridian" ? showMeridianPanel : showTroothhertzPanel)
                      ? "linear-gradient(135deg, rgba(60,120,60,0.9), rgba(30,80,30,0.9))"
                      : "linear-gradient(135deg, rgba(5,15,35,0.92), rgba(20,40,80,0.92))",
                    backdropFilter: "blur(10px)",
                    border: (insideBuilding === "nexus" ? showNexusPanel : insideBuilding === "meridian" ? showMeridianPanel : showTroothhertzPanel)
                      ? "1px solid rgba(100,220,100,0.7)"
                      : "1px solid rgba(42,111,189,0.45)",
                    borderRadius: 10, padding: "9px 20px",
                    color: (insideBuilding === "nexus" ? showNexusPanel : insideBuilding === "meridian" ? showMeridianPanel : showTroothhertzPanel) ? "#c0ffc0" : "#6a9fc8",
                    fontFamily: "system-ui, sans-serif",
                    fontSize: 13, fontWeight: 700, cursor: "pointer",
                    boxShadow: "0 4px 20px rgba(0,0,0,0.5)",
                    letterSpacing: 0.4,
                    transition: "all 0.2s",
                  }}
                >
                  👥 Office Directory
                </button>
              )}
            </div>

            {/* Crosshair dot */}
            <div style={{
              position: "absolute",
              top: "50%", left: "50%",
              transform: "translate(-50%, -50%)",
              width: hoveredAgent ? 14 : 8,
              height: hoveredAgent ? 14 : 8,
              borderRadius: "50%",
              background: hoveredAgent ? "rgba(100,200,255,0.95)" : "rgba(255,255,255,0.75)",
              boxShadow: hoveredAgent
                ? "0 0 0 2px rgba(42,111,189,0.8), 0 0 12px rgba(100,200,255,0.6)"
                : "0 0 0 1.5px rgba(0,0,0,0.5)",
              pointerEvents: "none",
              transition: "all 0.12s ease",
              zIndex: 10,
            }} />

            {/* Agent hover tooltip */}
            {hoveredAgent && !chatActiveAgent && (
              <div style={{
                position: "absolute",
                top: "calc(50% + 22px)", left: "50%",
                transform: "translateX(-50%)",
                background: "rgba(5,15,40,0.94)",
                backdropFilter: "blur(12px)",
                border: "1px solid rgba(100,180,255,0.55)",
                borderRadius: 10,
                padding: "8px 18px",
                pointerEvents: "none",
                zIndex: 10,
                display: "flex", flexDirection: "column", alignItems: "center", gap: 2,
                boxShadow: "0 4px 24px rgba(0,0,0,0.55), 0 0 0 1px rgba(100,180,255,0.15)",
              }}>
                <span style={{
                  color: "#e0f2ff",
                  fontFamily: "system-ui, sans-serif",
                  fontSize: 14, fontWeight: 700,
                  letterSpacing: 0.3,
                }}>
                  {hoveredAgent.agentName}
                </span>
                <span style={{
                  color: "rgba(140,195,240,0.85)",
                  fontFamily: "system-ui, sans-serif",
                  fontSize: 11, fontWeight: 500,
                  letterSpacing: 0.2,
                }}>
                  {hoveredAgent.agentRole}
                </span>
                <span style={{
                  marginTop: 4,
                  color: "rgba(100,180,255,0.7)",
                  fontFamily: "system-ui, sans-serif",
                  fontSize: 10,
                }}>
                  Click to chat
                </span>
              </div>
            )}

          </>
        )}

        {/* Editor mode badge */}
        {isEditorMode && cameraState === "world" && (
          <div style={{
            position: "absolute", top: 18, left: "50%", transform: "translateX(-50%)",
            background: "rgba(255,221,68,0.12)", backdropFilter: "blur(6px)",
            border: "1px solid rgba(255,221,68,0.45)", borderRadius: 8,
            padding: "6px 16px", color: "#ffdd44",
            fontFamily: "system-ui, sans-serif", fontSize: 12, fontWeight: 700,
          }}>
            ✏️ EDITOR MODE — Drag buildings/trees/objects · Q/E rotate · Delete to remove
          </div>
        )}

        {isEditorMode&&rotationTarget&&rotationTarget.kind!=='object'&&<div style={{position:'absolute',bottom:80,left:12,maxWidth:'calc(100vw - 24px)',padding:10,background:'#08253def',border:'1px solid #65bfff',borderRadius:10,pointerEvents:'auto'}}><SelectionRotationControls label={String(rotationTarget.id)} onRotate={handleRotateObject}/></div>}
        {/* Object selection HUD */}
        {isEditorMode && selectedObject && (
          <div style={{
            position: "absolute", bottom: 28, left: "50%", transform: "translateX(-50%)",
            background: "rgba(10,20,40,0.9)", backdropFilter: "blur(10px)",
            border: "1px solid rgba(42,111,189,0.5)", borderRadius: 12,
            padding: "10px 20px", display: "flex", alignItems: "center", gap: 14,
            color: "#fff", fontFamily: "system-ui, sans-serif", fontSize: 13,
            boxShadow: "0 4px 24px rgba(0,0,0,0.5)", pointerEvents: "auto",
          }}>
            <span style={{ color: "#5a9fd4", fontWeight: 700 }}>
              📦 {selectedObject.type.charAt(0).toUpperCase() + selectedObject.type.slice(1)}
            </span>
            <span style={{ color: "#88aacc", fontSize: 11 }}>Drag · Q/E rotate</span>
            <button onClick={() => handleRotateObject(-Math.PI/8)} style={{ background: "rgba(42,111,189,0.2)", color: "#5a9fd4", border: "1px solid rgba(42,111,189,0.35)", borderRadius: 7, padding: "5px 10px", cursor: "pointer", fontSize: 13 }}>↺ Q</button>
            <button onClick={() => handleRotateObject(Math.PI/8)} style={{ background: "rgba(42,111,189,0.2)", color: "#5a9fd4", border: "1px solid rgba(42,111,189,0.35)", borderRadius: 7, padding: "5px 10px", cursor: "pointer", fontSize: 13 }}>↻ E</button>
            <button onClick={handleDeleteObject} style={{ background: "#c0392b", color: "#fff", border: "none", borderRadius: 7, padding: "5px 14px", cursor: "pointer", fontWeight: 700, fontSize: 13 }}>✕ Delete</button>
            <button onClick={() => setSelectedObjectId(null)} style={{ background: "rgba(255,255,255,0.07)", color: "#ccc", border: "1px solid rgba(255,255,255,0.14)", borderRadius: 7, padding: "5px 12px", cursor: "pointer", fontSize: 12 }}>Deselect</button>
          </div>
        )}

        {/* Tree selection HUD */}
        {isEditorMode && selectedTree && !selectedObject && (
          <div style={{
            position: "absolute", bottom: 28, left: "50%", transform: "translateX(-50%)",
            background: "rgba(10,30,10,0.88)", backdropFilter: "blur(10px)",
            border: "1px solid rgba(255,221,68,0.5)", borderRadius: 12,
            padding: "10px 20px", display: "flex", alignItems: "center", gap: 14,
            color: "#fff", fontFamily: "system-ui, sans-serif", fontSize: 13,
            boxShadow: "0 4px 24px rgba(0,0,0,0.5)", pointerEvents: "auto",
          }}>
            <span style={{ color: "#ffdd44", fontWeight: 700 }}>🌲 Tree #{selectedTree.id + 1}</span>
            <span style={{ color: "#aad4aa", fontSize: 11 }}>Drag to move</span>
            <button onClick={handleDeleteTree} style={{ background: "#c0392b", color: "#fff", border: "none", borderRadius: 7, padding: "5px 14px", cursor: "pointer", fontWeight: 700, fontSize: 13 }}>✕ Delete</button>
            <button onClick={() => setSelectedTreeId(null)} style={{ background: "rgba(255,255,255,0.07)", color: "#ccc", border: "1px solid rgba(255,255,255,0.14)", borderRadius: 7, padding: "5px 12px", cursor: "pointer", fontSize: 12 }}>Deselect</button>
          </div>
        )}

      </div>

      {/* Nexus agent panel */}
      {showNexusPanel && (
        <BuildingInfoPanel
          buildingName={BUILDING_CONFIG.name}
          worldId={currentWorldId}
          onClose={() => { setShowNexusPanel(false); setNexusSelected(false); }}
          onElevatorFloor={setNexusElevatorFloor}
        />
      )}

      {/* Meridian agent panel */}
      {showMeridianPanel && (
        <BuildingInfoPanel
          buildingName="Meridian Tower"
          worldId={currentWorldId}
          onClose={() => { setShowMeridianPanel(false); setMeridianSelected(false); }}
          onElevatorFloor={setMeridianElevatorFloor}
        />
      )}

      {/* Troothhertz agent panel */}
      {showTroothhertzPanel && (
        <TroothhertzInfoPanel
          onClose={() => { setShowTroothhertzPanel(false); setTroothhertzSelected(false); }}
          onAgentChat={(agent: TroothAgent) => {
            setShowTroothhertzPanel(false);
            const agentData: AgentData = {
              id: agent.id,
              name: agent.name,
              role: agent.role,
              floor: agent.floor,
              department: agent.department,
              greeting: agent.greeting,
              expertise: agent.id === "troothhertz-evaana"
                ? "Visitor screening, access control, executive scheduling, gatekeeper protocols"
                : "Company vision, strategic partnerships, business development, executive decisions",
              title: agent.role,
              avatarEmoji: agent.id === "troothhertz-evaana" ? "👩‍💼" : "👑",
              worldId: "green-terrain",
              buildingId: "troothhertz-tower",
            };
            setChatActiveAgent(agentData);
          }}
          currentFloor={troothhertzElevatorFloor}
          elevatorUnlocked={troothhertzElevatorUnlocked}
        />
      )}

      {visitorProperty&&<PropertyVisitorChat key={visitorProperty} propertyId={visitorProperty} onClose={()=>setVisitorProperty(null)}/>}
      {/* Agent chatbot */}
      {chatActiveAgent && (
        <AgentChatPanel
          agent={chatActiveAgent}
          worldId={currentWorldId}
          onClose={() => {
            setWavingAgentId(chatActiveAgent.id);
            setChatActiveAgent(null);
            setTimeout(() => setWavingAgentId(null), 3000);
          }}
          onElevatorAccessGranted={() => {
            if (chatActiveAgent.id === "troothhertz-evaana") {
              setTroothhertzElevatorUnlocked(true);
            }
          }}
        />
      )}

      {/* Elevator access denied notification */}
      {elevatorAccessDeniedMessage && (
        <div style={{
          position: "fixed",
          top: 100,
          left: "50%",
          transform: "translateX(-50%)",
          background: "rgba(139, 0, 0, 0.95)",
          border: "2px solid #ff4444",
          borderRadius: 12,
          padding: "16px 24px",
          color: "#fff",
          fontFamily: "system-ui, sans-serif",
          fontSize: 14,
          fontWeight: 600,
          boxShadow: "0 8px 32px rgba(0,0,0,0.5)",
          zIndex: 1000,
          textAlign: "center",
        }}>
          🔒 {elevatorAccessDeniedMessage}
        </div>
      )}
    </div>
  );
}


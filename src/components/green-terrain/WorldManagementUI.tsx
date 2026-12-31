"use client";

/**
 * WorldManagementUI.tsx
 * World management sidebar — integrates with Troo World placement APIs.
 *
 * Saves use `currentWorldId` from the parent (green-terrain page passes `green-terrain`) so
 * public `/troo-town` (which loads `?worldId=green-terrain`) shows the same layout as the editor.
 * The separate urban experience `/troo-world` uses `worldId=default` from the modeling pipeline.
 *
 * API shape:
 *   GET  /api/admin/troo-world/worlds          → { worlds: [...] }
 *   POST /api/admin/troo-world/worlds          → create world
 *   PUT  /api/admin/troo-world/placements      → save placements (body.worldId)
 *   GET  /api/troo-world/placements?worldId=X  → public placements
 *   GET  /api/troo-world/elements?worldId=X    → public elements
 */

import TransitRouteEditor from './TransitRouteEditor';
import {isTransitBus,type TransitSettings} from '@/lib/troo-world/transit-settings';
import {OBJECT_LIBRARY} from '@/lib/troo-world/shared-asset-library';
import MemberPropertyRequests, {type RequestRow} from "./MemberPropertyRequests";
import StadiumEventsEditor from './StadiumEventsEditor';
import type {StadiumSettings} from '@/lib/troo-world/stadium-events';
import AirportPartsEditor from './AirportPartsEditor';
import type {AirportPartId,AirportParts} from '@/lib/troo-world/airport-parts';
import ModelScaleControl from './ModelScaleControl';
import type {ImportedPlacement} from '@/lib/troo-world/airport';
import {importedBuildingName} from '@/lib/troo-world/office-building';
import {isAirport} from '@/lib/troo-world/airport';
import {STOREFRONT,LEVEL2_STORE,STOREFRONTS} from '@/lib/world-assets/storefront';
import {AIRPORT} from '@/lib/troo-world/airport';
import {TERRAIN_LIBRARY_ASSETS} from '@/lib/troo-world/terrain-library';
import { useState, useCallback, useEffect } from "react";
import type { WorldObjectType } from "./WorldObjects";

// ─── Types matching existing DB schema ───────────────────────────────────────
interface WorldRecord {
  id: string;
  name: string;
  slug: string;
  isDefault: boolean;
  isPublished: boolean;
}

interface PlacementRecord {
  id?: number;
  worldId: string;
  elementKey: string;
  glbUrl: string;
  posX: number;
  posY: number;
  posZ: number;
  scale: number;
  rotY: number;
}

// ─── Library item types ───────────────────────────────────────────────────────
type LibraryItemKind = "building" | "env-object" | "glb";

interface LibraryItem {
  key: string;
  label: string;
  icon: string;
  category: string;
  description: string;
  kind: LibraryItemKind;
  objectType?: WorldObjectType;
}




import {WorldWorkspaceSelector} from "./WorldWorkspaceSelector";

interface WorldManagementUIProps {
  verseEditorAvailable?:boolean;
  onSwitchVerse?:()=>void;
  managementPanel?:React.ReactNode;
  previewMode?:boolean;
  stadiumSettings?:StadiumSettings;
  onStadiumSettingsChange?:(value:StadiumSettings)=>void;
  onSaveSnapshot?:()=>Promise<void>;
  saveReady?:boolean;
  interiorPanel?:React.ReactNode;
  onOpenInterior?:()=>void;
  onPlaceGlbAsset?:(key:string)=>void;
  onStageMemberProperty?:(row:RequestRow)=>void;
  airportPlaced?:boolean;
  isEditorMode: boolean;
  onToggleEditor: () => void;
  currentWorldId: string;
  onWorldChange: (worldId: string) => void;
  nexusPosition: [number, number, number];
  meridianPosition: [number, number, number];
  troothhertzPosition: [number, number, number];
  stadiumPosition: [number, number, number];
  stadiumScale: number;
  onStadiumScaleChange: (scale: number) => void;
  veritasScale?:number;
  onVeritasScaleChange?:(scale:number)=>void;
  airportModels?:ImportedPlacement[];
  onTransitSettingsChange?:(key:string,value:TransitSettings)=>void;
  onAirportFocus?:(placement:ImportedPlacement)=>void;
  onAirportPartsChange?:(key:string,parts:AirportParts)=>void;
  selectedAirportPart?:{key:string;part:AirportPartId|"whole"};
  onAirportPartSelect?:(key:string,part:AirportPartId|"whole")=>void;
  onAirportScaleChange?:(key:string,scale:number)=>void;
  veritasPosition: [number, number, number];
  trees: Array<{ id: number; pos: [number, number, number]; scale: number }>;
  placedObjects: Array<{ id: string; type: WorldObjectType; position: [number, number, number]; rotation?: [number, number, number]; scale?:number }>;
  onPlaceObject: (type: WorldObjectType) => void;
  // Undo/Redo
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  // Snap to Grid
  snapToGrid: boolean;
  onSnapToGridChange: (enabled: boolean) => void;
  gridSize: number;
  onGridSizeChange: (size: number) => void;
  onPlainAdded?: () => void;
}

export default function WorldManagementUI({
  managementPanel,previewMode=false,stadiumSettings,onStadiumSettingsChange,
  interiorPanel,onOpenInterior,
  verseEditorAvailable=false,onSwitchVerse,onSaveSnapshot,saveReady=true,onPlaceGlbAsset,onStageMemberProperty,airportPlaced=false,
  isEditorMode,
  onToggleEditor,
  currentWorldId,
  onWorldChange,
  nexusPosition,
  meridianPosition,
  troothhertzPosition,
  stadiumPosition,
  stadiumScale,
  onStadiumScaleChange,veritasScale=1,onVeritasScaleChange,onTransitSettingsChange,airportModels=[],onAirportScaleChange,onAirportPartsChange,onAirportFocus,selectedAirportPart,onAirportPartSelect,
  veritasPosition,
  trees,
  placedObjects,
  onPlaceObject,
  canUndo,
  canRedo,
  onPlainAdded,
  onUndo,
  onRedo,
  snapToGrid,
  onSnapToGridChange,
  gridSize,
  onGridSizeChange,
}: WorldManagementUIProps) {
  const [isOpen, setIsOpen] = useState(true);
  const [listingNotice,setListingNotice]=useState("");
  const [listingBusy,setListingBusy]=useState(false);
  const [activeTab, setActiveTab] = useState<"worlds" | "library" | "events" | "interior" | "save">("worlds");
  const [hiddenKeys,setHiddenKeys]=useState<string[]>([]);
  const [visibilityReady,setVisibilityReady]=useState(false);
  useEffect(()=>{if(activeTab!=="library")return;let active=true;fetch("/api/world-assets/visibility",{cache:"no-store"}).then(async r=>{if(!r.ok)throw Error("Visibility settings unavailable");return r.json()}).then(d=>{if(active){setHiddenKeys(d.hidden??[]);setVisibilityReady(true)}}).catch(()=>{if(active)setVisibilityReady(false)});return()=>{active=false}},[activeTab]);
  async function toggleVisibility(key:string){setListingBusy(true);try{const hidden=!hiddenKeys.includes(key);const r=await fetch("/api/world-assets/visibility",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({key,hidden})});if(!r.ok)throw Error("Visibility update failed");setHiddenKeys(prev=>hidden?[...prev,key]:prev.filter(k=>k!==key));setListingNotice(hidden?"Hidden from World Explorer":"Restored to World Explorer");}catch(e){setListingNotice(e instanceof Error?e.message:"Visibility update failed")}finally{setListingBusy(false)}}
  type CatalogPrice = {id:string;name:string;status:string;tokenPrice:number};
  const [catalogPrices,setCatalogPrices]=useState<CatalogPrice[]>([]);
  const [catalogLoaded,setCatalogLoaded]=useState(false);
  const loadCatalogPrices=useCallback(async()=>{
    try{const res=await fetch('/api/admin/world-assets',{cache:'no-store',credentials:'same-origin'});if(!res.ok)throw new Error('Administrator catalog unavailable');const data=await res.json();setCatalogPrices(data.assets??[]);setCatalogLoaded(true);}
    catch(error){setCatalogLoaded(false);setListingNotice(error instanceof Error?error.message:'Catalog unavailable');}
  },[]);
  useEffect(()=>{if(activeTab==='library')void loadCatalogPrices();},[activeTab,loadCatalogPrices]);
  async function changeCatalogPrice(row:CatalogPrice){
    const input=window.prompt('New whole-number TROO price for '+row.name,String(row.tokenPrice));
    if(input===null)return;
    if(!/^\\d+$/.test(input.trim())||Number(input)>2147483647){setListingNotice('Enter a valid nonnegative whole TROO price.');return;}
    setListingBusy(true);
    try{const res=await fetch('/api/admin/world-assets',{method:'PATCH',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:row.id,tokenPrice:Number(input)})});const data=await res.json();if(!res.ok)throw new Error(data.error);setListingNotice('Price saved. Published assets reflect the new price when the World Explorer catalog is reopened.');await loadCatalogPrices();}
    catch(error){setListingNotice(error instanceof Error?error.message:'Price update failed');}finally{setListingBusy(false);}
  }
  const [worlds, setWorlds] = useState<WorldRecord[]>([
    { id: "default", name: "Troo World", slug: "troo-world", isDefault: true, isPublished: true },
    { id: "green-terrain", name: "Green Terrain World", slug: "green-terrain", isDefault: false, isPublished: false },
  ]);
  const [isSaving, setIsSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState<"idle" | "success" | "error">("idle");
  const [saveErrorMessage, setSaveErrorMessage] = useState<string>("");
  const [newWorldName, setNewWorldName] = useState("");
  const [isCreating, setIsCreating] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [assetSearch,setAssetSearch]=useState("");
  const [pricingOpen,setPricingOpen]=useState(false);
  const [requestsOpen,setRequestsOpen]=useState(false);
  const [expandedAssets,setExpandedAssets]=useState<Record<string,boolean>>({});
  const [layoutDetailsOpen,setLayoutDetailsOpen]=useState(false);
  const [plains, setPlains] = useState<Array<{ id: number; label: string; posX: number; posY: number; posZ: number }>>([]);
  const [showConnectPlainModal, setShowConnectPlainModal] = useState(false);
  const [newPlainName, setNewPlainName] = useState("");
  const [newPlainPos, setNewPlainPos] = useState<"north" | "south" | "east" | "west">("north");
  const [isAddingPlain, setIsAddingPlain] = useState(false);

  const DEFAULT_CARDINAL_PLAINS = [
    { id: -1, label: "TROO NORTH", posX: 0, posY: 0, posZ: -95 },
    { id: -2, label: "TROO SOUTH", posX: 0, posY: 0, posZ: 95 },
    { id: -3, label: "TROO EAST", posX: 95, posY: 0, posZ: 0 },
    { id: -4, label: "TROO WEST", posX: -95, posY: 0, posZ: 0 },
  ];

  useEffect(() => {
    const wid = currentWorldId.trim() || "green-terrain";
    fetch("/api/admin/troo-world/elements?worldId=" + encodeURIComponent(wid), { credentials: "include" })
      .then((r) => r.json())
      .then((data) => {
        const list = (data.elements || []).filter((e: { type: string }) => e.type === "plain");
        const dbPlains = list.map((e: { id: number; label?: string; posX: number; posY: number; posZ: number }) => ({
          id: e.id,
          label: e.label || `Plain ${e.id}`,
          posX: e.posX,
          posY: e.posY,
          posZ: e.posZ,
        }));
        const cardinalLabels = new Set(DEFAULT_CARDINAL_PLAINS.map((p) => p.label));
        const hasCardinal = dbPlains.some((p:{label:string}) => cardinalLabels.has(p.label));
        const merged = hasCardinal ? dbPlains : [...DEFAULT_CARDINAL_PLAINS, ...dbPlains];
        setPlains(merged);
      })
      .catch(() => setPlains(DEFAULT_CARDINAL_PLAINS));
  }, [showConnectPlainModal, currentWorldId]);

  const handleConnectPlain = useCallback(async () => {
    if (!newPlainName.trim()) return;
    setIsAddingPlain(true);
    const posMap = { north: [0, 0, -95], south: [0, 0, 95], east: [95, 0, 0], west: [-95, 0, 0] } as const;
    const [posX, posY, posZ] = posMap[newPlainPos];
    const wid = currentWorldId.trim() || "green-terrain";
    try {
      const res = await fetch("/api/admin/troo-world/elements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          worldId: wid,
          type: "plain",
          posX,
          posY,
          posZ,
          label: newPlainName.trim(),
        }),
      });
      if (res.ok) {
        setShowConnectPlainModal(false);
        setNewPlainName("");
        setTimeout(() => {
          fetch("/api/admin/troo-world/elements?worldId=" + encodeURIComponent(wid), { credentials: "include" })
            .then((r) => r.json())
            .then((data) => {
              const list = (data.elements || []).filter((e: { type: string }) => e.type === "plain");
              setPlains(list.map((e: { id: number; label?: string; posX: number; posY: number; posZ: number }) => ({
                id: e.id,
                label: e.label || `Plain ${e.id}`,
                posX: e.posX,
                posY: e.posY,
                posZ: e.posZ,
              })));
            });
        }, 300);
        onPlainAdded?.();
      }
    } finally {
      setIsAddingPlain(false);
    }
  }, [newPlainName, newPlainPos, onPlainAdded, currentWorldId]);

  const categories = ["All", ...Array.from(new Set(OBJECT_LIBRARY.map(o => o.category)))];
  const filteredLibrary = OBJECT_LIBRARY.filter(o => (selectedCategory === "All" || o.category === selectedCategory) && `${o.label} ${o.description} ${o.category}`.toLowerCase().includes(assetSearch.trim().toLowerCase()));

  const handleSaveWorld = useCallback(async () => {
    setIsSaving(true);
    setSaveStatus("idle");
    setSaveErrorMessage("");
    if(onSaveSnapshot){
      try{await onSaveSnapshot();setSaveStatus("success");}
      catch(error){setSaveStatus("error");setSaveErrorMessage(error instanceof Error?error.message:"World was not saved");}
      finally{setIsSaving(false);}
      return;
    }
    try {
      const targetWorldId = currentWorldId.trim() || "green-terrain";

      const placements: PlacementRecord[] = [
        {
          worldId: targetWorldId,
          elementKey: "nexus-tower",
          glbUrl: "procedural:vertex",
          posX: nexusPosition[0],
          posY: nexusPosition[1],
          posZ: nexusPosition[2],
          scale: 1,
          rotY: 0,
        },
        {
          worldId: targetWorldId,
          elementKey: "meridian-tower",
          glbUrl: "/models/meridian-tower/meridian_tower.glb",
          posX: meridianPosition[0],
          posY: meridianPosition[1],
          posZ: meridianPosition[2],
          scale: 1,
          rotY: 0,
        },
        {
          worldId: targetWorldId,
          elementKey: "troothhertz-tower",
          glbUrl: "procedural:troothhertz",
          posX: troothhertzPosition[0],
          posY: troothhertzPosition[1],
          posZ: troothhertzPosition[2],
          scale: 1,
          rotY: 0,
        },
        {
          worldId: targetWorldId,
          elementKey: "stadium-elyseum",
          glbUrl: "/models/world-assets/stadium-elyseum.glb",
          posX: stadiumPosition[0],
          posY: stadiumPosition[1],
          posZ: stadiumPosition[2],
          scale: stadiumScale,
          rotY: 0,
        },
        {
          worldId: targetWorldId,
          elementKey: "veritas-school",
          glbUrl: "procedural:veritas",
          posX: veritasPosition[0],
          posY: veritasPosition[1],
          posZ: veritasPosition[2],
          scale: 1,
          rotY: 0,
        },
        ...placedObjects.map((obj, idx) => ({
          worldId: targetWorldId,
          elementKey: `${obj.type}-${idx}`,
          glbUrl: `procedural:${obj.type}`,
          posX: obj.position[0],
          posY: obj.position[1],
          posZ: obj.position[2],
          scale: 1,
          rotY: obj.rotation?.[1] ?? 0,
        })),
      ];

      const elements = [
        ...trees.map(t => ({
          worldId: targetWorldId,
          type: "tree",
          posX: t.pos[0],
          posY: t.pos[1],
          posZ: t.pos[2],
          rotY: 0,
          scale: t.scale,
          colorHex: null,
          label: null,
          isDefault: false,
        })),
        ...plains.map(p => ({
          worldId: targetWorldId,
          type: "plain",
          posX: p.posX,
          posY: p.posY,
          posZ: p.posZ,
          rotY: 0,
          scale: 1,
          colorHex: null,
          label: p.label,
          isDefault: false,
        })),
      ];

      console.log("[WorldSave] Publishing to worldId:", targetWorldId);
      console.log("[WorldSave] Placements:", JSON.stringify(placements, null, 2));
      console.log("[WorldSave] Elements:", JSON.stringify(elements, null, 2));

      // Save placements — worldId matches public /troo-town (?worldId=green-terrain)
      // Set replace: true to delete any old objects that no longer exist in the current state
      const placementsRes = await fetch("/api/admin/troo-world/placements", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ worldId: targetWorldId, placements, replace: true }),
        credentials: "include",
      });

      if (!placementsRes.ok) {
        const errData = await placementsRes.json().catch(() => ({}));
        console.error("[WorldSave] Placements save failed:", placementsRes.status, errData);
        const errMsg = errData.error || errData.detail || `Placements save failed: ${placementsRes.status}`;
        if (placementsRes.status === 401) {
          throw new Error("Admin session required. Log in at /admin with ADMIN_USERNAME/ADMIN_PASSWORD, then try again.");
        }
        throw new Error(errMsg);
      }

      const placementsResult = await placementsRes.json();
      console.log("[WorldSave] Placements save result:", placementsResult);

      // Save elements (trees) - use PUT to replace all elements
      // This is optional - if the table doesn't exist, we still consider save successful
      let elementsSuccess = true;
      try {
        const elementsRes = await fetch("/api/admin/troo-world/elements", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ worldId: targetWorldId, elements }),
          credentials: "include",
        });

        if (!elementsRes.ok) {
          const errData = await elementsRes.json().catch(() => ({}));
          console.warn("[WorldSave] Elements save failed (non-critical):", elementsRes.status, errData);
          elementsSuccess = false;
        } else {
          const elementsResult = await elementsRes.json();
          console.log("[WorldSave] Elements save result:", elementsResult);
        }
      } catch (elemErr) {
        console.warn("[WorldSave] Elements save error (non-critical):", elemErr);
        elementsSuccess = false;
      }

      setSaveStatus("success");
      if (!elementsSuccess) {
        console.log("[WorldSave] Placements saved successfully. Trees may not be synced (table may not exist).");
      }
      setTimeout(() => setSaveStatus("idle"), 3000);
    } catch (error) {
      console.error("[WorldSave] Error:", error);
      setSaveStatus("error");
      const msg = error instanceof Error ? error.message : "Save failed — check API connection";
      setSaveErrorMessage(msg);
      setTimeout(() => setSaveErrorMessage(""), 8000);
    } finally {
      setIsSaving(false);
    }
  }, [
    onSaveSnapshot,
    currentWorldId,
    nexusPosition,
    meridianPosition,
    troothhertzPosition,
    stadiumPosition,
    stadiumScale,
    veritasPosition,
    trees,
    placedObjects,
    plains,
  ]);

  const handleCreateWorld = useCallback(async () => {
    if (!newWorldName.trim()) return;
    setIsCreating(true);
    const slug = newWorldName.trim().toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "");
    const newWorld: WorldRecord = {
      id: `world-${Date.now()}`,
      name: newWorldName.trim(),
      slug,
      isDefault: false,
      isPublished: false,
    };
    try {
      await fetch("/api/admin/troo-world/worlds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newWorld.name, slug }),
        credentials: "include",
      });
    } catch { /* local only */ }
    setWorlds(prev => [...prev, newWorld]);
    setNewWorldName("");
    setIsCreating(false);
  }, [newWorldName]);

  const [preferredWidth,setPreferredWidth]=useState(380);
  const [viewportWidth,setViewportWidth]=useState(1024);
  useEffect(()=>{const resize=()=>setViewportWidth(window.innerWidth);resize();window.addEventListener('resize',resize);return()=>window.removeEventListener('resize',resize)},[]);
  const maxSidebarWidth=Math.max(180,Math.min(640,viewportWidth-90));
  const sidebarW=Math.min(preferredWidth,maxSidebarWidth);
  const resizeSidebar=(width:number)=>setPreferredWidth(Math.max(Math.min(290,maxSidebarWidth),Math.min(maxSidebarWidth,width)));

  return (
    <>
      <style>{`.town-command-center .town-command-section{border:1px solid #36576e;border-radius:8px;background:rgba(13,30,46,.76);padding:8px;margin:6px 0;color:#e2edff}.town-command-center summary{cursor:pointer;color:#b7efff;font-weight:600;text-shadow:0 0 8px #52d9ff55}.town-command-center button:not(:disabled){box-shadow:0 0 7px #52d9ff22}.town-command-center button:focus-visible,.town-command-center summary:focus-visible{outline:2px solid #52d9ff}.town-command-center input:not([type=checkbox]):not([type=range]),.town-command-center select{max-width:100%;background:#142638;color:#e2edff;border:1px solid #42657c;border-radius:5px}.town-command-center fieldset{min-width:0;border:1px solid #36576e;border-radius:6px;margin:8px 0}.town-command-center label{overflow-wrap:anywhere}.town-command-center a{color:#9deaff}`}</style>
      {/* Toggle button */}
      <button
        onClick={() => setIsOpen(o => !o)}
        style={{
          position: "fixed",
          top: 18,
          left: isOpen ? sidebarW + 16 : 8,
          zIndex: 200,
          background: isOpen ? "rgba(10,15,26,0.9)" : "#2a6fbd",
          border: "1px solid rgba(42,111,189,0.4)",
          borderRadius: 8,
          color: "#fff",
          padding: "6px 12px",
          cursor: "pointer",
          fontSize: 13,
          fontFamily: "system-ui, sans-serif",
          transition: "left 0.25s",
          backdropFilter: "blur(6px)",
        }}
      >{isOpen ? "◀ Hide" : "▶ World"}</button>

      {/* Sidebar */}
      <div className="town-command-center" style={{
        position: "fixed",
        top: 0,
        left: isOpen ? 0 : -sidebarW - 2,
        width: sidebarW,
        boxSizing: "border-box",
        height: "100vh",
        background: "linear-gradient(155deg,rgba(18,39,58,.94),rgba(7,14,26,.94))",
        borderRight: "1px solid rgba(82,217,255,.55)", boxShadow:"0 0 22px rgba(82,217,255,.12)",
        backdropFilter: "blur(12px)",
        display: "flex",
        flexDirection: "column",
        zIndex: 100,
        transition: "left 0.25s ease",
        fontFamily: "system-ui, -apple-system, sans-serif",
        overflow: "hidden",
      }}>
        <div role="separator" aria-label="Resize World Manager" aria-orientation="vertical" aria-valuemin={Math.min(290,maxSidebarWidth)} aria-valuemax={maxSidebarWidth} aria-valuenow={sidebarW} tabIndex={0}
          onKeyDown={e=>{if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();resizeSidebar(sidebarW+(e.key==='ArrowRight'?20:-20));}}}
          onPointerDown={e=>{e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);}}
          onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))resizeSidebar(e.clientX);}}
          style={{position:'absolute',right:0,top:0,bottom:0,width:10,cursor:'ew-resize',touchAction:'none',background:'rgba(99,180,255,.13)',zIndex:2}}/>
        {/* Header */}
        <div style={{ padding: "16px 16px 10px", borderBottom: "1px solid rgba(255,255,255,0.07)" }}>
          <div style={{ color: "#9deaff", fontSize: 10, letterSpacing: 2, textTransform: "uppercase", marginBottom: 4 }}>Green Terrain</div>
          <div style={{ color: "#fff", fontSize: 15, fontWeight: 700 }}>World Command Center{previewMode?" · Preview":""}</div>
          <div style={{ color: "rgba(255,255,255,0.4)", fontSize: 11, marginTop: 2 }}>
            Active: {worlds.find(w => w.id === currentWorldId)?.name ?? currentWorldId}
          </div>
        </div>

        {/* Editor mode toggle */}
        <div style={{ padding: "10px 16px", borderBottom: "1px solid rgba(255,255,255,0.07)" }}>
          <button
            onClick={onToggleEditor}
            style={{
              width: "100%",
              background: isEditorMode ? "rgba(255,221,68,0.15)" : "rgba(42,111,189,0.15)",
              border: `1px solid ${isEditorMode ? "rgba(255,221,68,0.5)" : "rgba(42,111,189,0.4)"}`,
              borderRadius: 8,
              color: isEditorMode ? "#ffdd44" : "#5a9fd4",
              padding: "8px 14px",
              cursor: "pointer",
              fontSize: 13,
              fontWeight: 600,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
            }}
          >
            {isEditorMode ? "✏️ Editor Mode ON" : "👁️ View Mode"}
          </button>

          <details className="town-command-section"><summary>Placement tools</summary>
          {/* Undo/Redo buttons - only show in editor mode */}
          {isEditorMode && (
            <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
              <button
                onClick={onUndo}
                disabled={!canUndo}
                title="Undo (Ctrl+Z)"
                style={{
                  flex: 1,
                  background: canUndo ? "rgba(42,111,189,0.2)" : "rgba(255,255,255,0.05)",
                  border: "1px solid rgba(42,111,189,0.3)",
                  borderRadius: 6,
                  color: canUndo ? "#5a9fd4" : "rgba(255,255,255,0.25)",
                  padding: "6px 10px",
                  cursor: canUndo ? "pointer" : "not-allowed",
                  fontSize: 12,
                  fontWeight: 500,
                }}
              >↩️ Undo</button>
              <button
                onClick={onRedo}
                disabled={!canRedo}
                title="Redo (Ctrl+Shift+Z)"
                style={{
                  flex: 1,
                  background: canRedo ? "rgba(42,111,189,0.2)" : "rgba(255,255,255,0.05)",
                  border: "1px solid rgba(42,111,189,0.3)",
                  borderRadius: 6,
                  color: canRedo ? "#5a9fd4" : "rgba(255,255,255,0.25)",
                  padding: "6px 10px",
                  cursor: canRedo ? "pointer" : "not-allowed",
                  fontSize: 12,
                  fontWeight: 500,
                }}
              >↪️ Redo</button>
            </div>
          )}

          {/* Connect new plain - only show in editor mode */}
          {isEditorMode && (
            <div style={{ marginTop: 8 }}>
              <button
                onClick={() => setShowConnectPlainModal(true)}
                style={{
                  width: "100%",
                  background: "rgba(16,185,129,0.15)",
                  border: "1px solid rgba(16,185,129,0.5)",
                  borderRadius: 8,
                  color: "#10b981",
                  padding: "8px 14px",
                  cursor: "pointer",
                  fontSize: 13,
                  fontWeight: 600,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                }}
              >
                ➕ Connect New Plain
              </button>
              {plains.length > 0 && (
                <div style={{ marginTop: 6, color: "rgba(255,255,255,0.5)", fontSize: 11 }}>
                  {plains.length} custom plain{plains.length !== 1 ? "s" : ""}
                </div>
              )}
            </div>
          )}

          {/* Snap to Grid controls - only show in editor mode */}
          {isEditorMode && (
            <div style={{ marginTop: 8, background: "rgba(255,255,255,0.04)", borderRadius: 8, padding: "10px 12px" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
                <label style={{ color: "rgba(255,255,255,0.7)", fontSize: 12, fontWeight: 500, display: "flex", alignItems: "center", gap: 6 }}>
                  <span>🔲 Snap to Grid</span>
                </label>
                <button
                  onClick={() => onSnapToGridChange(!snapToGrid)}
                  style={{
                    background: snapToGrid ? "#2a6fbd" : "rgba(255,255,255,0.1)",
                    border: "none",
                    borderRadius: 12,
                    width: 40,
                    height: 22,
                    cursor: "pointer",
                    position: "relative",
                    transition: "background 0.2s",
                  }}
                >
                  <div style={{
                    position: "absolute",
                    top: 3,
                    left: snapToGrid ? 21 : 3,
                    width: 16,
                    height: 16,
                    background: "#fff",
                    borderRadius: "50%",
                    transition: "left 0.2s",
                  }} />
                </button>
              </div>
              {snapToGrid && (
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ color: "rgba(255,255,255,0.5)", fontSize: 11 }}>Grid size:</span>
                  <div style={{ display: "flex", gap: 4 }}>
                    {[1, 2, 5, 10].map(size => (
                      <button
                        key={size}
                        onClick={() => onGridSizeChange(size)}
                        style={{
                          background: gridSize === size ? "#2a6fbd" : "rgba(255,255,255,0.1)",
                          border: gridSize === size ? "1px solid #5a9fd4" : "1px solid rgba(255,255,255,0.15)",
                          borderRadius: 4,
                          color: gridSize === size ? "#fff" : "rgba(255,255,255,0.6)",
                          padding: "3px 8px",
                          cursor: "pointer",
                          fontSize: 11,
                          fontWeight: 500,
                        }}
                      >{size}m</button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </details>
        </div>

        {/* Tabs */}
        <div style={{ display: "flex", borderBottom: "1px solid rgba(255,255,255,0.07)" }}>
          {(["worlds", "library", "interior", "events", "save"] as const).map(tab => (
            <button
              key={tab}
              onClick={() => {setActiveTab(tab);if(tab==='interior')onOpenInterior?.()}}
              style={{
                flex: 1,
                background: activeTab === tab ? "rgba(42,111,189,0.2)" : "transparent",
                border: "none",
                borderBottom: activeTab === tab ? "2px solid #2a6fbd" : "2px solid transparent",
                color: activeTab === tab ? "#fff" : "rgba(255,255,255,0.4)",
                padding: "8px 4px",
                cursor: "pointer",
                fontSize: 11,
                textTransform: "capitalize",
              }}
            >{tab === "worlds" ? "🌍 Worlds" : tab === "library" ? "📦 Library" : tab === "events" ? "Events" : tab === "interior" ? "Interior" : "💾 Save"}</button>
          ))}
        </div>

        {previewMode&&<p role="status" style={{padding:'8px 14px',margin:0,fontSize:12,color:'#89d9ff'}}>Preview saves stay separate from the live town.</p>}
        {/* Tab content */}
        <div style={{ flex: 1, overflowY: "auto", overflowX: "hidden", minWidth: 0, overflowWrap: "anywhere", overscrollBehavior: "contain", minHeight: 0, padding: "12px 18px 12px 14px", display: "flex", flexDirection: "column", alignItems: "stretch", gap: 8 }}>
          {managementPanel&&<details className="town-command-section"><summary>World settings &amp; agents</summary>{managementPanel}</details>}

          {/* ── Worlds tab ── */}
          {activeTab === "worlds" && (
            <>
              {worlds.filter(w=>!onSaveSnapshot||["green-terrain","default"].includes(w.id)).map(w => (
                <div
                  key={w.id}
                  onClick={() => onWorldChange(w.id)}
                  style={{
                    background: currentWorldId === w.id ? "rgba(42,111,189,0.2)" : "rgba(255,255,255,0.04)",
                    border: `1px solid ${currentWorldId === w.id ? "rgba(42,111,189,0.5)" : "rgba(255,255,255,0.08)"}`,
                    borderRadius: 8,
                    padding: "10px 12px",
                    cursor: "pointer",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                    <span style={{ color: "#fff", fontSize: 13, fontWeight: 600 }}>{w.name}</span>
                    <div style={{ display: "flex", gap: 4 }}>
                      {w.isDefault && <span style={{ background: "#c8a96e", color: "#000", fontSize: 9, padding: "1px 6px", borderRadius: 8, fontWeight: 700 }}>DEFAULT</span>}
                      {w.isPublished && <span style={{ background: "#1c6b3a", color: "#fff", fontSize: 9, padding: "1px 6px", borderRadius: 8 }}>LIVE</span>}
                    </div>
                  </div>
                  <div style={{ color: "rgba(255,255,255,0.4)", fontSize: 11, marginTop: 2 }}>/{w.slug}</div>
                </div>
              ))}

              {onSaveSnapshot&&onSwitchVerse&&verseEditorAvailable&&<WorldWorkspaceSelector world="troo-town" onChange={world=>{if(world==="troo-verse")onSwitchVerse();}}/>}
              {onSaveSnapshot&&!onSwitchVerse&&<a href={verseEditorAvailable?"/green-terrain?world=troo-verse":"/green-terrain/worlds"} style={{display:"block",border:"1px solid #53d9ef",borderRadius:8,padding:"12px",color:"#c2f8ff",background:"#10304a",textDecoration:"none",fontWeight:600}}>{verseEditorAvailable?"Edit TROO-VERSE in Green Terrain →":"Manage independent cities →"}</a>}
              {/* Create new world */}
              {!onSaveSnapshot&&<div style={{ marginTop: 4, padding: "10px 12px", background: "rgba(255,255,255,0.03)", border: "1px dashed rgba(255,255,255,0.12)", borderRadius: 8 }}>
                <div style={{ color: "rgba(255,255,255,0.5)", fontSize: 11, marginBottom: 6 }}>+ New World</div>
                <input
                  type="text"
                  value={newWorldName}
                  onChange={e => setNewWorldName(e.target.value)}
                  onKeyDown={e => e.key === "Enter" && handleCreateWorld()}
                  placeholder="World name…"
                  style={{ width: "100%", background: "rgba(255,255,255,0.07)", border: "1px solid rgba(255,255,255,0.15)", borderRadius: 6, padding: "6px 10px", color: "#fff", fontSize: 12, outline: "none", boxSizing: "border-box" }}
                />
                <button
                  onClick={handleCreateWorld}
                  disabled={!newWorldName.trim() || isCreating}
                  style={{ marginTop: 6, width: "100%", background: "#2a6fbd", border: "none", borderRadius: 6, color: "#fff", padding: "6px", cursor: "pointer", fontSize: 12 }}
                >Create World</button>
              </div>}
            </>
          )}

          {/* ── Library tab ── */}
          {activeTab === "library" && <><button type="button" aria-expanded={requestsOpen} onClick={()=>setRequestsOpen(v=>!v)}>{requestsOpen?"▾":"▸"} Member property requests</button>{requestsOpen&&<MemberPropertyRequests onStage={saveReady?onStageMemberProperty:undefined}/>}</>}
          {activeTab === "library" && (
            <>
              <div style={{ color: "rgba(255,255,255,0.45)", fontSize: 11, marginBottom: 2 }}>
                Click <strong style={{ color: "#5a9fd4" }}>+ Place</strong> to drop an object into the world. Enable Editor Mode to move it.
              </div>

              <input aria-label="Search assets" placeholder="Search assets…" value={assetSearch} onChange={e=>setAssetSearch(e.target.value)} style={{width:"100%",boxSizing:"border-box",padding:8,borderRadius:6,background:"#14253a",color:"white",border:"1px solid #36516b"}}/>
              {/* Category filters */}
              <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginBottom: 4 }}>
                {categories.map(cat => (
                  <button
                    key={cat}
                    onClick={() => setSelectedCategory(cat)}
                    style={{
                      background: selectedCategory === cat ? "#2a6fbd" : "rgba(255,255,255,0.07)",
                      border: "none",
                      borderRadius: 12,
                      color: "#fff",
                      padding: "3px 10px",
                      fontSize: 10,
                      cursor: "pointer",
                    }}
                  >{cat}</button>
                ))}
              </div>

              <button type="button" aria-expanded={pricingOpen} onClick={()=>setPricingOpen(v=>!v)}>{pricingOpen?"▾":"▸"} Marketplace pricing (TROO)</button>
              {pricingOpen&&<div style={{color:'#b9e1ff',fontSize:12,display:'grid',gap:8}}>
                {!visibilityReady&&<p>Carousel visibility settings unavailable.</p>}
                <button type="button" disabled={listingBusy} onClick={()=>void loadCatalogPrices()}>Refresh catalog prices</button>
                {STOREFRONTS.map(asset=>{
                  const row=catalogPrices.find(a=>a.id===asset.id);
                  return <div key={asset.key} style={{display:'grid',gap:4}}>
                    <span>{asset.name} · {row?row.status:'Not registered'}</span>
                    {row ? <><span>Current price: {row.tokenPrice.toLocaleString('en-US')} TROO</span><button type="button" disabled={listingBusy} onClick={()=>void changeCatalogPrice(row)}>Change price</button><button type="button" disabled={listingBusy||!visibilityReady} onClick={()=>void toggleVisibility(row.id)}>{hiddenKeys.includes(row.id)?"Show in World Explorer":"Hide from World Explorer"}</button></> :
                    <button type="button" disabled={listingBusy||!catalogLoaded} onClick={async()=>{setListingBusy(true);try{const res=await fetch('/api/admin/world-assets/storefront',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({assetKey:asset.key})});const data=await res.json();if(!res.ok)throw new Error(data.error);setListingNotice('Catalog entry registered.');await loadCatalogPrices();}catch(error){setListingNotice(error instanceof Error?error.message:'Listing failed');}finally{setListingBusy(false);}}}>Register at {asset.tokenPrice.toLocaleString('en-US')} TROO</button>}
                  </div>;
                })}
                {catalogPrices.filter(row=>!STOREFRONTS.some(a=>a.id===row.id)).map(row=><div key={row.id} style={{display:'grid',gap:4}}><span>{row.name} · {row.status} · {row.tokenPrice.toLocaleString('en-US')} TROO</span><button type="button" disabled={listingBusy} onClick={()=>void changeCatalogPrice(row)}>Change price</button><button type="button" disabled={listingBusy||!visibilityReady} onClick={()=>void toggleVisibility(row.id)}>{hiddenKeys.includes(row.id)?"Show in World Explorer":"Hide from World Explorer"}</button></div>)}
                </div>}
              {listingNotice&&<p role="status">{listingNotice}</p>}
              {filteredLibrary.length===0&&<p>No matching assets.</p>}
              {filteredLibrary.map(item => (
                <div
                  key={item.key}
                  style={{
                    background: "rgba(255,255,255,0.04)",
                    border: "1px solid rgba(255,255,255,0.08)",
                    borderRadius: 8,
                    padding: "6px 8px",
                    display: "flex",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: 6,
                  }}
                >
                  <div style={{ fontSize: 16 }}>{item.icon}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ color: "#fff", fontSize: 12, fontWeight: 600 }}>{item.label}</div>
                    
                  </div>
                  {item.kind === 'glb' ? (
                    <button type="button" disabled={!onPlaceGlbAsset||(item.key===AIRPORT.key&&airportPlaced)||!saveReady} onClick={()=>onPlaceGlbAsset?.(item.key)} style={{borderRadius:6,padding:'6px 9px',background:'#143c59',color:'white',border:'1px solid #65bfff'}}>{item.key===AIRPORT.key&&airportPlaced?'Placed':'+ Place'}</button>
                  ) : item.kind === "env-object" && item.objectType ? (
                    <button
                      onClick={() => onPlaceObject(item.objectType!)}
                      style={{
                        background: "rgba(42,111,189,0.2)",
                        border: "1px solid rgba(42,111,189,0.4)",
                        borderRadius: 6,
                        color: "#5a9fd4",
                        padding: "4px 8px",
                        fontSize: 10,
                        cursor: "pointer",
                        whiteSpace: "nowrap",
                      }}
                    >+ Place</button>
                  ) : (
                    <span style={{
                      background: "rgba(200,169,110,0.15)",
                      border: "1px solid rgba(200,169,110,0.3)",
                      borderRadius: 6,
                      color: "#c8a96e",
                      padding: "4px 8px",
                      fontSize: 9,
                      whiteSpace: "nowrap",
                    }}>In World</span>
                  )}
                  <button type="button" aria-label={`Details for ${item.label}`} aria-expanded={!!expandedAssets[item.key]} onClick={()=>setExpandedAssets(v=>({...v,[item.key]:!v[item.key]}))}>{expandedAssets[item.key]?"▾":"▸"}</button>
                  {expandedAssets[item.key]&&<div style={{flexBasis:"100%",display:"grid",gap:6,fontSize:11,color:"#b9e1ff"}}><span>{item.description}</span><span>{item.category}</span><button type="button" disabled={listingBusy||!visibilityReady} onClick={()=>void toggleVisibility("library:"+item.key)}>{hiddenKeys.includes("library:"+item.key)?"Show in World Explorer":"Hide from World Explorer"}</button></div>}
                </div>
              ))}
            </>
          )}

          {activeTab === "interior" && interiorPanel}
          {activeTab === "events" && onStadiumSettingsChange && onSaveSnapshot && <StadiumEventsEditor value={stadiumSettings} onChange={onStadiumSettingsChange} onSave={onSaveSnapshot} disabled={!saveReady}/>}
          {/* ── Save tab ── */}
          {activeTab === "save" && (
            <>
              <div style={{ color: "rgba(255,255,255,0.5)", fontSize: 12, lineHeight: 1.6, marginBottom: 8 }}>
                Save and publish the current world layout to the public{" "}
                <strong style={{ color: "#4ade80" }}>{currentWorldId === "green-terrain" ? "/troo-town" : "/troo-world"}</strong> page.
              </div>

              <div style={{ background: "rgba(28,107,58,0.15)", border: "1px solid rgba(28,107,58,0.3)", borderRadius: 8, padding: "10px 12px", marginBottom: 8 }}>
                <div style={{ color: "#4ade80", fontSize: 11, fontWeight: 600, marginBottom: 4 }}>🌐 Publishes to: {currentWorldId === "green-terrain" ? "/troo-town" : "/troo-world"}</div>
                <div style={{ color: "rgba(255,255,255,0.5)", fontSize: 10, lineHeight: 1.5 }}>
                  The complete saved layout will be visible on the public page shown above.
                </div>
              </div>

              <button type="button" aria-expanded={layoutDetailsOpen} onClick={()=>setLayoutDetailsOpen(v=>!v)}>{layoutDetailsOpen?"▾":"▸"} Editable base buildings and environment</button>
              {layoutDetailsOpen&&<div style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 8, padding: "10px 12px" }}>
                <div style={{ color: "#fff", fontSize: 12 }}>🏢 Nexus Corporate Tower</div>
                <div style={{ color: "#fff", fontSize: 12 }}>🏙️ Meridian Tower</div>
                <div style={{ color: "#fff", fontSize: 12 }}>🏛️ TROOTHHERTZ LLC.</div>
                <div style={{ color: "#fff", fontSize: 12, marginTop: 4 }}>🏫 School of Veritas</div>
                <div style={{ color: "rgba(255,255,255,0.45)", fontSize: 10, marginBottom: 6 }}>
                  x:{veritasPosition[0].toFixed(0)} z:{veritasPosition[2].toFixed(0)}
                </div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 6, marginBottom: 4 }}>
                  <span style={{ color: "#fff", fontSize: 12 }}>🏟️ Stadium Elyseum</span>
                  <span style={{ color: "rgba(255,255,255,0.5)", fontSize: 10 }}>scale: {(stadiumScale * 100).toFixed(0)}%</span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                  <input
                    type="range"
                    min={0.05}
                    max={20}
                    step={0.05}
                    value={stadiumScale}
                    onChange={(e) => onStadiumScaleChange(parseFloat(e.target.value))}
                    style={{ flex: 1, accentColor: "#2a6fbd" }}
                  />
                  <button
                    onClick={() => onStadiumScaleChange(1)}
                    style={{
                      background: "rgba(42,111,189,0.2)",
                      border: "1px solid rgba(42,111,189,0.4)",
                      borderRadius: 4,
                      color: "#5a9fd4",
                      padding: "2px 8px",
                      fontSize: 10,
                      cursor: "pointer",
                    }}
                  >Reset</button>
                </div>
                {onVeritasScaleChange&&<ModelScaleControl label="Veritas" value={veritasScale} onChange={onVeritasScaleChange}/>}
                {onAirportScaleChange&&airportModels.map(airport=><ModelScaleControl key={airport.elementKey} label={isAirport(airport)?"Airport":importedBuildingName(airport)} value={airport.scale} resetValue={isAirport(airport)?AIRPORT.defaultScale:1} onChange={value=>onAirportScaleChange(airport.elementKey,value)}/>)}
                {onTransitSettingsChange&&airportModels.filter(isTransitBus).map(bus=><TransitRouteEditor roads={placedObjects.map(o=>({...o,rotation:o.rotation??[0,0,0],scale:o.scale??1}))} key={bus.elementKey} placement={bus} onChange={value=>onTransitSettingsChange(bus.elementKey,value)}/>)}
                {onAirportPartsChange&&airportModels.filter(isAirport).map(airport=><AirportPartsEditor key={airport.elementKey} placement={airport} onFocus={()=>onAirportFocus?.(airport)} onChange={parts=>onAirportPartsChange(airport.elementKey,parts)} selected={selectedAirportPart?.key===airport.elementKey?selectedAirportPart.part:"whole"} onSelect={part=>onAirportPartSelect?.(airport.elementKey,part)}/>)}
                <div style={{ color: "#fff", fontSize: 12 }}>🌲 {trees.length} trees</div>
                <div style={{ color: "#fff", fontSize: 12 }}>📦 {placedObjects.length} environment objects</div>
                <div style={{ color: "rgba(255,255,255,0.4)", fontSize: 11, marginTop: 4 }}>Publish target: {currentWorldId}</div>
              </div>}

              <button
                onClick={handleSaveWorld}
                disabled={isSaving||!saveReady}
                style={{
                  background: isSaving ? "rgba(42,111,189,0.4)" : "#2a6fbd",
                  border: "none",
                  borderRadius: 8,
                  color: "#fff",
                  padding: "10px",
                  cursor: isSaving ? "default" : "pointer",
                  fontSize: 13,
                  fontWeight: 600,
                  marginTop: 4,
                }}
              >{isSaving ? "Saving…" : "💾 Save World Layout"}</button>

              {saveStatus === "success" && (
                <div style={{ background: "rgba(28,107,58,0.3)", border: "1px solid rgba(28,107,58,0.5)", borderRadius: 8, padding: "8px 12px", color: "#4ade80", fontSize: 12 }}>
                  ✓ {onSaveSnapshot ? "Complete town layout saved for public Troo Town" : "World saved successfully"}
                </div>
              )}
              {saveStatus === "error" && (
                <div style={{ background: "rgba(192,57,43,0.2)", border: "1px solid rgba(192,57,43,0.4)", borderRadius: 8, padding: "8px 12px", color: "#f87171", fontSize: 12 }}>
                  ✗ {saveErrorMessage || "Save failed — check API connection"}
                  <div style={{ marginTop: 6, fontSize: 11, opacity: 0.9 }}>
                    Ensure you’re logged in as admin at <a href="/admin" style={{ color: "#f87171", textDecoration: "underline" }}>/admin</a> and DATABASE_URL is set in Vercel.
                  </div>
                </div>
              )}

              <div style={{ marginTop: 8, color: "rgba(255,255,255,0.3)", fontSize: 10, lineHeight: 1.5 }}>
                API: PUT /api/admin/troo-world/placements<br />
                API: POST /api/admin/troo-world/elements<br />
                Auth: admin-token cookie (JWT)
              </div>
            </>
          )}
        </div>
      </div>

      {/* Connect New Plain modal */}
      {showConnectPlainModal && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.8)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 300,
          }}
          onClick={() => setShowConnectPlainModal(false)}
        >
          <div
            style={{
              background: "#0a1628",
              border: "1px solid rgba(16,185,129,0.5)",
              borderRadius: 12,
              padding: 24,
              minWidth: 320,
              maxWidth: 400,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 style={{ color: "#10b981", marginBottom: 16, fontSize: 16 }}>Connect New Plain</h3>
            <p style={{ color: "rgba(255,255,255,0.6)", fontSize: 12, marginBottom: 12 }}>
              TROO NORTH, SOUTH, EAST, WEST already exist with bridges. This adds a 5th+ plain (e.g. TROO NORTHEAST). Choose where to place it and a name.
            </p>
            <input
              type="text"
              value={newPlainName}
              onChange={(e) => setNewPlainName(e.target.value)}
              placeholder="e.g. TROO NORTHEAST"
              style={{
                width: "100%",
                padding: "10px 12px",
                background: "rgba(255,255,255,0.06)",
                border: "1px solid rgba(16,185,129,0.4)",
                borderRadius: 8,
                color: "#fff",
                fontSize: 14,
                marginBottom: 12,
              }}
            />
            <select
              value={newPlainPos}
              onChange={(e) => setNewPlainPos(e.target.value as "north" | "south" | "east" | "west")}
              style={{
                width: "100%",
                padding: "10px 12px",
                background: "rgba(255,255,255,0.06)",
                border: "1px solid rgba(16,185,129,0.4)",
                borderRadius: 8,
                color: "#fff",
                fontSize: 14,
                marginBottom: 16,
              }}
            >
              <option value="north">North area (TROO NORTH is already there — place new plain nearby)</option>
              <option value="south">South area (TROO SOUTH exists — place new plain nearby)</option>
              <option value="east">East area (TROO EAST exists — place new plain nearby)</option>
              <option value="west">West area (TROO WEST exists — place new plain nearby)</option>
            </select>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button
                onClick={() => setShowConnectPlainModal(false)}
                style={{
                  padding: "8px 16px",
                  background: "rgba(255,255,255,0.1)",
                  border: "1px solid rgba(255,255,255,0.2)",
                  borderRadius: 8,
                  color: "#fff",
                  cursor: "pointer",
                  fontSize: 13,
                }}
              >
                Cancel
              </button>
              <button
                onClick={handleConnectPlain}
                disabled={!newPlainName.trim() || isAddingPlain}
                style={{
                  padding: "8px 16px",
                  background: "#10b981",
                  border: "none",
                  borderRadius: 8,
                  color: "#fff",
                  cursor: newPlainName.trim() && !isAddingPlain ? "pointer" : "not-allowed",
                  fontSize: 13,
                  fontWeight: 600,
                }}
              >
                {isAddingPlain ? "Adding…" : "Add Plain"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}



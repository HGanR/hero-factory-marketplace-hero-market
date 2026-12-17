/**
 * World editor — /worlds/[worldId]/edit
 * User-layer editor only. Owner can place owned assets, save draft, publish.
 * Reuses: TerrainLayer, PlatformZoneLayer, WorldPlacementLayer, NPCLayer.
 * Editor-only: OwnedAssetLibrary, DraftSaveBar, placement/selection/delete.
 */
"use client";
import "./world-studio.css";
import MemberWorldEnvironment from "@/components/world-viewer/MemberWorldEnvironment";

import { useState, useEffect, useCallback, useRef, Suspense } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { useAccount, useSignMessage } from "wagmi";
import { Canvas } from "@react-three/fiber";
import { MemberPlacementDrag } from "@/components/world-editor/MemberPlacementDrag";
import { moveMemberPlacement } from "@/lib/world-assets/member-placement-movement";
import { OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import { TerrainLayer } from "@/components/world-viewer/TerrainLayer";
import { PlatformZoneLayer, type PlatformZone } from "@/components/world-viewer/PlatformZoneLayer";
import { WorldPlacementLayer } from "@/components/world-viewer/WorldPlacementLayer";
import { NPCLayer, type NPCPosition } from "@/components/world-viewer/NPCLayer";
import BuildingInteriorEditor from '@/components/world-editor/BuildingInteriorEditor';
import {STOREFRONT,storefrontForModel} from '@/lib/world-assets/storefront';
import {
  FREE_INFRASTRUCTURE_ASSETS,
  getFreeInfrastructureAsset,
} from "@/lib/world-assets/free-infrastructure";
import {
  validateInfrastructureCollection,
  snapInfrastructurePosition,
  infrastructureTerrainElevation,
} from "@/lib/world-assets/infrastructure-safety";
import { InfrastructureTransformPanel } from "@/components/world-editor/InfrastructureTransformPanel";
import { OwnedAssetLibrary } from "@/components/world-editor/OwnedAssetLibrary";
import { DraftSaveBar } from "@/components/world-editor/DraftSaveBar";
import { EditorNavBar, type EditorNavTab } from "@/components/world-editor/EditorNavBar";
import { CommerceEditorPanel, type CommerceNode } from "@/components/world-editor/CommerceEditorPanel";
import { CommerceCreateModal } from "@/components/world-editor/CommerceCreateModal";
import { LinksEditorPanel, type WorldLink } from "@/components/world-editor/LinksEditorPanel";
import { LinkCreateModal } from "@/components/world-editor/LinkCreateModal";
import { VenueInteriorNodePanel } from "@/components/world-editor/VenueInteriorNodePanel";
import { VenueNodeLayer } from "@/components/world-editor/VenueNodeLayer";
import { CommerceNodeLayer } from "@/components/world-viewer/CommerceNodeLayer";
import type { VenueInteriorNode } from "@/types/venue-nodes";
import { worldToNode } from "@/lib/world-editor/venue-node-transforms";
import { WorldLinksLayer } from "@/components/world-viewer/WorldLinksLayer";
import { getWorldEditMessage } from "@/lib/world-wallet-auth-client";
import {
  chunksToPlacements,
  placementsToChunks,
  type Placement,
} from "@/lib/world-engine/chunk-utils";
import { isInReservedZone } from "@/lib/world-engine/reserved-zone";
import { terrainHeight } from "@/lib/world-engine/terrain";

// ─── Sky & environment ─────────────────────────────────────────────────────
function DistantHills() {
  return (
    <>
      {[0, 1, 2, 3].map((i) => {
        const a = (i / 4) * Math.PI * 2;
        return (
          <mesh
            key={i}
            position={[Math.cos(a) * 120, 0, Math.sin(a) * 120]}
            scale={[40, 15, 25]}
          >
            <coneGeometry args={[1, 1, 6]} />
            <meshLambertMaterial color={0x3a6b2a} />
          </mesh>
        );
      })}
    </>
  );
}

// ─── Editor scene ───────────────────────────────────────────────────────────
interface EditorSceneProps {
  terrainSeed: number;
  zones: PlatformZone[];
  placements: Placement[];
  commerceNodes: CommerceNode[];
  venueNodes: VenueInteriorNode[];
  selectedVenuePlacement: Placement | null;
  selectedVenueNodeId: string | null;
  draftVenueNodePosition: [number, number, number] | null;
  worldLinks: WorldLink[];
  npcs: NPCPosition[];
  selectedId: string | null;
  selectedCommerceId: string | null;
  assetMap: Record<string, { modelUrl?: string; category?: string }>;
  onTerrainClick: (x: number, y: number, z: number) => void;
  onPlacementSelect: (id: string) => void;
  onPlacementMove: (id: string, x: number, z: number) => void;
  movementEnabled: boolean;
  onCommerceNodeSelect: (id: string) => void;
  onVenueNodeSelect: (node: VenueInteriorNode) => void;
}

function EditorScene({
  terrainSeed,
  zones,
  placements,
  commerceNodes,
  venueNodes,
  selectedVenuePlacement,
  selectedVenueNodeId,
  draftVenueNodePosition,
  worldLinks,
  npcs,
  selectedId,
  selectedCommerceId,
  assetMap,
  onTerrainClick,
  onPlacementSelect,
  onPlacementMove,
  movementEnabled,
  onCommerceNodeSelect,
  onVenueNodeSelect,
}: EditorSceneProps) {
  const chunks = placementsToChunks(placements);
  const chunksData = chunks.map((c) => ({ chunkKey: c.chunkKey, placementsJson: c.placementsJson }));

  return (
    <>
      <MemberWorldEnvironment />
      <DistantHills />

      <TerrainLayer terrainSeed={terrainSeed} onTerrainClick={onTerrainClick} />

      <PlatformZoneLayer zones={zones} />
      <WorldPlacementLayer
        chunks={chunksData}
        selectedId={selectedId}
        onSelect={onPlacementSelect}
        assetMap={assetMap}
      />
      <CommerceNodeLayer
        nodes={commerceNodes}
        onNodeClick={(n) => onCommerceNodeSelect(n.id)}
        showAll
        selectedId={selectedCommerceId}
      />
      <VenueNodeLayer
        nodes={venueNodes}
        placement={selectedVenuePlacement}
        selectedNodeId={selectedVenueNodeId}
        draftWorldPosition={draftVenueNodePosition}
        onNodeClick={onVenueNodeSelect}
      />
      <WorldLinksLayer links={worldLinks} />
      <NPCLayer npcs={npcs} />

      <MemberPlacementDrag
        selectedId={selectedId}
        placements={placements}
        enabled={movementEnabled}
        onMove={onPlacementMove}
      />
      <OrbitControls
        makeDefault
        enablePan
        enableZoom
        enableRotate
        minDistance={5}
        maxDistance={180}
        maxPolarAngle={Math.PI / 2 - 0.05}
        target={[0, 0, 0]}
        enableDamping
        dampingFactor={0.06}
      />
    </>
  );
}

// ─── Page ───────────────────────────────────────────────────────────────────
export default function WorldEditorPage() {
  const params = useParams();
  const router = useRouter();
  const { address: walletAddress } = useAccount();
  const { signMessageAsync } = useSignMessage();
  const worldId = typeof params.worldId === "string" ? params.worldId : "";

  const authHeaders = useCallback(() => {
    const h: Record<string, string> = { "Content-Type": "application/json" };
    if (walletAddress) h["X-Wallet-Address"] = walletAddress;
    return h;
  }, [walletAddress]);

  const authHeadersWithSign = useCallback(async () => {
    const h = authHeaders();
    if (walletAddress) {
      try {
        const message = getWorldEditMessage(worldId);
        const sig = await signMessageAsync({ message });
        h["X-Wallet-Signature"] = sig;
        h["X-Wallet-Message"] = message;
      } catch {
        // Signing failed or user rejected
      }
    }
    return h;
  }, [authHeaders, walletAddress, worldId, signMessageAsync]);

  const [world, setWorld] = useState<{
    id: string;
    name: string;
    ownerId: number;
    terrainSeed: number;
    ownerWallet?: string;
  } | null>(null);
  const [linkingWallet, setLinkingWallet] = useState(false);
  const [data, setData] = useState<{
    world: { terrainSeed: number };
    chunks: Array<{ chunkKey: string; placementsJson: unknown }>;
    reservedZones: Array<{ boundsJson: unknown }>;
  } | null>(null);
  const [zones, setZones] = useState<PlatformZone[]>([]);
  const [commerceNodes, setCommerceNodes] = useState<CommerceNode[]>([]);
  const [worldLinks, setWorldLinks] = useState<WorldLink[]>([]);
  const [npcs, setNpcs] = useState<NPCPosition[]>([]);
  const [ownedAssets, setOwnedAssets] = useState<
    Array<{ id: string; slug: string; name: string; category: string; modelUrl?: string }>
  >([]);
  const [placements, setPlacements] = useState<Placement[]>([]);
  const [venueNodes, setVenueNodes] = useState<VenueInteriorNode[]>([]);
  const [venueNodesLoading, setVenueNodesLoading] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedCommerceId, setSelectedCommerceId] = useState<string | null>(null);
  const [selectedVenueNodeId, setSelectedVenueNodeId] = useState<string | null>(null);
  const [placingVenueNode, setPlacingVenueNode] = useState(false);
  const [movingVenueNodeId, setMovingVenueNodeId] = useState<string | null>(null);
  const [pendingVenueNodeWorldPosition, setPendingVenueNodeWorldPosition] = useState<
    [number, number, number] | null
  >(null);
  const [infrastructureNotice, setInfrastructureNotice] =
    useState<string | null>(null);
  const [infrastructureGridSnap, setInfrastructureGridSnap] =
    useState(true);
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [editorNavTab, setEditorNavTab] = useState<EditorNavTab>("assets");
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(false);
  const [addingCommerce, setAddingCommerce] = useState(false);
  const [addingLink, setAddingLink] = useState(false);
  const [pendingCommercePosition, setPendingCommercePosition] = useState<
    [number, number, number] | null
  >(null);
  const [pendingLinkPosition, setPendingLinkPosition] = useState<
    [number, number, number] | null
  >(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [operationError, setOperationError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [publishSuccess, setPublishSuccess] = useState(false);
  const [publishedShareUrl, setPublishedShareUrl] = useState<string | null>(null);
  const lastSavedPlacements = useRef<Placement[]>([]);

  const placeableAssets = [...ownedAssets, ...FREE_INFRASTRUCTURE_ASSETS];
  const ownedAssetIds = new Set(placeableAssets.map((a) => a.id));
  const hasUnsavedChanges =
    placements.length !== lastSavedPlacements.current.length ||
    JSON.stringify(placements) !== JSON.stringify(lastSavedPlacements.current);

  const selectedPlacement = placements.find((p) => p.id === selectedId) ?? null;
  const selectedAsset = selectedPlacement
    ? placeableAssets.find((a) => a.id === selectedPlacement.assetId) ?? null
    : null;
  const isVenuePlacement =
    selectedPlacement &&
    selectedAsset &&
    selectedAsset.category === "venue";

  const fetchAll = useCallback(async () => {
    if (!worldId) {
      setError("Invalid world ID");
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const headers = authHeaders();
      const [worldRes, dataRes, zoneRes, commerceRes, linksRes, npcRes, assetsRes] = await Promise.all([
        fetch(`/api/worlds/${worldId}`, { credentials: "include", headers }),
        fetch(`/api/worlds/${worldId}/data`, { credentials: "include" }),
        fetch("/api/worlds/platform-zone"),
        fetch(`/api/worlds/${worldId}/commerce`, { credentials: "include" }),
        fetch(`/api/worlds/${worldId}/links`, { credentials: "include" }),
        fetch(`/api/worlds/${worldId}/npcs`),
        fetch("/api/world-assets/me", { credentials: "include" }),
      ]);

      if (!worldRes.ok) {
        if (worldRes.status === 404) setError("World not found");
        else if (worldRes.status === 401) {
          setError("Please sign in to edit");
          router.push(`/worlds/${worldId}`);
          return;
        } else setError("Failed to load world");
        setLoading(false);
        return;
      }

      const worldJson = await worldRes.json();
      const w = worldJson.world;
      if (!w) {
        setError("World not found");
        setLoading(false);
        return;
      }

      if (!w.canEdit) {
        setError("You can only edit your own worlds");
        router.push(`/worlds/${worldId}`);
        return;
      }

      setWorld({
        id: w.id,
        name: w.name,
        ownerId: w.ownerId,
        terrainSeed: w.terrainSeed ?? 42,
        ownerWallet: w.ownerWallet,
      });

      if (!dataRes.ok) {
        setData({
          world: { terrainSeed: w.terrainSeed ?? 42 },
          chunks: [],
          reservedZones: [],
        });
      } else {
        const dataJson = await dataRes.json();
        setData({
          world: dataJson.world ?? { terrainSeed: w.terrainSeed ?? 42 },
          chunks: dataJson.chunks ?? [],
          reservedZones: dataJson.reservedZones ?? [],
        });
      }

      if (zoneRes.ok) {
        const zoneJson = await zoneRes.json();
        setZones(zoneJson.zones ?? []);
      } else setZones([]);

      if (commerceRes.ok) {
        const commerceJson = await commerceRes.json();
        setCommerceNodes(commerceJson.nodes ?? []);
      } else setCommerceNodes([]);

      if (linksRes.ok) {
        const linksJson = await linksRes.json();
        setWorldLinks(linksJson.links ?? []);
      } else setWorldLinks([]);

      if (npcRes.ok) {
        const npcJson = await npcRes.json();
        setNpcs(npcJson.npcs ?? []);
      } else setNpcs([]);

      if (assetsRes.ok) {
        const assetsJson = await assetsRes.json();
        setOwnedAssets(
          (assetsJson.assets ?? []).map(
            (a: { id: string; slug?: string; name: string; category?: string; modelUrl?: string }) => ({
              id: a.id,
              slug: a.slug ?? a.id,
              name: a.name,
              category: a.category ?? "asset",
              modelUrl: a.modelUrl,
            })
          )
        );
      } else setOwnedAssets([]);
    } catch (e) {
      console.error("[WorldEditor] Fetch error", e);
      setError("Failed to load editor");
    } finally {
      setLoading(false);
    }
  }, [worldId, router, authHeaders]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  useEffect(() => {
    if (data?.chunks) {
      const p = chunksToPlacements(data.chunks);
      setPlacements(p);
      lastSavedPlacements.current = p;
    }
  }, [data?.chunks]);

  const refreshCommerce = useCallback(async () => {
    if (!worldId) return;
    try {
      const res = await fetch(`/api/worlds/${worldId}/commerce`, { credentials: "include" });
      if (res.ok) {
        const json = await res.json();
        setCommerceNodes(json.nodes ?? []);
      }
    } catch {
      // ignore
    }
  }, [worldId]);

  const refreshLinks = useCallback(async () => {
    if (!worldId) return;
    try {
      const res = await fetch(`/api/worlds/${worldId}/links`, { credentials: "include" });
      if (res.ok) {
        const json = await res.json();
        setWorldLinks(json.links ?? []);
      }
    } catch {
      // ignore
    }
  }, [worldId]);

  const refreshVenueNodes = useCallback(async () => {
    if (!worldId || !selectedId) return;
    setVenueNodesLoading(true);
    try {
      const res = await fetch(
        `/api/worlds/${worldId}/venue-nodes?placementId=${encodeURIComponent(selectedId)}`,
        { credentials: "include" }
      );
      if (res.ok) {
        const json = await res.json();
        setVenueNodes(json.nodes ?? []);
      } else {
        setVenueNodes([]);
      }
    } catch {
      setVenueNodes([]);
    } finally {
      setVenueNodesLoading(false);
    }
  }, [worldId, selectedId]);

  useEffect(() => {
    if (selectedId && isVenuePlacement) {
      refreshVenueNodes();
    } else {
      setVenueNodes([]);
      setVenueNodesLoading(false);
    }
  }, [selectedId, isVenuePlacement, refreshVenueNodes]);

  const handleTerrainClick = useCallback(
    (x: number, y: number, z: number) => {
      const selectedPlacement = placements.find((p) => p.id === selectedId) ?? null;
      if (placingVenueNode && selectedPlacement) {
        const seed = data?.world?.terrainSeed ?? world?.terrainSeed ?? 42;
        const h = terrainHeight(x, z, seed);
        setPendingVenueNodeWorldPosition([x, h, z]);
        setPlacingVenueNode(false);
        return;
      }
      if (movingVenueNodeId && selectedPlacement) {
        const seed = data?.world?.terrainSeed ?? world?.terrainSeed ?? 42;
        const h = terrainHeight(x, z, seed);
        const { posX, posY, posZ } = worldToNode(x, h, z, selectedPlacement);
        fetch(`/api/worlds/${worldId}/venue-nodes/${movingVenueNodeId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ posX, posY, posZ }),
        }).then((res) => {
          if (res.ok) refreshVenueNodes();
        });
        setMovingVenueNodeId(null);
        return;
      }
      if (addingCommerce) {
        const seed = data?.world?.terrainSeed ?? world?.terrainSeed ?? 42;
        const reservedZones = data?.reservedZones ?? [];
        if (isInReservedZone(x, z, reservedZones)) return;
        const h = terrainHeight(x, z, seed);
        setPendingCommercePosition([x, h, z]);
        return;
      }
      if (addingLink) {
        const seed = data?.world?.terrainSeed ?? world?.terrainSeed ?? 42;
        const reservedZones = data?.reservedZones ?? [];
        if (isInReservedZone(x, z, reservedZones)) return;
        const h = terrainHeight(x, z, seed);
        setPendingLinkPosition([x, h, z]);
        return;
      }
      if (selectedCommerceId) {
        const seed = data?.world?.terrainSeed ?? world?.terrainSeed ?? 42;
        const reservedZones = data?.reservedZones ?? [];
        if (isInReservedZone(x, z, reservedZones)) return;
        const h = terrainHeight(x, z, seed);
        const node = commerceNodes.find((n) => n.id === selectedCommerceId);
        const commercePlacement = (node?.placementJson as { rotation?: number[]; scale?: number[] }) ?? {};
        const placementJson = {
          position: [x, h, z],
          rotation: commercePlacement.rotation ?? [0, 0, 0],
          scale: commercePlacement.scale ?? [1, 1, 1],
        };
        fetch(`/api/worlds/${worldId}/commerce/${selectedCommerceId}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ placementJson }),
        }).then((res) => {
          if (res.ok) refreshCommerce();
        });
        return;
      }
      if (!selectedAssetId || !ownedAssetIds.has(selectedAssetId)) {
        setSelectedId(null);
        return;
      }
      const seed = data?.world?.terrainSeed ?? world?.terrainSeed ?? 42;
      const reservedZones = data?.reservedZones ?? [];
      if (isInReservedZone(x, z, reservedZones)) {
        setSelectedId(null);
        return;
      }
      const h = terrainHeight(x, z, seed);
      const id = crypto.randomUUID();
      const newPlacement: Placement = {
        id,
        assetId: selectedAssetId,
        position: [x, h, z],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        ownerLayer: "user",
      };
      if (getFreeInfrastructureAsset(newPlacement.assetId)) {
        if (infrastructureGridSnap) {
          newPlacement.position[0] =
            snapInfrastructurePosition(newPlacement.position[0]);
          newPlacement.position[2] =
            snapInfrastructurePosition(newPlacement.position[2]);
        }

        const preliminaryError = validateInfrastructureCollection(
          [...placements, newPlacement], reservedZones
        );

        if (preliminaryError) {
          setInfrastructureNotice(preliminaryError);
          return;
        }

        newPlacement.position[1] =
          infrastructureTerrainElevation(newPlacement, seed);

        const error = validateInfrastructureCollection(
          [...placements, newPlacement], reservedZones
        );

        if (error) {
          setInfrastructureNotice(error);
          return;
        }

        setInfrastructureNotice(null);
      }

      setPlacements((prev) => [...prev, newPlacement]);
      setSelectedId(id);
    },
    [
      placingVenueNode,
      movingVenueNodeId,
      placements,
      selectedId,
      worldId,
      refreshVenueNodes,
      addingCommerce,
      addingLink,
      selectedCommerceId,
      commerceNodes,
      refreshCommerce,
      selectedAssetId,
      infrastructureGridSnap,
      ownedAssetIds,
      data?.world?.terrainSeed,
      data?.reservedZones,
      world?.terrainSeed,
    ]
  );

  const handlePlacementSelect = useCallback((id: string) => {
    setInfrastructureNotice(null);
    setSelectedAssetId(null);
    setSelectedId(id);
    setSelectedCommerceId(null);
    setSelectedVenueNodeId(null);
  }, []);

  const handlePlacementMove = (
    id: string, x: number, z: number
  ) => {
    if (saving || publishing) return;

    const result = moveMemberPlacement(
      placements,
      id,
      x,
      z,
      data?.world?.terrainSeed ?? world?.terrainSeed ?? 42,
      data?.reservedZones ?? [],
      ownedAssetIds,
      infrastructureGridSnap
    );

    setInfrastructureNotice(result.error);

    if (!result.error) {
      setPlacements(current => {
        const updated = moveMemberPlacement(
          current,
          id,
          x,
          z,
          data?.world?.terrainSeed ?? world?.terrainSeed ?? 42,
          data?.reservedZones ?? [],
          ownedAssetIds,
          infrastructureGridSnap
        );

        return updated.error ? current : updated.placements;
      });
    }
  };

  const handleCommerceNodeSelect = useCallback((id: string) => {
    setSelectedCommerceId(id);
    setSelectedId(null);
    setSelectedVenueNodeId(null);
  }, []);

  const handleVenueNodeSelect = useCallback((node: VenueInteriorNode) => {
    setSelectedVenueNodeId(node.id);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement &&
        e.target.closest(
          'input, textarea, select, [contenteditable="true"]'
        )) return;
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        if (selectedVenueNodeId) {
          fetch(`/api/worlds/${worldId}/venue-nodes/${selectedVenueNodeId}`, {
            method: "DELETE",
            credentials: "include",
          }).then((res) => {
            if (res.ok) refreshVenueNodes();
          });
          setSelectedVenueNodeId(null);
        } else if (selectedId) {
          setPlacements((prev) => prev.filter((p) => p.id !== selectedId));
          setSelectedId(null);
        } else if (selectedCommerceId) {
          fetch(`/api/worlds/${worldId}/commerce/${selectedCommerceId}`, {
            method: "DELETE",
            credentials: "include",
          }).then((res) => {
            if (res.ok) refreshCommerce();
          });
          setSelectedCommerceId(null);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedId, selectedCommerceId, selectedVenueNodeId, worldId, refreshCommerce, refreshVenueNodes]);

  const handleSaveDraft = useCallback(async () => {
    if (!worldId || saving || publishing) return;
    setOperationError(null);
    setSaving(true);
    setSaveSuccess(false);
    try {
      const chunks = placementsToChunks(placements);
      const res = await fetch(`/api/worlds/${worldId}/draft`, {
        method: "PUT",
        headers: await authHeadersWithSign(),
        credentials: "include",
        body: JSON.stringify({ chunks }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error ?? "Failed to save draft");
      }
      lastSavedPlacements.current = [...placements];
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 2000);
    } catch (e) {
      console.error("[WorldEditor] Save error", e);
      setOperationError(String((e as Error).message));
    } finally {
      setSaving(false);
    }
  }, [worldId, placements, saving, publishing, authHeadersWithSign]);

  const handlePublish = useCallback(async () => {
    if (!worldId || publishing || saving || hasUnsavedChanges) return;
    setOperationError(null);
    setPublishing(true);
    setPublishSuccess(false);
    setPublishedShareUrl(null);
    try {
      const res = await fetch(`/api/worlds/${worldId}/publish`, {
        method: "POST",
        credentials: "include",
        headers: await authHeadersWithSign(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to publish");
      }
      setPublishSuccess(true);
      setPublishedShareUrl(data.shareUrl ?? (typeof window !== "undefined" ? `${window.location.origin}/worlds/${worldId}` : null));
      setTimeout(() => {
        setPublishSuccess(false);
        setPublishedShareUrl(null);
      }, 15000);
    } catch (e) {
      console.error("[WorldEditor] Publish error", e);
      setOperationError(String((e as Error).message));
    } finally {
      setPublishing(false);
    }
  }, [worldId, publishing, saving, hasUnsavedChanges, authHeadersWithSign]);

  if (loading) {
    return (
      <div
        style={{
          width: "100vw",
          height: "100vh",
          background: "#6ab8d4",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <div style={{ textAlign: "center" }}>
          <div
            style={{
              width: 48,
              height: 48,
              border: "3px solid #10b981",
              borderTopColor: "transparent",
              borderRadius: "50%",
              animation: "spin 1s linear infinite",
              margin: "0 auto 16px",
            }}
          />
          <p style={{ color: "#10b981", fontFamily: "system-ui", fontSize: 16, fontWeight: 600 }}>
            Loading editor...
          </p>
          <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
        </div>
      </div>
    );
  }

  if (error || !world) {
    return (
      <div
        style={{
          minHeight: "100vh",
          background: "linear-gradient(135deg, #0a1628 0%, #1a2d4a 100%)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          flexDirection: "column",
          gap: 16,
          fontFamily: "system-ui",
        }}
      >
        <p style={{ color: "#e74c3c", fontSize: 18 }}>{error ?? "World not found"}</p>
        <Link
          href="/worlds"
          style={{
            color: "#5a9fd4",
            textDecoration: "none",
            fontSize: 14,
          }}
        >
          ← Back to World Explorer
        </Link>
      </div>
    );
  }

  const terrainSeed = data?.world?.terrainSeed ?? world.terrainSeed ?? 42;
  const reservedZones = data?.reservedZones ?? [];

  const assetMap = Object.fromEntries(
    placeableAssets.map((a) => [a.id, { modelUrl: a.modelUrl, category: a.category }])
  );

  return (
    <div className="world-studio">
      <header className="world-studio-header">
        <div className="world-studio-brand">
          <Link href="/worlds">WORLD EXPLORER</Link>
          <span>{world.name}</span>
        </div>
        <div className="world-studio-header-actions">
          <button type="button"
            aria-expanded={!leftCollapsed}
            onClick={() => setLeftCollapsed(v => !v)}>
            {leftCollapsed ? "Show library" : "Hide library"}
          </button>
          <button type="button"
            aria-expanded={!rightCollapsed}
            onClick={() => setRightCollapsed(v => !v)}>
            {rightCollapsed ? "Show controls" : "Hide controls"}
          </button>
          <Link href={`/worlds/${worldId}`}>View World</Link>
        </div>
      </header>

      {operationError && (
        <div className="world-studio-operation-error" role="alert">
          <span>{operationError}</span>
          <button type="button" onClick={() => setOperationError(null)}>
            Dismiss
          </button>
        </div>
      )}

      <div className="world-studio-workspace"
        data-left-collapsed={leftCollapsed}
        data-right-collapsed={rightCollapsed}>

        <aside className="world-studio-sidebar world-studio-left"
          hidden={leftCollapsed}>
          <h2>Creation Library</h2>
          {selectedAssetId &&
            getFreeInfrastructureAsset(selectedAssetId) && (
              <div className="world-studio-placement-mode">
                <span>
                  Placement mode: {
                    getFreeInfrastructureAsset(selectedAssetId)?.name
                  }
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedAssetId(null)}
                >
                  Exit placement
                </button>
              </div>
            )}

                <EditorNavBar
        embedded
        activeTab={editorNavTab}
        onTabChange={setEditorNavTab}
        assetsCount={ownedAssets.length}
        commerceCount={commerceNodes.length}
        portalsCount={worldLinks.length}
        panelContent={
          editorNavTab === "assets" ? (
            <OwnedAssetLibrary
              showFreeInfrastructure
              assets={ownedAssets}
              selectedAssetId={selectedAssetId}
              onSelectAsset={setSelectedAssetId}
              loading={false}
              onAssetPurchased={fetchAll}
              embedded
            />
          ) : editorNavTab === "interior" ? (
            <BuildingInteriorEditor key={selectedPlacement?.id??'none'} modelUrl={selectedAsset?.modelUrl} placement={selectedAsset?.modelUrl&&storefrontForModel(selectedAsset.modelUrl)?selectedPlacement:null}
              onChange={items=>{setPlacements(previous=>previous.map(p=>p.id===selectedId?{...p,interior:items}:p))}}/>
          ) : editorNavTab === "commerce" ? (
            <CommerceEditorPanel
              worldId={worldId}
              nodes={commerceNodes}
              selectedNodeId={selectedCommerceId}
              addingCommerce={addingCommerce}
              onSelectNode={setSelectedCommerceId}
              onAddingCommerce={setAddingCommerce}
              onNodesChange={refreshCommerce}
              embedded
            />
          ) : editorNavTab === "portals" ? (
            <LinksEditorPanel
              worldId={worldId}
              links={worldLinks}
              addingLink={addingLink}
              onSelectLink={() => {}}
              onAddingLink={setAddingLink}
              onLinksChange={refreshLinks}
              embedded
            />
          ) : editorNavTab === "venue" ? (
            isVenuePlacement && selectedPlacement ? (
              <VenueInteriorNodePanel
                worldId={worldId}
                placementId={selectedPlacement.id}
                placement={selectedPlacement}
                placementSummary={{
                  assetId: selectedPlacement.assetId,
                  position: selectedPlacement.position,
                }}
                assetSummary={{
                  name: selectedAsset?.name,
                  category: selectedAsset?.category,
                }}
                nodes={venueNodes}
                loading={venueNodesLoading}
                selectedVenueNodeId={selectedVenueNodeId}
                onSelectVenueNode={setSelectedVenueNodeId}
                pendingVenueNodeWorldPosition={pendingVenueNodeWorldPosition}
                onClearPendingPosition={() => setPendingVenueNodeWorldPosition(null)}
                placingVenueNode={placingVenueNode}
                onPlaceVisually={() => setPlacingVenueNode(true)}
                onCancelPlaceVisually={() => setPlacingVenueNode(false)}
                movingVenueNodeId={movingVenueNodeId}
                onMoveNode={(n) => setMovingVenueNodeId(n.id)}
                onCancelMoveNode={() => setMovingVenueNodeId(null)}
                onRefresh={refreshVenueNodes}
                embedded
              />
            ) : (
              <div
                style={{
                  padding: 24,
                  color: "rgba(224,244,255,0.6)",
                  fontSize: 13,
                  textAlign: "center",
                }}
              >
                Select a venue in the scene to manage interior nodes.
              </div>
            )
          ) : null
        }
      />


        </aside>

        <main className="world-studio-preview">
          <div className="world-studio-preview-label">
            LIVE WORLD PREVIEW
          </div>
      <Canvas
        shadows
        camera={{ position: [0, 28, 65], fov: 55, near: 0.1, far: 500 }}
        gl={{
          antialias: true,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.1,
        }}
        scene={{ background: new THREE.Color("#6ab8d4") }}
        dpr={[1, 2]}
        style={{ position: "absolute", inset: 0 }}
      >
        <Suspense fallback={null}>
          <EditorScene
            terrainSeed={terrainSeed}
            zones={zones}
            placements={placements}
            commerceNodes={commerceNodes}
            venueNodes={venueNodes}
            selectedVenuePlacement={isVenuePlacement ? selectedPlacement : null}
            selectedVenueNodeId={selectedVenueNodeId}
            draftVenueNodePosition={pendingVenueNodeWorldPosition}
            worldLinks={worldLinks}
            npcs={npcs}
            selectedId={selectedId}
            selectedCommerceId={selectedCommerceId}
            assetMap={assetMap}
            onTerrainClick={handleTerrainClick}
            onPlacementSelect={handlePlacementSelect}
            onPlacementMove={handlePlacementMove}
            movementEnabled={!saving && !publishing &&
              !placingVenueNode && !movingVenueNodeId &&
              !addingCommerce && !addingLink &&
              !selectedAssetId}
            onCommerceNodeSelect={handleCommerceNodeSelect}
            onVenueNodeSelect={handleVenueNodeSelect}
          />
        </Suspense>
      </Canvas>
        </main>

        <aside className="world-studio-sidebar world-studio-right"
          hidden={rightCollapsed}>
          <h2>World Controls</h2>
          {infrastructureNotice && (
            <div className="world-studio-transform-error" role="alert">
              {infrastructureNotice}
              <button type="button"
                onClick={() => setInfrastructureNotice(null)}>
                Dismiss
              </button>
            </div>
          )}

          <section className="world-studio-section">
            <h3>Selected Object</h3>
            {selectedPlacement ? (
              <>
                <strong>{selectedAsset?.name ?? "Selected asset"}</strong>
                <p>Position: {selectedPlacement.position.map(
                  value => value.toFixed(1)
                ).join(" / ")}</p>
                {getFreeInfrastructureAsset(selectedPlacement.assetId) && (
                  <InfrastructureTransformPanel
                    key={selectedPlacement.id}
                    placement={selectedPlacement}
                    gridSnap={infrastructureGridSnap}
                    onGridSnapChange={setInfrastructureGridSnap}
                    onApply={(candidate, align, duplicate) => {
                      if (saving || publishing) {
                        return "Wait for the current operation to finish.";
                      }

                      const next: Placement = {
                        ...candidate,
                        id: duplicate
                          ? crypto.randomUUID()
                          : selectedPlacement.id,
                        assetId: selectedPlacement.assetId,
                        ownerLayer: "user",
                      };

                      const buildCollection = () => duplicate
                        ? [...placements, next]
                        : placements.map(item =>
                            item.id === selectedPlacement.id ? next : item
                          );

                      const preliminaryError =
                        validateInfrastructureCollection(
                          buildCollection(), reservedZones
                        );

                      if (preliminaryError) return preliminaryError;

                      if (align) {
                        next.position = [
                          next.position[0],
                          infrastructureTerrainElevation(next, terrainSeed),
                          next.position[2],
                        ];
                      }

                      const error = validateInfrastructureCollection(
                        buildCollection(), reservedZones
                      );

                      if (error) return error;

                      setPlacements(buildCollection());
                      setSelectedId(next.id);
                      setInfrastructureNotice(null);
                      return null;
                    }}
                  />
                )}

                <button type="button" onClick={() => {
                  setPlacements(previous => previous.filter(
                    item => item.id !== selectedPlacement.id
                  ));
                  setSelectedId(null);
                }}>Remove selected object</button>
              </>
            ) : (
              <p>Select an object in the preview to edit it.</p>
            )}
          </section>

          <section className="world-studio-section">
            <h3>World Statistics</h3>
            <p>Objects: {placements.length}</p>
            <p>Commerce: {commerceNodes.length}</p>
            <p>Portals: {worldLinks.length}</p>
          </section>

          <section className="world-studio-section">
            <h3>Save &amp; Publish</h3>
                  <div className="world-studio-save">
        {world && !world.ownerWallet && (
          walletAddress ? (
            /^0x[a-fA-F0-9]{40}$/.test(walletAddress) ? (
              <button
                type="button"
                onClick={async () => {
                  setLinkingWallet(true);
                  try {
                    const r = await fetch(`/api/worlds/${worldId}`, {
                      method: "PATCH",
                      headers: authHeaders(),
                      credentials: "include",
                      body: JSON.stringify({ ownerWallet: walletAddress }),
                    });
                    if (r.ok) {
                      setWorld((prev) => (prev ? { ...prev, ownerWallet: walletAddress } : prev));
                      fetchAll();
                    }
                  } finally {
                    setLinkingWallet(false);
                  }
                }}
                disabled={linkingWallet}
                style={{
                  padding: "4px 12px",
                  fontSize: 11,
                  background: "rgba(16,185,129,0.2)",
                  border: "1px solid rgba(16,185,129,0.5)",
                  borderRadius: 6,
                  color: "#6ee7b7",
                  cursor: linkingWallet ? "wait" : "pointer",
                }}
              >
                {linkingWallet ? "Linking..." : "Link wallet for NFT ownership"}
              </button>
            ) : (
              <span style={{ fontSize: 11, color: "rgba(248,250,252,0.7)" }}>
                Connect an EVM wallet (MetaMask) for NFT ownership
              </span>
            )
          ) : null
        )}
        <DraftSaveBar
          embedded
          worldId={worldId}
          worldName={world.name}
          hasUnsavedChanges={hasUnsavedChanges}
          saving={saving}
          publishing={publishing}
          onSaveDraft={handleSaveDraft}
          onPublish={handlePublish}
        />
      </div>


          </section>
        </aside>
      </div>

      {pendingCommercePosition && (
        <CommerceCreateModal
          worldId={worldId}
          position={pendingCommercePosition}
          onCreated={() => {
            setPendingCommercePosition(null);
            setAddingCommerce(false);
            refreshCommerce();
          }}
          onCancel={() => setPendingCommercePosition(null)}
        />
      )}

      {pendingLinkPosition && (
        <LinkCreateModal
          worldId={worldId}
          position={pendingLinkPosition}
          onCreated={() => {
            setPendingLinkPosition(null);
            setAddingLink(false);
            refreshLinks();
          }}
          onCancel={() => setPendingLinkPosition(null)}
        />
      )}

      {(saveSuccess || publishSuccess) && (
        <div
          style={{
            position: "absolute",
            top: 18,
            left: "50%",
            transform: "translateX(-50%)",
            background: "rgba(16,185,129,0.95)",
            color: "#fff",
            padding: "12px 24px",
            borderRadius: 8,
            fontSize: 14,
            fontWeight: 600,
            zIndex: 20,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 8,
            maxWidth: "90vw",
          }}
        >
          {saveSuccess ? "Draft saved!" : "Published!"}
          {publishSuccess && publishedShareUrl && (
            <div style={{ fontSize: 12, fontWeight: 400, display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
              <span style={{ opacity: 0.9 }}>Shareable link:</span>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <input
                  type="text"
                  readOnly
                  value={publishedShareUrl}
                  onClick={(e) => (e.target as HTMLInputElement).select()}
                  style={{
                    padding: "6px 10px",
                    background: "rgba(0,0,0,0.2)",
                    border: "1px solid rgba(255,255,255,0.3)",
                    borderRadius: 4,
                    color: "#fff",
                    fontSize: 12,
                    width: 280,
                  }}
                />
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(publishedShareUrl);
                    alert("Link copied to clipboard!");
                  }}
                  style={{
                    padding: "6px 12px",
                    background: "rgba(255,255,255,0.25)",
                    border: "1px solid rgba(255,255,255,0.5)",
                    borderRadius: 4,
                    color: "#fff",
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  Copy link
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <div
        style={{
          position: "absolute",
          top: 18,
          right: 18,
          background: "rgba(10,20,40,0.75)",
          backdropFilter: "blur(6px)",
          border: "1px solid rgba(42,111,189,0.4)",
          borderRadius: 8,
          padding: "6px 14px",
          zIndex: 10,
        }}
      >
        <span style={{ color: "#10b981", fontFamily: "system-ui", fontSize: 12, fontWeight: 600 }}>
          Edit mode • {placements.length} objects • {commerceNodes.length} commerce • {worldLinks.length} portals
        </span>
      </div>
    </div>
  );
}


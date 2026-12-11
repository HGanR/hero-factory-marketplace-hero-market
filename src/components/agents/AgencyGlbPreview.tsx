"use client";

import React, { Suspense, useEffect, useMemo, useState, useRef } from "react";
import { Canvas } from "@react-three/fiber";
import { OrbitControls, useGLTF, useAnimations, Bounds, GizmoHelper, GizmoViewport, TransformControls } from "@react-three/drei";
import { SkeletonHelper, Bone, Object3D, AnimationClip, PropertyBinding, Mesh, LineBasicMaterial } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { AlertCircle, Loader2 } from "lucide-react";

function Model({ url, clip, playing, onClips, skeleton, mode, boneIndex, onBones, imported, skeletonOnly }: { url: string; clip: number; playing: boolean; onClips: (names: string[]) => void; skeleton: boolean; mode: "translate" | "rotate" | "scale" | "view"; boneIndex: number; onBones: (names: string[]) => void; imported: AnimationClip[]; skeletonOnly: boolean }) {
  const gltf = useGLTF(url);
  const { mixer } = useAnimations(gltf.animations, gltf.scene);
  const available = useMemo(() => [...gltf.animations, ...imported.filter(a => a.tracks.length > 0 && a.tracks.every(t => { try { const p = PropertyBinding.parseTrackName(t.name); const node = PropertyBinding.findNode(gltf.scene, p.nodeName); return !!node && (node as Bone).isBone && !p.objectName && ["position", "quaternion", "scale"].includes(p.propertyName); } catch { return false; } }))], [gltf.animations, gltf.scene, imported]);
  const active = useRef<ReturnType<typeof mixer.clipAction> | null>(null);
  useEffect(() => { onClips(available.map((a, i) => a.name || `Animation ${i + 1}`)); }, [available, onClips]);
  useEffect(() => {
    const animation = available[clip];
    if (!animation) return;
    const action = mixer.clipAction(animation, gltf.scene);
    active.current = action;
    action.reset().play();
    return () => { action.stop(); active.current = null; };
  }, [clip, available, gltf.scene, mixer]);
  useEffect(() => { if (active.current) active.current.paused = !playing; }, [playing, clip, mixer]);
  const bones = useMemo(() => { const list: Bone[] = []; gltf.scene.traverse(o => { if ((o as Bone).isBone) list.push(o as Bone); }); return list; }, [gltf.scene]);
  useEffect(() => { onBones(bones.map((b,i) => b.name || `Bone ${i+1}`)); }, [bones,onBones]);
  const helper = useMemo(() => { if (!skeleton || !bones.length) return null; const h = new SkeletonHelper(gltf.scene); const m = h.material as LineBasicMaterial; m.depthTest = false; m.depthWrite = false; h.frustumCulled = false; h.renderOrder = 100; return h; }, [skeleton,bones,gltf.scene]);
  useEffect(() => { const meshes: { mesh: Mesh; visible: boolean }[] = []; if (skeletonOnly) gltf.scene.traverse(o => { if ((o as Mesh).isMesh) { meshes.push({mesh:o as Mesh,visible:o.visible}); o.visible=false; } }); return () => { meshes.forEach(({mesh,visible}) => { mesh.visible=visible; }); }; }, [gltf.scene,skeletonOnly]);
  useEffect(() => () => { helper?.dispose(); }, [helper]);
  const target: Object3D | undefined = skeleton ? bones[boneIndex] : gltf.scene;
  return <><primitive object={gltf.scene} />{helper && <primitive object={helper} />}{!playing && mode !== "view" && target && <TransformControls object={target} mode={mode} />}</>;
}

class PreviewErrorBoundary extends React.Component<
  { fallback: (message: string) => React.ReactNode; children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  state = { hasError: false, message: "" };
  static getDerivedStateFromError() {
    return { hasError: true, message: "" };
  }
  componentDidCatch(err: any) {
    console.error("GlbPreview render error:", err);
    const msg = err instanceof Error ? err.message : String(err);
    this.setState({ message: msg });
  }
  render() {
    if (this.state.hasError) return this.props.fallback(this.state.message);
    return this.props.children;
  }
}

export function AgentGlbPreview({
  file,
  heightClassName = "h-64",
  className = "",
  animationImport = false,
}: {
  file: File | null;
  heightClassName?: string;
  className?: string;
  animationImport?: boolean;
}) {
  const [imported, setImported] = useState<AnimationClip[]>([]);
  const [importMessage, setImportMessage] = useState("");
  const [importBusy, setImportBusy] = useState(false);
  const [skeleton, setSkeleton] = useState(false);
  const [skeletonOnly, setSkeletonOnly] = useState(false);
  const [bones, setBones] = useState<string[]>([]);
  const [boneIndex, setBoneIndex] = useState(0);
  const [mode, setMode] = useState<"view" | "translate" | "rotate" | "scale">("view");
  const [clips, setClips] = useState<string[]>([]);
  const [clip, setClip] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);

  useEffect(() => {
    setClips([]); setClip(0); setPlaying(false); setBones([]); setBoneIndex(0); setSkeleton(false); setSkeletonOnly(false); setMode("view");
    if (!file) {
      setObjectUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setObjectUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file]);

  const canRender = useMemo(() => !!file && !!objectUrl, [file, objectUrl]);

  return (
    <div className="space-y-2">
    <div
      className={[
        heightClassName,
        "w-full rounded-lg border border-slate-700 bg-slate-900/50 overflow-hidden",
        className,
      ].join(" ")}
    >
      {!file ? (
        <div className="flex items-center justify-center h-full">
          <p className="text-xs text-slate-500">Select a .glb/.gltf file to preview</p>
        </div>
      ) : null}

      {canRender ? (
        <PreviewErrorBoundary key={objectUrl}
          fallback={(message) => (
            <div className="flex items-center justify-center h-full p-4">
              <div className="flex flex-col items-center gap-2 text-center">
                <AlertCircle className="h-6 w-6 text-red-400" />
                <p className="text-xs text-red-300 break-words">{message || "Failed to render model."}</p>
              </div>
            </div>
          )}
        >
          <Suspense
            fallback={
              <div className="flex items-center justify-center h-full">
                <div className="flex flex-col items-center gap-2">
                  <Loader2 className="h-6 w-6 animate-spin text-cyan-400" />
                  <p className="text-xs text-slate-400">Loading model…</p>
                </div>
              </div>
            }
          >
            <Canvas camera={{ position: [2.4, 1.8, 2.4], fov: 45 }}>
              <ambientLight intensity={0.8} />
              <directionalLight position={[5, 8, 5]} intensity={1.1} />
              <Bounds fit clip margin={1.2}>
                <Model url={objectUrl!} clip={clip} playing={playing} onClips={setClips} skeleton={skeleton} mode={mode} boneIndex={boneIndex} onBones={setBones} imported={imported} skeletonOnly={skeleton && skeletonOnly} />
              </Bounds>
              <OrbitControls makeDefault enablePan />
              <GizmoHelper alignment="top-right" margin={[72,72]}><GizmoViewport axisColors={["#ef4444","#22c55e","#38bdf8"]} labelColor="white" /></GizmoHelper>
            </Canvas>
          </Suspense>
        </PreviewErrorBoundary>
      ) : null}
    </div>
    {canRender && <div className="flex flex-wrap items-center gap-2 rounded-lg border border-cyan-400/50 bg-slate-950/80 p-2">
      {(["view","translate","rotate","scale"] as const).map(m => <button key={m} type="button" aria-pressed={mode===m} onClick={()=>{setPlaying(false);setMode(m)}} className={`rounded border px-2 py-1 text-xs ${mode===m?"border-cyan-300 bg-cyan-500/30":"border-cyan-800"}`}>{m==="translate"?"Move":m[0].toUpperCase()+m.slice(1)}</button>)}
      <button type="button" aria-pressed={skeleton} disabled={!bones.length} onClick={()=>{setPlaying(false);setSkeleton(v=>!v);setMode("rotate")}} className="rounded border border-cyan-400 px-2 py-1 text-xs disabled:opacity-40">Skeleton</button>
      {skeleton && <button type="button" aria-pressed={skeletonOnly} onClick={()=>setSkeletonOnly(v=>!v)} className="rounded border border-cyan-400 px-2 py-1 text-xs">{skeletonOnly?"Show avatar":"Skeleton only"}</button>}
      {skeleton && <select aria-label="Select bone" className="max-w-full rounded bg-slate-900 p-1 text-xs" value={boneIndex} onChange={e=>setBoneIndex(Number(e.target.value))}>{bones.map((b,i)=><option key={i} value={i}>{b}</option>)}</select>}
      {!bones.length && <span className="text-xs text-slate-400">No skeletal bones detected.</span>}
    </div>}
    {animationImport && <section className="space-y-2 rounded-lg border border-cyan-500/60 bg-slate-950/80 p-3">
      <h3 className="text-sm font-semibold text-cyan-100">Animation Presets / Import</h3>
      <p className="text-xs text-slate-300">Download licensed GLB motion packs, then import a self-contained GLB. Only clips with matching bone names and supported transform tracks appear in the animation selector. Retargeting is not yet supported.</p>
      <div className="flex flex-wrap gap-3 text-xs text-cyan-300">
        <a href="https://quaternius.com/packs/universalanimationlibrary.html" target="_blank" rel="noreferrer">Quaternius Library 1</a>
        <a href="https://quaternius.com/packs/universalanimationlibrary2.html" target="_blank" rel="noreferrer">Quaternius Library 2</a>
      </div>
      <input aria-label="Import GLB animation" type="file" accept=".glb" disabled={importBusy || !canRender} className="block max-w-full text-xs text-slate-200" onChange={async e => {
        const f = e.currentTarget.files?.[0]; e.currentTarget.value = ""; if (!f) return;
        if (!f.name.toLowerCase().endsWith(".glb") || f.size > 50 * 1024 * 1024) { setImportMessage("Choose a GLB under 50 MB."); return; }
        setImportBusy(true); setImportMessage(""); setPlaying(false);
        try {
          const data = await f.arrayBuffer();
          const view = new DataView(data);
          if (data.byteLength < 20 || view.getUint32(0,true) !== 0x46546c67 || view.getUint32(4,true) !== 2 || view.getUint32(16,true) !== 0x4e4f534a || view.getUint32(12,true) > data.byteLength-20) throw new Error("Invalid GLB");
          const json = JSON.parse(new TextDecoder().decode(new Uint8Array(data,20,view.getUint32(12,true))));
          if ([...(json.buffers || []), ...(json.images || [])].some((v: {uri?: string}) => v.uri)) throw new Error("External resources are not supported");
          const asset = await new GLTFLoader().parseAsync(data, "");
          const motions = asset.animations.map((a,i) => { const c = a.clone(); c.name = f.name + " / " + (a.name || ("Motion " + (i+1))); return c; });
          setImported(old => [...old, ...motions]); setImportMessage(motions.length + " clips read. Compatible clips appear in the selector; imports are temporary.");
        } catch { setImportMessage("Could not import this self-contained GLB."); } finally { setImportBusy(false); }
      }} />
      {importMessage && <p role="status" className="text-xs text-cyan-200">{importMessage}</p>}
      <button type="button" onClick={()=>{setPlaying(false);setClip(0);setImported([]);setImportMessage("");}} className="text-xs text-cyan-300">Clear imported clips</button>
    </section>}
    {clips.length > 0 ? <div className="flex flex-wrap items-center gap-2">
      <label className="text-sm text-slate-200">Animation <select className="ml-2 bg-slate-900 text-white rounded p-2" value={clip} onChange={e => setClip(Number(e.target.value))}>{clips.map((name, i) => <option key={i} value={i}>{name}</option>)}</select></label>
      <button type="button" className="rounded border border-cyan-500 px-3 py-2 text-cyan-200" onClick={() => setPlaying(p => !p)}>{playing ? "Pause" : "Play"}</button>
    </div> : file && <p className="text-xs text-slate-400">Animation controls appear when embedded clips are detected.</p>}
    </div>
  );
}

export default AgentGlbPreview;






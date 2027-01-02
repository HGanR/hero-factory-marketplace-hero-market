"use client";
import { createPortal } from "react-dom";

import React, { Suspense, useEffect, useMemo, useState, useRef } from "react";
import { Canvas } from "@react-three/fiber";
import { OrbitControls, useGLTF, useAnimations, Bounds, GizmoHelper, GizmoViewport, TransformControls } from "@react-three/drei";
import { SkeletonHelper, Bone, Object3D, AnimationClip, PropertyBinding, Mesh, LineBasicMaterial, Vector3, Quaternion, VectorKeyframeTrack, QuaternionKeyframeTrack } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { AlertCircle, Loader2 } from "lucide-react";

type Pose = { position: number[]; quaternion: number[]; scale: number[] };
type Key = { frame: number; pose: Pose[] };
type Rig = { capture: () => Pose[]; apply: (keys: Key[], frame: number) => void; reset: () => void };
function Model({ url, clip, playing, onClips, onCompatible, skeleton, mode, boneIndex, onBones, imported, skeletonOnly, editing, rigRef, onRecord }: { url: string; clip: number; playing: boolean; onClips: (names: string[]) => void; onCompatible: (clips: AnimationClip[]) => void; skeleton: boolean; mode: "translate" | "rotate" | "scale" | "view"; boneIndex: number; onBones: (names: string[]) => void; imported: AnimationClip[]; skeletonOnly: boolean; editing: boolean; rigRef: React.MutableRefObject<Rig | null>; onRecord: () => void }) {
  const gltf = useGLTF(url);
  const { mixer } = useAnimations(gltf.animations, gltf.scene);
  const available = useMemo(() => [...gltf.animations, ...imported.filter(a => a.tracks.length > 0 && a.tracks.every(t => { try { const p = PropertyBinding.parseTrackName(t.name); const node = PropertyBinding.findNode(gltf.scene, p.nodeName); return !!node && (node as Bone).isBone && !p.objectName && ["position", "quaternion", "scale"].includes(p.propertyName); } catch { return false; } }))], [gltf.animations, gltf.scene, imported]);
  const active = useRef<ReturnType<typeof mixer.clipAction> | null>(null);
  useEffect(() => { onClips(available.map((a, i) => a.name || `Animation ${i + 1}`)); onCompatible(available.slice(gltf.animations.length)); }, [available, onClips, onCompatible, gltf.animations.length]);
  useEffect(() => {
    const animation = available[clip];
    if (!animation || editing) return;
    const action = mixer.clipAction(animation, gltf.scene);
    active.current = action;
    action.reset().play();
    return () => { action.stop(); active.current = null; };
  }, [clip, available, gltf.scene, mixer, editing]);
  useEffect(() => { if (active.current) active.current.paused = !playing; }, [playing, clip, mixer]);
  const bones = useMemo(() => { const list: Bone[] = []; gltf.scene.traverse(o => { if ((o as Bone).isBone) list.push(o as Bone); }); return list; }, [gltf.scene]);
  useEffect(() => { onBones(bones.map((b,i) => b.name || `Bone ${i+1}`)); }, [bones,onBones]);
  const capture = () => bones.map(b => ({position:b.position.toArray(), quaternion:b.quaternion.toArray(), scale:b.scale.toArray()}));
  const initial = useMemo(() => capture(), [bones]);
  useEffect(() => {
    const apply = (keys: Key[], frame: number) => {
      if (!keys.length) return;
      const a = [...keys].reverse().find(k=>k.frame<=frame) || keys[0];
      const b = keys.find(k=>k.frame>=frame) || keys[keys.length-1];
      const t = a.frame===b.frame ? 0 : (frame-a.frame)/(b.frame-a.frame);
      bones.forEach((bone,i)=>{
        bone.position.fromArray(a.pose[i].position).lerp(new Vector3().fromArray(b.pose[i].position),t);
        bone.quaternion.fromArray(a.pose[i].quaternion).slerp(new Quaternion().fromArray(b.pose[i].quaternion),t);
        bone.scale.fromArray(a.pose[i].scale).lerp(new Vector3().fromArray(b.pose[i].scale),t);
      });
      gltf.scene.updateMatrixWorld(true);
    };
    rigRef.current = {capture,apply,reset:()=>apply([{frame:0,pose:initial}],0)};
    return ()=>{rigRef.current=null};
  }, [bones, initial, gltf.scene, rigRef]);
  const helper = useMemo(() => { if (!skeleton || !bones.length) return null; const h = new SkeletonHelper(gltf.scene); const m = h.material as LineBasicMaterial; m.depthTest = false; m.depthWrite = false; h.frustumCulled = false; h.renderOrder = 100; return h; }, [skeleton,bones,gltf.scene]);
  useEffect(() => { const meshes: { mesh: Mesh; visible: boolean }[] = []; if (skeletonOnly) gltf.scene.traverse(o => { if ((o as Mesh).isMesh) { meshes.push({mesh:o as Mesh,visible:o.visible}); o.visible=false; } }); return () => { meshes.forEach(({mesh,visible}) => { mesh.visible=visible; }); }; }, [gltf.scene,skeletonOnly]);
  useEffect(() => () => { helper?.dispose(); }, [helper]);
  const target: Object3D | undefined = skeleton ? bones[boneIndex] : gltf.scene;
  return <><primitive object={gltf.scene} />{helper && <primitive object={helper} />}{!playing && mode !== "view" && target && <TransformControls object={target} mode={mode} onMouseUp={onRecord} />}</>;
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
  onAddAnimation,
  disabled = false,
}: {
  file: File | null;
  heightClassName?: string;
  className?: string;
  animationImport?: boolean;
  onAddAnimation?: (animation: AnimationClip) => Promise<void>;
  disabled?: boolean;
}) {
  const [rail,setRail]=useState<HTMLElement|null>(null);
  useEffect(()=>{setRail(document.getElementById("agency-left-controls"));},[]);
  const rigRef = useRef<Rig | null>(null);
  const [editing,setEditing] = useState(false);
  const [record,setRecord] = useState(false);
  const [keys,setKeys] = useState<Key[]>([]);
  const [frame,setFrame] = useState(0);
  const [preview,setPreview] = useState(false);
  const [name,setName] = useState("");
  const [notice,setNotice] = useState("");
  const insert = () => {
    const pose=rigRef.current?.capture(); if(!pose?.length) return;
    setKeys(old=>[...old.filter(k=>k.frame!==frame),{frame,pose}].sort((a,b)=>a.frame-b.frame));
  };
  const seek = (f:number) => {setFrame(f);rigRef.current?.apply(keys,f);};
  useEffect(()=>{
    if(!preview || keys.length<2) return;
    const start=performance.now(); const end=keys[keys.length-1].frame;
    let id=0;
    const tick=(now:number)=>{const f=Math.min(end,(now-start)*30/1000);rigRef.current?.apply(keys,f);setFrame(Math.floor(f));if(f<end)id=requestAnimationFrame(tick);else setPreview(false);};
    id=requestAnimationFrame(tick);return ()=>cancelAnimationFrame(id);
  },[preview,keys]);
  const [imported, setImported] = useState<AnimationClip[]>([]);
  const [compatible,setCompatible]=useState<AnimationClip[]>([]);
  const [adding,setAdding]=useState(false);
  const addingRef=useRef(false);
  async function addMotion(animation:AnimationClip){
    if(!onAddAnimation||disabled||addingRef.current)return;
    addingRef.current=true;setAdding(true);setPlaying(false);
    try{await onAddAnimation(animation);}catch(e){setNotice(e instanceof Error?e.message:"Animation could not be added.");setImportMessage(e instanceof Error?e.message:"Animation could not be added.");}
    finally{addingRef.current=false;setAdding(false);}
  }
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
    setEditing(false);setRecord(false);setKeys([]);setFrame(0);setPreview(false);setName("");setNotice("");
    setImported([]);setCompatible([]);setImportMessage("");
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
    <div className="agency-viewport-layout">
    <div
      className={[
        heightClassName,
        "agency-avatar-viewport w-full rounded-lg border border-cyan-300/50 bg-transparent overflow-hidden",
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
                <Model url={objectUrl!} clip={clip} playing={playing || preview} onClips={setClips} onCompatible={setCompatible} skeleton={skeleton} mode={mode} boneIndex={boneIndex} onBones={setBones} imported={imported} skeletonOnly={skeleton && skeletonOnly} editing={editing} rigRef={rigRef} onRecord={()=>{if(editing && record && !preview)insert()}} />
              </Bounds>
              <OrbitControls makeDefault enablePan />
              <GizmoHelper alignment="top-right" margin={[72,72]}><GizmoViewport axisColors={["#ef4444","#22c55e","#38bdf8"]} labelColor="white" /></GizmoHelper>
            </Canvas>
          </Suspense>
        </PreviewErrorBoundary>
      ) : null}
    </div>
    {rail && createPortal(<aside className="agency-control-rail space-y-2 min-w-0">
    {canRender && <details open className="agency-glass-panel"><summary>Viewport & skeletal controls</summary><div className="flex flex-wrap items-center gap-2 p-3">
      {(["view","translate","rotate","scale"] as const).map(m => <button key={m} type="button" aria-pressed={mode===m} onClick={()=>{setPlaying(false);setMode(m)}} className={`rounded border px-2 py-1 text-xs ${mode===m?"border-cyan-300 bg-cyan-500/30":"border-cyan-800"}`}>{m==="translate"?"Move":m[0].toUpperCase()+m.slice(1)}</button>)}
      <button type="button" aria-pressed={skeleton} disabled={!bones.length} onClick={()=>{setPlaying(false);setSkeleton(v=>!v);setMode("rotate")}} className="rounded border border-cyan-400 px-2 py-1 text-xs disabled:opacity-40">Skeleton</button>
      {skeleton && <button type="button" aria-pressed={skeletonOnly} onClick={()=>setSkeletonOnly(v=>!v)} className="rounded border border-cyan-400 px-2 py-1 text-xs">{skeletonOnly?"Show avatar":"Skeleton only"}</button>}
      {skeleton && <select aria-label="Select bone" className="max-w-full rounded bg-cyan-950/20 p-1 text-xs" value={boneIndex} onChange={e=>setBoneIndex(Number(e.target.value))}>{bones.map((b,i)=><option key={i} value={i}>{b}</option>)}</select>}
      {!bones.length && <span className="text-xs text-slate-400">No skeletal bones detected.</span>}
    </div></details>}
    {canRender && bones.length>0 && <details open className="agency-glass-panel"><summary>Keyframe Animation Editor</summary><section className="space-y-3 rounded-lg border border-cyan-400 bg-transparent p-3 text-cyan-100">

      <button type="button" className="rounded border border-cyan-400 px-3 py-2" onClick={()=>{setPreview(false);setPlaying(false);setEditing(!editing);setRecord(false);if(!editing){setSkeleton(true);setMode("rotate");}}}>{editing?"Exit keyframe editor":"Start keyframe editor"}</button>
      {editing && <>
        <p className="text-xs">Select a bone, pose it, then insert a keyframe. Each key captures the full rig. Record automatically captures after a gizmo drag.</p>
        <div className="flex flex-wrap gap-2 text-xs">
          <button type="button" disabled={preview} aria-pressed={record} className={"rounded border px-2 py-2 "+(record?"border-red-400 text-red-300":"border-cyan-500")} onClick={()=>setRecord(!record)}>● {record?"Recording armed":"Record"}</button>
          <button type="button" disabled={preview} className="rounded border border-cyan-500 px-2" onClick={insert}>+ Insert keyframe</button>
          <button type="button" disabled={preview} className="rounded border border-cyan-500 px-2" onClick={()=>setKeys(old=>old.filter(k=>k.frame!==frame))}>Delete keyframe</button>
          <button type="button" disabled={preview} className="rounded border border-cyan-500 px-2" onClick={()=>rigRef.current?.reset()}>Reset pose</button>
          <button type="button" disabled={keys.length<2} className="rounded border border-cyan-500 px-2" onClick={()=>setPreview(!preview)}>{preview?"Stop":"Preview animation"}</button>
        </div>
        <label className="block text-xs">Frame {frame} / 300 · 30 FPS<input aria-label="Animation timeline" type="range" min={0} max={300} step={1} value={frame} disabled={preview} onChange={e=>seek(Number(e.target.value))} className="block w-full accent-cyan-400"/></label>
        <div className="relative h-8 rounded bg-cyan-950/30">{keys.map(k=><button key={k.frame} type="button" disabled={preview} title={"Frame "+k.frame} aria-label={"Go to keyframe "+k.frame} onClick={()=>seek(k.frame)} className="absolute top-1 text-cyan-300" style={{left:(k.frame/300*96)+"%"}}>◆</button>)}</div>
        <p className="text-xs">{keys.length} keyframes · {keys.map(k=>k.frame).join(", ")}</p>
        <input aria-label="Animation name" placeholder="Animation name" value={name} onChange={e=>setName(e.target.value)} className="w-full rounded border border-cyan-700 bg-cyan-950/20 p-2"/>
        <button type="button" disabled={disabled || adding || preview || keys.length<2 || !name.trim()} className="rounded border border-cyan-400 px-3 py-2 disabled:opacity-40" onClick={()=>{
          if(new Set(bones).size!==bones.length || bones.some(n=>!n || /^Bone \\d+$/.test(n))){setNotice("Export requires unique named bones.");return;}
          const times=keys.map(k=>k.frame/30);
          const tracks=bones.flatMap((bone,i)=>[new VectorKeyframeTrack(bone+".position",times,keys.flatMap(k=>k.pose[i].position)),new QuaternionKeyframeTrack(bone+".quaternion",times,keys.flatMap(k=>k.pose[i].quaternion)),new VectorKeyframeTrack(bone+".scale",times,keys.flatMap(k=>k.pose[i].scale))]);
          const animation=new AnimationClip(name.trim(),-1,tracks);
          if(onAddAnimation){void addMotion(animation);return;}
           const url=URL.createObjectURL(new Blob([JSON.stringify(AnimationClip.toJSON(animation))],{type:"application/json"}));
          const a=document.createElement("a");a.href=url;a.download=name.trim().replace(/[^a-z0-9_-]/gi,"_")+".animation.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
          setNotice("Animation exported to your device. Account catalog storage is not yet connected.");
        }}>{onAddAnimation?"Add animation to character":"Save animation (export JSON)"}</button>
        {notice && <p role="status" className="text-xs">{notice}</p>}
      </>}
    </section></details>}
    {animationImport && <details className="agency-glass-panel"><summary>Animation Presets / Import</summary><section className="space-y-2 rounded-lg border border-cyan-500/60 bg-transparent p-3">

      <p className="text-xs text-slate-300">Download licensed GLB motion packs, then import a self-contained GLB. Only clips with matching bone names and supported transform tracks appear in the animation selector. Retargeting is not yet supported.</p>
      <div className="flex flex-wrap gap-3 text-xs text-cyan-300">
        <a href="https://quaternius.com/packs/universalanimationlibrary.html" target="_blank" rel="noreferrer">Quaternius Library 1</a>
        <a href="https://quaternius.com/packs/universalanimationlibrary2.html" target="_blank" rel="noreferrer">Quaternius Library 2</a>
      </div>
      <input aria-label="Import GLB animation" type="file" accept=".glb" disabled={disabled || adding || importBusy || !canRender} className="block max-w-full text-xs text-slate-200" onChange={async e => {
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
          setImported(old => [...old, ...motions]); setImportMessage(motions.length + " clips read. Compatible clips appear in the selector; select a compatible animation and add it to your character before saving.");
        } catch { setImportMessage("Could not import this self-contained GLB."); } finally { setImportBusy(false); }
      }} />
      {importMessage && <p role="status" className="text-xs text-cyan-200">{importMessage}</p>}
      <button type="button" onClick={()=>{setPlaying(false);setClip(0);setImported([]);setImportMessage("");}} className="text-xs text-cyan-300">Clear imported clips</button>
    </section></details>}
    {clips.length > 0 ? <details className="agency-glass-panel"><summary>Animation playback</summary><div className="flex flex-wrap items-center gap-2">
      <label className="text-sm text-slate-200">Animation <select className="ml-2 bg-cyan-950/20 text-white rounded p-2" value={clip} onChange={e => setClip(Number(e.target.value))}>{clips.map((name, i) => <option key={i} value={i}>{name}</option>)}</select></label>
      <button type="button" className="rounded border border-cyan-500 px-3 py-2 text-cyan-200" disabled={editing} onClick={() => setPlaying(p => !p)}>{playing ? "Pause" : "Play"}</button>
      {onAddAnimation && compatible[clip-(clips.length-compatible.length)] && <button type="button" disabled={disabled||adding||editing} onClick={()=>void addMotion(compatible[clip-(clips.length-compatible.length)])} className="rounded border border-cyan-400 px-3 py-2 text-cyan-100">Add selected animation to character</button>}
    </div></details> : file && <p className="text-xs text-slate-400">Animation controls appear when embedded clips are detected.</p>}
    </aside>,rail)}
    </div>
  );
}

export default AgentGlbPreview;






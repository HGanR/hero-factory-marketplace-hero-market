"use client";

import React, { Suspense, useEffect, useMemo, useState, useRef } from "react";
import { Canvas } from "@react-three/fiber";
import { OrbitControls, useGLTF, useAnimations, Bounds } from "@react-three/drei";
import { AlertCircle, Loader2 } from "lucide-react";

function Model({ url, clip, playing, onClips }: { url: string; clip: number; playing: boolean; onClips: (names: string[]) => void }) {
  const gltf = useGLTF(url);
  const { mixer } = useAnimations(gltf.animations, gltf.scene);
  const active = useRef<ReturnType<typeof mixer.clipAction> | null>(null);
  useEffect(() => { onClips(gltf.animations.map((a, i) => a.name || `Animation ${i + 1}`)); }, [gltf.animations, onClips]);
  useEffect(() => {
    const animation = gltf.animations[clip];
    if (!animation) return;
    const action = mixer.clipAction(animation, gltf.scene);
    active.current = action;
    action.reset().play();
    return () => { action.stop(); active.current = null; };
  }, [clip, gltf.animations, gltf.scene, mixer]);
  useEffect(() => { if (active.current) active.current.paused = !playing; }, [playing, clip, mixer]);
  return <primitive object={gltf.scene} />;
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
}: {
  file: File | null;
  heightClassName?: string;
  className?: string;
}) {
  const [clips, setClips] = useState<string[]>([]);
  const [clip, setClip] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);

  useEffect(() => {
    setClips([]); setClip(0); setPlaying(false);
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
              <Bounds fit clip observe margin={1.2}>
                <Model url={objectUrl!} clip={clip} playing={playing} onClips={setClips} />
              </Bounds>
              <OrbitControls enablePan={false} />
            </Canvas>
          </Suspense>
        </PreviewErrorBoundary>
      ) : null}
    </div>
    {clips.length > 0 ? <div className="flex flex-wrap items-center gap-2">
      <label className="text-sm text-slate-200">Animation <select className="ml-2 bg-slate-900 text-white rounded p-2" value={clip} onChange={e => setClip(Number(e.target.value))}>{clips.map((name, i) => <option key={i} value={i}>{name}</option>)}</select></label>
      <button type="button" className="rounded border border-cyan-500 px-3 py-2 text-cyan-200" onClick={() => setPlaying(p => !p)}>{playing ? "Pause" : "Play"}</button>
    </div> : file && <p className="text-xs text-slate-400">Animation controls appear when embedded clips are detected.</p>}
    </div>
  );
}

export default AgentGlbPreview;






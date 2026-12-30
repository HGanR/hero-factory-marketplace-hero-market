'use client';
import { Component, Suspense, useMemo, type ReactNode } from 'react';
import { Canvas } from '@react-three/fiber';
import { OrbitControls, useGLTF } from '@react-three/drei';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { CITY_ASSETS } from '@/lib/troo-world/city-assets';
import type { CityLayout, CityPlacement } from '@/lib/troo-world/city-catalog';

class PreviewBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <p role="alert" className="p-4">3D preview unavailable. Close it and use the planning map.</p> : this.props.children; }
}
function PlacedModel({ placement, url }: { placement: CityPlacement; url: string }) {
  const gltf = useGLTF(url);
  const model = useMemo(() => cloneSkeleton(gltf.scene), [gltf.scene]);
  return <group position={[placement.x, 0, placement.z]} scale={placement.scale} rotation={[0, placement.yaw*Math.PI/180, 0]}><primitive object={model} dispose={null}/></group>;
}
export default function CityModelPreview({ layout }: { layout: CityLayout }) {
  // Load only a deliberately bounded set of models; this is a placement review, not the final player runtime.
  if (layout.placements.length > 12) return <p className="p-4">3D review supports twelve placements at a time. Use the map for this larger draft.</p>;
  return <PreviewBoundary><div className="h-[55vh] min-h-72 overflow-hidden rounded-xl border border-cyan-900/70">
    <Canvas camera={{ position: [85, 72, 85], near: .5, far: 450 }} dpr={1} frameloop="demand" gl={{ antialias:false, powerPreference:'low-power', failIfMajorPerformanceCaveat:true }} fallback={<p>WebGL unavailable. Use the planning map.</p>}>
      <color attach="background" args={['#9db0bc']}/>
      <ambientLight intensity={1.6}/><directionalLight position={[60, 90, 45]} intensity={2.2}/>
      <mesh rotation={[-Math.PI/2,0,0]}><planeGeometry args={[300,300]}/><meshStandardMaterial color="#263d36" roughness={1}/></mesh>
      <gridHelper args={[300,30,'#859fa2','#506c65']}/>
      <Suspense fallback={null}>{layout.placements.map(placement => {
        const asset = CITY_ASSETS.find(a => a.key === placement.assetKey);
        return asset && <PlacedModel key={placement.id} placement={placement} url={asset.modelUrl}/>;
      })}</Suspense>
      <OrbitControls maxPolarAngle={Math.PI/2-.02} minDistance={4} maxDistance={240} enableDamping={false}/>
    </Canvas>
  </div></PreviewBoundary>;
}

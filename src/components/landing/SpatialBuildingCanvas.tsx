"use client";

import {
  Component,
  Suspense,
  useEffect,
  useState,
  type ReactNode,
} from "react";

import { Canvas } from "@react-three/fiber";
import { View, PerspectiveCamera } from "@react-three/drei";
import SpatialBuildingModel from "./SpatialBuildingModel";

class SpatialRenderBoundary extends Component<
  { children: ReactNode; fallback?: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed
      ? this.props.fallback ?? null
      : this.props.children;
  }
}

export function SpatialBuildingCanvas() {
  return (
    <SpatialRenderBoundary>
      <div
        className="v7-reflection-enabled"
      aria-hidden="true"
        style={{
          position: "fixed",
          inset: 0,
          pointerEvents: "none",
          zIndex: 25,
        }}
      >
        <Canvas
          dpr={[1, 1.5]}
          gl={{
            alpha: true,
            antialias: true,
            powerPreference: "low-power",
          }}
          style={{ pointerEvents: "none" }}
          fallback={null}
        >
          <View.Port />
        </Canvas>
      </div>
    </SpatialRenderBoundary>
  );
}

type BuildingViewProps = {
  url: string;
  active: boolean;
  hovered?: boolean;
  phase?: number;
};

export function SpatialBuildingView({
  url,
  active,
  hovered = false,
  phase = 0,
}: BuildingViewProps) {
  const [reducedMotion, setReducedMotion] = useState(true);
  const isStadium = url.endsWith("/stadium-elyseum.glb");

  useEffect(() => {
    const query = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    );

    const update = () => setReducedMotion(query.matches);

    update();

    query.addEventListener("change", update);

    return () => {
      query.removeEventListener("change", update);
    };
  }, []);

  return (
    <SpatialRenderBoundary key={url}>
      <View
        className="spatial-building-view"
        style={{
          width: "100%",
          height: active ? 210 : 74,
          pointerEvents: "none",
        }}
      >
        <PerspectiveCamera
          makeDefault
          position={isStadium ? [0, 0.65, 5.1] : [0, 0.25, 4.8]}
          fov={40}
          near={0.1}
          far={100}
        />

        <hemisphereLight
          args={["#d9edff", isStadium ? "#8396ba" : "#27213f", isStadium ? 3 : 2]}
        />

        <directionalLight
          position={[4, 6, 5]}
          color="#e2f5ff"
          intensity={isStadium ? 3.5 : 2.5}
        />

        <directionalLight
          position={[-4, 2, 3]}
          color="#58caff"
          intensity={1.5}
        />

        <directionalLight
          position={[0, 3, -5]}
          color="#9470ff"
          intensity={2}
        />

        <Suspense fallback={null}>
          <SpatialBuildingModel
            url={url}
            active={active}
            hovered={hovered}
            reducedMotion={reducedMotion}
            phase={phase}
          />
        </Suspense>
      </View>
    </SpatialRenderBoundary>
  );
}

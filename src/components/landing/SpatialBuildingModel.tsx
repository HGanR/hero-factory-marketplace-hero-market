"use client";

import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { createVeritasArchitecture } from "./veritas-architecture";

type Props = {
  url: string;
  active?: boolean;
  hovered?: boolean;
  reducedMotion?: boolean;
  phase?: number;
};

export default function SpatialBuildingModel(props: Props) {
  return props.url === "procedural:veritas-education"
    ? <VeritasBuilding {...props} />
    : <GlbBuilding {...props} />;
}

function VeritasBuilding(props: Props) {
  const scene = useMemo(
    () => createVeritasArchitecture(),
    []
  );

  return <ArchitecturalModel {...props} scene={scene} />;
}

function GlbBuilding(props: Props) {
  const { scene } = useGLTF(props.url);
  return <ArchitecturalModel {...props} scene={scene} />;
}

function ArchitecturalModel({
  scene,
  url,
  active = false,
  hovered = false,
  reducedMotion = false,
  phase = 0,
}: Props & { scene: THREE.Object3D }) {
  const pivot = useRef<THREE.Group>(null);
  const isStadium = url.endsWith("/stadium-elyseum.glb");

  const isStudioV9 = url.split(/[?#]/)[0] === "/models/world-assets/TROO-Studio-V9-Materials.glb";

  const model = useMemo(() => {
    const root = scene.clone(true);
    const excluded: THREE.Object3D[] = [];

    let keptLights = 0;
    const lightCounts = new Map<string, number>();
    root.traverse(node => {
      if (isStudioV9 && node instanceof THREE.PointLight) {
        const name = node.name.replace(/(?:[._]\d+)+$/, "");
        const cap = /FacadeAccent/i.test(name) ? 2 : 4;
        const count = lightCounts.get(name) ?? 0;
        if (keptLights < 14 && count < cap) {
          node.castShadow = false;
          lightCounts.set(name, count + 1);
          keptLights++;
          return;
        }
      }
      if (
        node instanceof THREE.Light ||
        node instanceof THREE.Camera ||
        /^(COL_|COLLISION|SLOT_.*_placeholder|AUDIO_|TRIGGER_|INTERACT_|SPAWN_|HUD_)/i.test(
          node.name
        )
      ) {
        excluded.push(node);
      }
    });

    excluded.forEach(node => node.removeFromParent());

    root.updateMatrixWorld(true);

    const bounds = new THREE.Box3().setFromObject(root);
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());

    const dimension = Math.max(size.x, size.y, size.z);

    if (
      bounds.isEmpty() ||
      !Number.isFinite(dimension) ||
      dimension <= 0
    ) {
      throw new Error("Invalid landing building bounds");
    }

    const normalization = (isStadium ? 2.7 : 2.4) / dimension;

    const centered = new THREE.Group();
    centered.add(root);
    centered.position.copy(center).multiplyScalar(-1);

    return {
      object: centered,
      scale: normalization,
    };
  }, [scene, isStadium, isStudioV9]);

  useFrame(({ clock }, delta) => {
    const group = pivot.current;
    if (!group) return;

    const t = reducedMotion
      ? 0
      : clock.getElapsedTime() + phase;

    const emphasis = active ? 1.18 : hovered ? 1.08 : 1;

    const baseYaw = isStadium ? 0.72 : isStudioV9 ? -0.65 : 0.55;
    const yaw = reducedMotion
      ? baseYaw
      : baseYaw + Math.sin(t * 0.32) * (isStadium ? 0.28 : 0.45);

    group.rotation.y = THREE.MathUtils.damp(
      group.rotation.y,
      yaw,
      4,
      delta
    );

    const basePitch = isStadium ? 0.38 : isStudioV9 ? 0.20 : 0.08;
    group.rotation.x = reducedMotion
      ? basePitch
      : basePitch + Math.sin(t * 0.41) * 0.035;

    group.rotation.z = reducedMotion
      ? 0
      : Math.cos(t * 0.37) * 0.025;

    group.position.y = reducedMotion
      ? 0
      : Math.sin(t * 0.85) * 0.055;

    const scale = THREE.MathUtils.damp(
      group.scale.x,
      emphasis,
      5,
      delta
    );

    group.scale.setScalar(scale);
  });

  return (
    <group ref={pivot}>
      <group scale={model.scale}>
        <primitive
          object={model.object}
          dispose={null}
        />
      </group>
    </group>
  );
}

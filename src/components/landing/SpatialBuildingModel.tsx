"use client";

import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";

type Props = {
  url: string;
  active?: boolean;
  hovered?: boolean;
  reducedMotion?: boolean;
  phase?: number;
};

export default function SpatialBuildingModel({
  url,
  active = false,
  hovered = false,
  reducedMotion = false,
  phase = 0,
}: Props) {
  const { scene } = useGLTF(url);
  const pivot = useRef<THREE.Group>(null);

  const model = useMemo(() => {
    const root = scene.clone(true);
    const excluded: THREE.Object3D[] = [];

    root.traverse(node => {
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

    const normalization = 2.4 / dimension;

    const centered = new THREE.Group();
    centered.add(root);
    centered.position.copy(center).multiplyScalar(-1);

    return {
      object: centered,
      scale: normalization,
    };
  }, [scene]);

  useFrame(({ clock }, delta) => {
    const group = pivot.current;
    if (!group) return;

    const t = reducedMotion
      ? 0
      : clock.getElapsedTime() + phase;

    const emphasis = active ? 1.18 : hovered ? 1.08 : 1;

    const yaw = reducedMotion
      ? 0.55
      : 0.55 + Math.sin(t * 0.32) * 0.45;

    group.rotation.y = THREE.MathUtils.damp(
      group.rotation.y,
      yaw,
      4,
      delta
    );

    group.rotation.x = reducedMotion
      ? 0.08
      : 0.08 + Math.sin(t * 0.41) * 0.035;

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

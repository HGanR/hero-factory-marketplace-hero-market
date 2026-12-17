"use client";

import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

const LIGHT_BUDGET = 8;
const MAX_CAMERA_DISTANCE = 100;
const EMITTER_NAME = "Member infrastructure lamp emitter";

export function InfrastructureLightPool() {
  const lights = useRef<Array<THREE.PointLight | null>>([]);
  const lastUpdate = useRef(-1);
  const scratch = useRef(new THREE.Vector3());

  useFrame(({ scene, camera, clock }) => {
    const now = clock.getElapsedTime();

    if (now - lastUpdate.current < 0.25) return;
    lastUpdate.current = now;

    const environment = scene.getObjectByName("Town day and night");
    const daylight = Number(environment?.userData.daylight ?? 1);

    if (daylight >= 0.65) {
      for (const light of lights.current) {
        if (light) light.intensity = 0;
      }
      return;
    }

    const candidates: Array<{
      position: THREE.Vector3;
      distance: number;
    }> = [];

    scene.traverseVisible(object => {
      if (object.name !== EMITTER_NAME) return;

      object.getWorldPosition(scratch.current);
      const distance = scratch.current.distanceToSquared(camera.position);

      if (distance <= MAX_CAMERA_DISTANCE ** 2) {
        candidates.push({
          position: scratch.current.clone(),
          distance,
        });
      }
    });

    candidates.sort((a,b) => a.distance - b.distance);

    for (let index = 0; index < LIGHT_BUDGET; index++) {
      const light = lights.current[index];
      if (!light) continue;

      const candidate = candidates[index];

      if (candidate) {
        light.position.copy(candidate.position);
        light.intensity = 120;
      } else {
        light.intensity = 0;
      }
    }
  });

  return (
    <group name="Member infrastructure light pool">
      {Array.from({length:LIGHT_BUDGET},(_,index) => (
        <pointLight
          key={index}
          ref={(light: THREE.PointLight | null) => {
            lights.current[index] = light;
          }}
          intensity={0}
          distance={28}
          decay={2}
          color={0xfff5cc}
          castShadow={false}
        />
      ))}
    </group>
  );
}

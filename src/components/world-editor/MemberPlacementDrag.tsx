"use client";

import { useEffect, useRef } from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { Placement } from "@/lib/world-engine/chunk-utils";

interface Props {
  selectedId: string | null;
  placements: Placement[];
  enabled: boolean;
  onMove: (id: string, x: number, z: number) => void;
}

export function MemberPlacementDrag(props: Props) {
  const { gl, camera, scene, controls } = useThree();
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    const canvas = gl.domElement;
    const orbit = controls as unknown as
      { enabled: boolean } | null;

    const ray = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const plane = new THREE.Plane();
    const hit = new THREE.Vector3();

    let active: {
      id: string;
      pointerId: number;
      startX: number;
      startY: number;
      offsetX: number;
      offsetZ: number;
      previousOrbit: boolean;
    } | null = null;

    function updateRay(event: PointerEvent) {
      const rect = canvas.getBoundingClientRect();
      pointer.set(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1
      );
      ray.setFromCamera(pointer, camera);
    }

    function placementId(object: THREE.Object3D) {
      let node: THREE.Object3D | null = object;
      while (node) {
        if (typeof node.userData.memberPlacementId === "string") {
          return node.userData.memberPlacementId;
        }
        node = node.parent;
      }
      return null;
    }

    function down(event: PointerEvent) {
      const current = latest.current;

      if (active || !orbit || !current.enabled ||
          !current.selectedId || event.button !== 0 ||
          !event.isPrimary) return;

      const placement = current.placements.find(
        p => p.id === current.selectedId
      );

      if (!placement || placement.ownerLayer !== "user") return;

      updateRay(event);

      const intersections = ray.intersectObjects(
        scene.children, true
      );

      const first = intersections.find((item: THREE.Intersection) => {
        let node: THREE.Object3D | null = item.object;
        while (node) {
          if (!node.visible) return false;
          node = node.parent;
        }
        return true;
      });

      if (!first ||
          placementId(first.object) !== placement.id) return;

      plane.setFromNormalAndCoplanarPoint(
        new THREE.Vector3(0, 1, 0),
        new THREE.Vector3(...placement.position)
      );

      if (!ray.ray.intersectPlane(plane, hit)) return;

      active = {
        id: placement.id,
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        offsetX: placement.position[0] - hit.x,
        offsetZ: placement.position[2] - hit.z,
        previousOrbit: orbit.enabled,
      };

      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        active = null;
        return;
      }

      orbit.enabled = false;
      canvas.style.cursor = "grabbing";
      event.preventDefault();
      event.stopImmediatePropagation();
    }

    function move(event: PointerEvent) {
      if (!active ||
          event.pointerId !== active.pointerId) return;

      event.preventDefault();
      event.stopImmediatePropagation();

      if (!latest.current.enabled ||
          latest.current.selectedId !== active.id ||
          !latest.current.placements.some(
            p => p.id === active?.id && p.ownerLayer === "user"
          )) {
        finish();
        return;
      }

      if (Math.hypot(
        event.clientX - active.startX,
        event.clientY - active.startY
      ) < 4) return;

      updateRay(event);

      if (ray.ray.intersectPlane(plane, hit)) {
        latest.current.onMove(
          active.id,
          hit.x + active.offsetX,
          hit.z + active.offsetZ
        );
      }
    }

    function finish(event?: PointerEvent) {
      if (!active) return;
      if (event && event.pointerId !== active.pointerId) return;

      const previous = active;
      active = null;

      if (orbit) orbit.enabled = previous.previousOrbit;
      canvas.style.cursor = "";

      try {
        if (canvas.hasPointerCapture(previous.pointerId)) {
          canvas.releasePointerCapture(previous.pointerId);
        }
      } catch {
        // Camera controls have already been restored.
      }

      if (event) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }

    const blur = () => finish();

    canvas.addEventListener("pointerdown", down, true);
    canvas.addEventListener("pointermove", move, true);
    canvas.addEventListener("pointerup", finish, true);
    canvas.addEventListener("pointercancel", finish, true);
    canvas.addEventListener("lostpointercapture", finish);
    window.addEventListener("blur", blur);

    return () => {
      finish();
      canvas.removeEventListener("pointerdown", down, true);
      canvas.removeEventListener("pointermove", move, true);
      canvas.removeEventListener("pointerup", finish, true);
      canvas.removeEventListener("pointercancel", finish, true);
      canvas.removeEventListener("lostpointercapture", finish);
      window.removeEventListener("blur", blur);
    };
  }, [gl, camera, scene, controls]);

  return null;
}

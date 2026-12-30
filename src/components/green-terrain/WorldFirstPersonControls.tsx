/**
 * WorldFirstPersonControls.tsx
 * WASD + mouse free-look first-person controller for world exploration.
 * Exterior collision is enforced after movement by TownCameraCollision in the shared scene.
 */

"use client";

import { useEffect, useRef, type RefObject, type MutableRefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type {Point3} from "@/lib/troo-world/town-collision";
import {TOWN_ARRIVAL_EYE} from "@/lib/troo-world/visitor-view";
import {attachTouchLook,type WalkInput} from "@/lib/troo-world/touch-navigation";

interface WorldFirstPersonControlsProps {
  active: boolean;
  movementCamera?: THREE.Camera;
  resumeAt?: MutableRefObject<{position:Point3;lookAt:Point3}|null>;
  touchInput?:RefObject<WalkInput>;
  freeLook: boolean;
  onFreeLookChange: (v: boolean) => void;
  terrainBounds?: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
  };
}

const WALK_SPEED = 12;
const SPRINT_SPEED = 24;
const SENSITIVITY = 0.002;
const EYE_HEIGHT = 2.0;
const MAX_PITCH = Math.PI * 0.45;

export default function WorldFirstPersonControls({
  active,
  movementCamera,
  resumeAt,
  touchInput,
  freeLook,
  onFreeLookChange,
  terrainBounds = { minX: -150, maxX: 150, minZ: -150, maxZ: 150 },
}: WorldFirstPersonControlsProps) {
  const { camera: renderCamera, gl } = useThree();
  const camera = movementCamera ?? renderCamera;

  const keys = useRef<Record<string, boolean>>({});
  const yaw = useRef(0);
  const pitch = useRef(0);
  const isLocked = useRef(false);
  const initialized = useRef(false);
  const hasVisited = useRef(false);

  useEffect(() => {
    if (!active) {
      initialized.current = false;
      return;
    }
    // TROO SOUTH arrival: fixed street-level spawn facing north toward TROO CENTER.
    // The southern road ends at z=120; 108 leaves a safe margin within terrain bounds.
    const arrival=resumeAt?.current;
    if(arrival){
      // Building exits may supply an exterior viewpoint. Use its street-level
      // X/Z, not its viewing elevation, as the new visitor position.
      camera.position.set(Math.max(terrainBounds.minX,Math.min(terrainBounds.maxX,arrival.position[0])),EYE_HEIGHT,Math.max(terrainBounds.minZ,Math.min(terrainBounds.maxZ,arrival.position[2])));
      yaw.current=Math.atan2(camera.position.x-arrival.lookAt[0],camera.position.z-arrival.lookAt[2]);
      pitch.current=0;
      camera.quaternion.setFromEuler(new THREE.Euler(0,yaw.current,0,"YXZ"));
      if(resumeAt)resumeAt.current=null;
      hasVisited.current=true;
    }else if (!movementCamera || !hasVisited.current) {
      camera.position.fromArray(TOWN_ARRIVAL_EYE);
      yaw.current = 0;
      pitch.current = 0;
      camera.quaternion.setFromEuler(new THREE.Euler(0, 0, 0, "YXZ"));
      hasVisited.current = true;
    }
    keys.current = {};
    initialized.current = true;
  }, [active, camera, movementCamera, resumeAt]);

  useEffect(()=>{if(!active)return;return attachTouchLook(gl.domElement,(dx,dy)=>{yaw.current-=dx*SENSITIVITY*1.7;pitch.current=Math.max(-MAX_PITCH,Math.min(MAX_PITCH,pitch.current-dy*SENSITIVITY*1.7));});},[active,gl]);

  useEffect(() => {
    if (!active) return;
    if (freeLook) {
      if(!window.matchMedia?.("(pointer: coarse)").matches)gl.domElement.requestPointerLock?.();
    } else {
      if (document.pointerLockElement === gl.domElement) {
        document.exitPointerLock();
      }
    }
  }, [freeLook, active, gl]);

  useEffect(() => {
    if (!active) return;

    const onKeyDown = (e: KeyboardEvent) => { keys.current[e.code] = true; };
    const onKeyUp = (e: KeyboardEvent) => { keys.current[e.code] = false; };

    const onMouseMove = (e: MouseEvent) => {
      if (!isLocked.current) return;
      yaw.current -= e.movementX * SENSITIVITY;
      pitch.current -= e.movementY * SENSITIVITY;
      pitch.current = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, pitch.current));
    };

    const onPointerLockChange = () => {
      const locked = document.pointerLockElement === gl.domElement;
      isLocked.current = locked;
      onFreeLookChange(locked);
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("mousemove", onMouseMove);
    document.addEventListener("pointerlockchange", onPointerLockChange);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("pointerlockchange", onPointerLockChange);
      if (document.pointerLockElement === gl.domElement) {
        document.exitPointerLock();
      }
    };
  }, [active, gl, onFreeLookChange]);

  useFrame((_, delta) => {
    if (!active || !initialized.current) return;

    // Update camera rotation
    const euler = new THREE.Euler(pitch.current, yaw.current, 0, "YXZ");
    camera.quaternion.setFromEuler(euler);

    // Calculate movement
    const sprint = keys.current["ShiftLeft"] || keys.current["ShiftRight"];
    const speed = (sprint ? SPRINT_SPEED : WALK_SPEED) * Math.min(delta,0.1);

    const forward = new THREE.Vector3(-Math.sin(yaw.current), 0, -Math.cos(yaw.current));
    const right = new THREE.Vector3(Math.cos(yaw.current), 0, -Math.sin(yaw.current));

    const move = new THREE.Vector3();
    if (keys.current["KeyW"] || keys.current["ArrowUp"])    move.addScaledVector(forward, speed);
    if (keys.current["KeyS"] || keys.current["ArrowDown"])  move.addScaledVector(forward, -speed);
    if (keys.current["KeyA"] || keys.current["ArrowLeft"])  move.addScaledVector(right, -speed);
    if (keys.current["KeyD"] || keys.current["ArrowRight"]) move.addScaledVector(right, speed);

    if(touchInput){move.addScaledVector(forward,touchInput.current.forward*speed);move.addScaledVector(right,touchInput.current.strafe*speed);}

    // Apply movement with terrain bounds
    const newX = Math.max(terrainBounds.minX, Math.min(terrainBounds.maxX, camera.position.x + move.x));
    const newZ = Math.max(terrainBounds.minZ, Math.min(terrainBounds.maxZ, camera.position.z + move.z));
    
    camera.position.set(newX, EYE_HEIGHT, newZ);
  }, -4);

  return null;
}


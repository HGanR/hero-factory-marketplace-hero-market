"use client";

import * as THREE from "three";
import type { ThreeEvent } from "@react-three/fiber";
import { WorldObjectRenderer, LightPost } from "@/components/green-terrain/WorldObjects";
import type { InfrastructureType } from "@/lib/world-assets/free-infrastructure";
import type { Placement } from "./WorldPlacementLayer";

function BridgeSegment() {
  return (
    <group>
      <mesh position={[0,0.25,0]} castShadow receiveShadow>
        <boxGeometry args={[8,0.5,20]} />
        <meshStandardMaterial color="#252c40" roughness={0.8} />
      </mesh>

      {[-6,-2,2,6].map(z => (
        <mesh key={z} position={[0,0.51,z]}>
          <boxGeometry args={[0.18,0.02,2.2]} />
          <meshBasicMaterial color="#ffee44" />
        </mesh>
      ))}

      {[-1,1].map(side => (
        <group key={side}>
          <mesh position={[side*3.7,0.51,0]}>
            <boxGeometry args={[0.12,0.02,20]} />
            <meshBasicMaterial color="#ffffff" />
          </mesh>

          <mesh position={[side*4.1,1.1,0]} castShadow>
            <boxGeometry args={[0.18,0.18,20]} />
            <meshStandardMaterial color="#64748b" metalness={0.65} />
          </mesh>

          {[-9,-6,-3,0,3,6,9].map(z => (
            <mesh key={z} position={[side*4.1,0.8,z]} castShadow>
              <boxGeometry args={[0.14,0.7,0.14]} />
              <meshStandardMaterial color="#64748b" />
            </mesh>
          ))}

          {[-7,7].map(z => (
            <mesh key={z} position={[side*2.8,-1.5,z]} castShadow>
              <boxGeometry args={[0.9,3,0.9]} />
              <meshStandardMaterial color="#777d85" />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  );
}

function FoundationPlatform() {
  return (
    <group>
      <mesh position={[0,-0.35,0]} castShadow receiveShadow>
        <boxGeometry args={[20,1,20]} />
        <meshStandardMaterial color="#858b92" roughness={0.95} />
      </mesh>
      <mesh position={[0,0.16,0]} receiveShadow>
        <boxGeometry args={[20,0.02,20]} />
        <meshStandardMaterial color="#b8bcc2" roughness={0.85} />
      </mesh>
    </group>
  );
}

export function InfrastructurePlacement({
  type,
  placement,
  isSelected,
  onSelect,
}: {
  type: InfrastructureType;
  placement: Placement;
  isSelected?: boolean;
  onSelect?: () => void;
}) {
  const surfaceOffset =
    type === "lake" ? 0.24 :
    type === "pond" ? 0.16 :
    type === "street" ||
    type === "sidewalk" ||
    type === "parkinglot" ? 0.035 : 0;

  return (
    <group
      userData={{ memberPlacementId: placement.id }}
      position={placement.position}
      rotation={placement.rotation}
      scale={placement.scale}
      onClick={onSelect ? (event: ThreeEvent<MouseEvent>) => {
        event.stopPropagation();
        onSelect();
      } : undefined}
    >
      <group position={[0,surfaceOffset,0]}>
        {type === "bridge" ? (
          <BridgeSegment />
        ) : type === "foundation" ? (
          <FoundationPlatform />
        ) : type === "lightpost" ? (
          <LightPost
            position={[0,0,0]}
            isSelected={isSelected}
            managedLighting
          />
        ) : (
          <WorldObjectRenderer
            type={type}
            position={[0,0,0]}
            isSelected={isSelected}
          />
        )}
      </group>

      {isSelected && (type === "bridge" || type === "foundation") && (
        <mesh
          rotation={[-Math.PI/2,0,0]}
          position={[0,0.6,0]}
          raycast={() => {}}
        >
          <ringGeometry args={[11,11.25,48]} />
          <meshBasicMaterial
            color="#ffdd44"
            transparent
            opacity={0.85}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}
    </group>
  );
}

import * as THREE from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import type {VehicleState} from '../../../lib/troo-world/verse-vehicle';

const SUV_MODEL =
  '/troo-verse/troo-pd/vehicles/patrol-suv-001.glb';

const OFFICER_MODEL =
  '/troo-verse/troo-pd/officers/officer-001-walk.glb';

const MAX_ASSET_BYTES = 32 * 1024 * 1024;

export type PatrolVisualPose = {
  car: VehicleState;
  officer: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    visible: boolean;
    walking: boolean;
  };
};

export type PatrolScene = {
  pose: (state: PatrolVisualPose, dt: number) => void;
  dispose: () => void;
};

function disposeModel(root: THREE.Object3D) {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  const skeletons = new Set<THREE.Skeleton>();

  root.traverse(object => {
    if (object instanceof THREE.SkinnedMesh) {
      skeletons.add(object.skeleton);
    }

    if (!(object instanceof THREE.Mesh)) return;

    geometries.add(object.geometry);

    for (const material of Array.isArray(object.material)
      ? object.material
      : [object.material]) {
      materials.add(material);

      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture) {
          textures.add(value);
        }
      }
    }
  });

  for (const skeleton of skeletons) skeleton.dispose();
  for (const texture of textures) texture.dispose();
  for (const material of materials) material.dispose();
  for (const geometry of geometries) geometry.dispose();
}

async function loadModel(url: string, signal: AbortSignal) {
  const response = await fetch(url, {signal});

  if (!response.ok) {
    throw Error('TROO PD asset unavailable: ' + url);
  }

  const declaredLength = Number(
    response.headers.get('content-length') || 0
  );

  if (declaredLength > MAX_ASSET_BYTES) {
    throw Error('TROO PD asset exceeds size budget.');
  }

  const bytes = await response.arrayBuffer();

  if (bytes.byteLength < 20 ||
      bytes.byteLength > MAX_ASSET_BYTES) {
    throw Error('Invalid TROO PD asset size.');
  }

  const header = new DataView(bytes);

  if (header.getUint32(0, true) !== 0x46546c67 ||
      header.getUint32(4, true) !== 2 ||
      header.getUint32(8, true) !== bytes.byteLength ||
      header.getUint32(16, true) !== 0x4e4f534a) {
    throw Error('Invalid TROO PD GLB.');
  }

  const jsonLength = header.getUint32(12, true);

  if (jsonLength > bytes.byteLength - 20) {
    throw Error('Invalid TROO PD GLB metadata.');
  }

  const metadata = JSON.parse(
    new TextDecoder().decode(
      new Uint8Array(bytes, 20, jsonLength)
    )
  );

  if ([...(metadata.buffers || []),
       ...(metadata.images || [])].some(
        value => typeof value.uri === 'string'
      )) {
    throw Error('TROO PD assets must be self-contained.');
  }

  const gltf = await new GLTFLoader().parseAsync(bytes, '');

  if (signal.aborted) {
    disposeModel(gltf.scene);
    throw Error('TROO PD asset loading cancelled.');
  }

  return gltf;
}

function normalizeModel(
  model: THREE.Object3D,
  target: 'vehicle' | 'officer'
) {
  const group = new THREE.Group();
  group.add(model);

  let bounds = new THREE.Box3().setFromObject(group);
  let dimensions = bounds.getSize(new THREE.Vector3());

  // Align the vehicle's longest horizontal axis with Z.
  // Forward direction will be confirmed visually.
  if (target === 'vehicle' && dimensions.x > dimensions.z) {
    group.rotation.y = Math.PI / 2;
    group.updateMatrixWorld(true);

    bounds = new THREE.Box3().setFromObject(group);
    dimensions = bounds.getSize(new THREE.Vector3());
  }

  if (bounds.isEmpty() ||
      ![dimensions.x, dimensions.y, dimensions.z]
        .every(n => Number.isFinite(n) && n > 0)) {
    throw Error('Invalid TROO PD model dimensions.');
  }

  const scale = target === 'officer'
    ? 1.82 / dimensions.y
    : Math.min(
        5.4 / dimensions.z,
        2.54 / dimensions.x
      );

  const center = bounds.getCenter(new THREE.Vector3());

  group.scale.setScalar(scale);
  group.position.set(
    -center.x * scale,
    -bounds.min.y * scale,
    -center.z * scale
  );

  model.traverse(object => {
    if (object instanceof THREE.Mesh) {
      object.castShadow = true;
      object.receiveShadow = true;
    }
  });

  return group;
}

export async function attachPatrolScene(
  scene: THREE.Scene,
  signal: AbortSignal
): Promise<PatrolScene> {
  const root = new THREE.Group();
  root.name = 'TROO PD autonomous patrol';

  const vehicle = new THREE.Group();
  vehicle.name = 'TROO PD Patrol SUV 001';

  const officer = new THREE.Group();
  officer.name = 'TROO PD Officer 001';

  root.add(vehicle, officer);
  root.visible = false;

  let disposed = false;
  let mixer: THREE.AnimationMixer | undefined;

  const dispose = () => {
    if (disposed) return;
    disposed = true;

    mixer?.stopAllAction();
    if (mixer) mixer.uncacheRoot(mixer.getRoot());

    root.removeFromParent();
    disposeModel(root);
    root.clear();
  };

  try {
    const carAsset = await loadModel(SUV_MODEL, signal);
    vehicle.add(carAsset.scene);
    vehicle.add(normalizeModel(carAsset.scene, 'vehicle'));

    const officerAsset = await loadModel(OFFICER_MODEL, signal);
    officer.add(officerAsset.scene);
    officer.add(normalizeModel(officerAsset.scene, 'officer'));

    const walkClip = officerAsset.animations.find(
      clip => /walk/i.test(clip.name)
    );

    if (!walkClip) {
      throw Error('TROO PD walking animation missing.');
    }

    mixer = new THREE.AnimationMixer(officerAsset.scene);

    const action = mixer.clipAction(walkClip);
    action.play();
    action.paused = true;
    mixer.update(0);

    scene.add(root);

    return {
      pose(state, dt) {
        if (disposed) return;

        root.visible = true;

        vehicle.position.set(
          state.car.x, 0.015, state.car.z
        );

        vehicle.rotation.y = state.car.yaw;

        officer.position.set(
          state.officer.x,
          state.officer.y,
          state.officer.z
        );

        officer.rotation.y = state.officer.yaw;
        officer.visible = state.officer.visible;

        action.paused =
          !state.officer.visible || !state.officer.walking;

        if (Number.isFinite(dt) && dt > 0) {
          mixer?.update(Math.min(dt, 0.1));
        }
      },

      dispose
    };
  } catch (error) {
    dispose();
    throw error;
  }
}

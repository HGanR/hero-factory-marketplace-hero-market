// Derived from the original Veritas Education exterior.
// Source: public/veritas-3d/veritas-3d.html
// Exterior geometry only; no independent renderer.

import * as THREE from "three";

export function createVeritasArchitecture() {
  const state = { scene: new THREE.Group() };
  state.scene.name = "Veritas Education Exterior";

function makeMat(color, rough=0.8, metal=0) {
  return new THREE.MeshStandardMaterial({ color, roughness:rough, metalness:metal, side: THREE.DoubleSide });
}
function box(w,h,d,mat,x,y,z,castShadow=true,receiveShadow=true) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w,h,d), mat);
  m.position.set(x,y,z);
  m.castShadow = castShadow;
  m.receiveShadow = receiveShadow;
  state.scene.add(m);
  return m;
}
function makeText(text, size, color, x, y, z, rotY=0) {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'transparent';
  ctx.clearRect(0,0,512,128);
  ctx.fillStyle = color;
  ctx.font = `bold ${size}px Georgia`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 64);
  const tex = new THREE.CanvasTexture(canvas);
  const mat = new THREE.MeshBasicMaterial({ map:tex, transparent:true, depthWrite:false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(8, 2), mat);
  mesh.position.set(x, y, z);
  mesh.rotation.y = rotY;
  state.scene.add(mesh);
  return mesh;
}

// ── Ground ───────────────────────────────────────────────────

function buildExterior() {
  const brickMat = makeMat(0x8b3a2a, 0.85);
  const concreteMat = makeMat(0xc8c0b0, 0.8);
  const glassMat = new THREE.MeshStandardMaterial({ color:0x88aacc, roughness:0.1, metalness:0.3, transparent:true, opacity:0.7 });
  const roofMat = makeMat(0x555555, 0.9);
  const whiteMat = makeMat(0xffffff, 0.7);

  // Main building body
  box(50, 14, 24, brickMat, 0, 7, -4);
  // Roof
  box(52, 1.5, 26, roofMat, 0, 14.75, -4);
  // Parapet
  box(52, 2, 1, concreteMat, 0, 15.5, 9);
  box(52, 2, 1, concreteMat, 0, 15.5, -17);
  box(1, 2, 26, concreteMat, 26, 15.5, -4);
  box(1, 2, 26, concreteMat, -26, 15.5, -4);

  // Central entrance portico
  box(14, 16, 4, concreteMat, 0, 8, 9);
  // Portico columns
  [-4, 0, 4].forEach(x => {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 14, 12), whiteMat);
    col.position.set(x, 7, 11);
    col.castShadow = true;
    state.scene.add(col);
  });
  // Portico roof
  box(16, 1.5, 6, concreteMat, 0, 15, 9);

  // Main entrance doors (glass)
  box(4, 8, 0.3, glassMat, -1.5, 5, 11.2);
  box(4, 8, 0.3, glassMat, 1.5, 5, 11.2);

  // Windows — front face (z = 8)
  const winPositions = [-18,-12,-6, 6, 12, 18];
  winPositions.forEach(x => {
    box(3.5, 4, 0.2, glassMat, x, 9, 8.2);
    box(3.5, 4, 0.2, glassMat, x, 4, 8.2);
    // Window frames
    box(4, 4.5, 0.15, concreteMat, x, 9, 8.1);
    box(4, 4.5, 0.15, concreteMat, x, 4, 8.1);
  });

  // Side wings
  box(10, 10, 24, brickMat, -30, 5, -4);
  box(10, 10, 24, brickMat, 30, 5, -4);
  box(12, 1, 26, roofMat, -30, 10.5, -4);
  box(12, 1, 26, roofMat, 30, 10.5, -4);

  // School name sign
  const signMat = makeMat(0x1a0a00, 0.8);
  box(20, 2.5, 0.4, signMat, 0, 13, 8.5);
  makeText('VERITAS EDUCATION', 48, '#f0d080', 0, 13, 9.2);

  // Trees
  buildTree(-22, 0, 14);
  buildTree(22, 0, 14);
  buildTree(-35, 0, 20);
  buildTree(35, 0, 20);
  buildTree(-40, 0, 5);
  buildTree(40, 0, 5);

  // Flag pole
  const poleMat = makeMat(0xcccccc, 0.3, 0.8);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 12, 8), poleMat);
  pole.position.set(8, 6, 14);
  pole.castShadow = true;
  state.scene.add(pole);
  box(2, 1.2, 0.05, makeMat(0xcc0000), 9, 11.5, 14);
}

function buildTree(x, y, z) {
  const trunkMat = makeMat(0x5c3317, 0.9);
  const leafMat = makeMat(0x2d6a2d, 0.9);
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.4, 3, 8), trunkMat);
  trunk.position.set(x, y+1.5, z);
  trunk.castShadow = true;
  state.scene.add(trunk);
  const leaves = new THREE.Mesh(new THREE.SphereGeometry(2.5, 8, 8), leafMat);
  leaves.position.set(x, y+5, z);
  leaves.castShadow = true;
  state.scene.add(leaves);
}

// ── Interior Lobby ───────────────────────────────────────────
const LOBBY_Z = -8;
const LOBBY_W = 48;
const LOBBY_D = 20;

  buildExterior();

  state.scene.updateMatrixWorld(true);

  const bounds = new THREE.Box3().setFromObject(state.scene);
  const size = bounds.getSize(new THREE.Vector3());

  if (bounds.isEmpty() || !Number.isFinite(size.length())) {
    throw new Error("Invalid Veritas architecture bounds");
  }

  return state.scene;
}

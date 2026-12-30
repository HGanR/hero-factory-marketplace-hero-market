import * as THREE from 'three';
type Cached={geometry:THREE.BufferGeometry;version:number;matrix:THREE.Matrix4;box:THREE.Box3};
const leafBounds=new WeakMap<THREE.Mesh,Cached>();
/** Reuse static leaf bounds; dynamic/skinned/instanced/parent meshes use Three's normal implementation. */
export function townMeshBounds(mesh:THREE.Mesh):THREE.Box3{
 const geometry=mesh.geometry,position=geometry.getAttribute('position');
 if(mesh.children.length||!position||(mesh as THREE.SkinnedMesh).isSkinnedMesh||(mesh as THREE.InstancedMesh).isInstancedMesh||mesh.morphTargetInfluences?.length)return new THREE.Box3().setFromObject(mesh);
 const version='version' in position?position.version:position.data.version;
 const existing=leafBounds.get(mesh);
 if(existing&&existing.geometry===geometry&&existing.version===version&&existing.matrix.equals(mesh.matrixWorld))return existing.box;
 if(!geometry.boundingBox||existing?.geometry===geometry&&existing.version!==version)geometry.computeBoundingBox();
 const box=new THREE.Box3().copy(geometry.boundingBox!).applyMatrix4(mesh.matrixWorld);
 leafBounds.set(mesh,{geometry,version,matrix:mesh.matrixWorld.clone(),box});return box;
}

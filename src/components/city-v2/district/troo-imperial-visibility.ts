import * as THREE from 'three';

/**
 * Reversible cockpit-only body rendering.
 * Never changes the original GLB or shared exterior material.
 */
export function createImperialVisibility(
 body:THREE.Mesh
){
 const original=body.material;
 const materials=Array.isArray(original)?
  original:[original];

 const cockpitMaterials=materials.map(material=>{
  const copy=material.clone();
  copy.side=THREE.FrontSide;
  copy.needsUpdate=true;
  return copy;
 });

 const cockpitMaterial=Array.isArray(original)?
  cockpitMaterials:cockpitMaterials[0];

 let active=false;
 let disposed=false;

 return {
  setCockpit(enabled:boolean){
   if(disposed||active===enabled)return;

   active=enabled;
   body.material=enabled?
    cockpitMaterial:original;
  },

  isCockpit(){
   return active;
  },

  dispose(){
   if(disposed)return;

   body.material=original;
   active=false;
   disposed=true;

   for(const material of cockpitMaterials){
    material.dispose();
   }
  }
 };
}

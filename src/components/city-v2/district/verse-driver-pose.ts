import * as THREE from 'three';
// The original character rig remains unchanged. A temporary two-bone pose
// uses the SUV's measured DriverSeat and steering-wheel coordinates.
// Unsupported rigs fall back to the normal private walking character.
type Chain=[THREE.Bone,THREE.Bone,THREE.Bone];
export function drivingRig(
 model:THREE.Object3D,
 root:THREE.Group,
 profile:'suv'|'imperial'='suv'
){
 const imperial=profile==='imperial';
 const bones:THREE.Bone[]=[];model.traverse(o=>{if((o as THREE.Bone).isBone)bones.push(o as THREE.Bone);});
 const rest=bones.map(b=>({b,p:b.position.clone(),q:b.quaternion.clone(),s:b.scale.clone()}));
 const name=(b:THREE.Bone)=>b.name.toLowerCase().replace(/[^a-z0-9]/g,'');
 const find=(aliases:string[])=>{for(const alias of aliases){const exact=bones.find(b=>name(b)===alias);if(exact)return exact;const suffix=bones.find(b=>name(b).endsWith(alias));if(suffix)return suffix;}return undefined;};
 const hips=find(['hips','pelvis','hip']),head=find(['head']);
 function limb(side:'left'|'right',leg:boolean):Chain|undefined{
  const short=side[0],names=(a:string[])=>a.flatMap(n=>[side+n,short+n,n+side,n+short]);
  const a=find(names(leg?['upleg','upperleg','thigh']:['upperarm','arm']));
  const b=find(names(leg?['lowerleg','calf','shin','leg']:['forearm','lowerarm','elbow']));
  const c=find(names(leg?['foot','ankle']:['hand','wrist']));
  if(!a||!b||!c||a===b||b===c)return undefined;
  const ancestor=(child:THREE.Object3D,parent:THREE.Object3D)=>{for(let node=child.parent;node;node=node.parent)if(node===parent)return true;return false;};
  return ancestor(b,a)&&ancestor(c,b)?[a,b,c]:undefined;
 }
 const arms=[limb('left',false),limb('right',false)],legs=[limb('left',true),limb('right',true)];
 const supported=Boolean(hips&&head&&arms.every(Boolean)&&legs.every(Boolean));
 const world=(b:THREE.Object3D)=>b.getWorldPosition(new THREE.Vector3());
 const restore=()=>{for(const {b,p,q,s} of rest){b.position.copy(p);b.quaternion.copy(q);b.scale.copy(s);}root.updateMatrixWorld(true);};
 function aim(b:THREE.Bone,child:THREE.Bone,target:THREE.Vector3){
  const origin=world(b),from=world(child).sub(origin),to=target.clone().sub(origin);
  if(from.lengthSq()<1e-8||to.lengthSq()<1e-8)return;
  const delta=new THREE.Quaternion().setFromUnitVectors(from.normalize(),to.normalize());
  const worldQ=b.getWorldQuaternion(new THREE.Quaternion());worldQ.premultiply(delta);
  const parentQ=b.parent?.getWorldQuaternion(new THREE.Quaternion())??new THREE.Quaternion();
  b.quaternion.copy(parentQ.invert().multiply(worldQ));b.updateMatrixWorld(true);
 }
 function solve(chain:Chain,target:THREE.Vector3,pole:THREE.Vector3){
  const [a,b,c]=chain,p=world(a),joint=world(b),end=world(c),l1=p.distanceTo(joint),l2=joint.distanceTo(end);
  if(Math.min(l1,l2)<.01)return;
  const delta=target.clone().sub(p),d=delta.length();if(d<.001)return;
  const dir=delta.normalize(),reach=THREE.MathUtils.clamp(d,Math.abs(l1-l2)+.001,l1+l2-.001);
  const along=(l1*l1-l2*l2+reach*reach)/(2*reach);
  const bend=pole.clone().sub(p);bend.addScaledVector(dir,-bend.dot(dir));
  if(bend.lengthSq()<1e-7)return;bend.normalize();
  const elbow=p.clone().addScaledVector(dir,along).addScaledVector(bend,Math.sqrt(Math.max(0,l1*l1-along*along)));
  aim(a,b,elbow);aim(b,c,p.clone().addScaledVector(dir,reach));
 }
 function pose(x:number,z:number,yaw:number,steer:number,cockpit:boolean){
  if(!supported||!hips||!head)return false;
  restore();root.position.set(x,.02,z);root.rotation.y=yaw;root.updateMatrixWorld(true);
  const car=(lx:number,ly:number,lz:number)=>new THREE.Vector3(x+lx*Math.cos(yaw)+lz*Math.sin(yaw),ly+.02,z-lx*Math.sin(yaw)+lz*Math.cos(yaw));
  if(imperial){
   root.position.add(car(.4,.78,.09).sub(world(hips)));
  }else{
   root.position.add(car(.4,.82,.14).sub(world(hips)));
  }root.updateMatrixWorld(true);
  const angle=steer*1.6;
  arms.forEach(chain=>{if(!chain)return;
   const side=world(chain[0]).sub(car(.4,0,0)).dot(new THREE.Vector3(Math.cos(yaw),0,-Math.sin(yaw)))>=0?1:-1;
   // Hands follow the same pivot angle as the visible steering rim.
   if(imperial){
    const dx=side*.125,dy=.075;
    solve(
     chain,
     car(
      .4+dx*Math.cos(angle)-dy*Math.sin(angle),
      .99+dx*Math.sin(angle)+dy*Math.cos(angle),
      .34
     ),
     car(.4+side*.34,.90,.05)
    );
   }else{
    const dx=side*.15,dy=.075;
    solve(chain,car(.4+dx*Math.cos(angle)-dy*Math.sin(angle),.99+dx*Math.sin(angle)+dy*Math.cos(angle),.625),car(.4+side*.34,.95,.18));
   }
  });
  legs.forEach(chain=>{if(!chain)return;
   const side=world(chain[0]).sub(car(.4,0,0)).dot(new THREE.Vector3(Math.cos(yaw),0,-Math.sin(yaw)))>=0?1:-1;
   if(imperial){
    solve(chain,car(.4+side*.11,.59,.73),car(.4+side*.11,.98,.63));
   }else{
    solve(chain,car(.4+side*.11,.59,.63),car(.4+side*.11,1.04,.63));
   }
  });
  // In cockpit view the camera occupies the driver's eyes; suppress only
  // the head bone during this temporary pose to prevent interior clipping.
  if(!imperial){
   if(cockpit)head.scale.multiplyScalar(.001);
  }
  root.visible=true;root.updateMatrixWorld(true);return true;
 }
 return {supported,pose,restore};
}

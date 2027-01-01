import * as THREE from 'three';

type Chain=[THREE.Bone,THREE.Bone,THREE.Bone];

/**
 * Reversible jump fallback for compatible humanoid rigs.
 * Authored jump clips take priority in the avatar controller.
 */
export function createJumpPose(
 model:THREE.Object3D,
 root:THREE.Group
){
 const bones:THREE.Bone[]=[];
 model.traverse(o=>{
  if(o instanceof THREE.Bone)bones.push(o);
 });

 const normalize=(s:string)=>
  s.toLowerCase().replace(/[^a-z0-9]/g,'');

 function find(aliases:string[]){
  for(const alias of aliases){
   const exact=bones.find(
    b=>normalize(b.name)===alias
   );
   if(exact)return exact;
   const suffix=bones.find(
    b=>normalize(b.name).endsWith(alias)
   );
   if(suffix)return suffix;
  }
  return undefined;
 }

 function ancestor(child:THREE.Object3D,parent:THREE.Object3D){
  for(let node=child.parent;node;node=node.parent){
   if(node===parent)return true;
  }
  return false;
 }

 function limb(side:'left'|'right',leg:boolean):Chain|undefined{
  const short=side[0];
  const names=(items:string[])=>items.flatMap(
   n=>[side+n,short+n,n+side,n+short]
  );
  const a=find(names(leg?
   ['upleg','upperleg','thigh']:
   ['upperarm','arm']));
  const b=find(names(leg?
   ['lowerleg','calf','shin','leg']:
   ['forearm','lowerarm','elbow']));
  const c=find(names(leg?
   ['foot','ankle']:['hand','wrist']));

  if(!a||!b||!c||a===b||b===c)return;
  if(!ancestor(b,a)||!ancestor(c,b))return;
  return [a,b,c];
 }

 const arms=[limb('left',false),limb('right',false)];
 const legs=[limb('left',true),limb('right',true)];
 const supported=arms.every(Boolean)&&legs.every(Boolean);

 const affected=new Set<THREE.Bone>();
 for(const chain of [...arms,...legs]){
  if(chain){
   affected.add(chain[0]);
   affected.add(chain[1]);
  }
 }

 let saved:Map<THREE.Bone,THREE.Quaternion>|null=null;

 function restore(){
  if(!saved)return;
  for(const [bone,q] of saved){
   bone.quaternion.copy(q);
  }
  saved=null;
  root.updateMatrixWorld(true);
 }

 function aim(
  bone:THREE.Bone,
  child:THREE.Bone,
  direction:THREE.Vector3
 ){
  const origin=bone.getWorldPosition(new THREE.Vector3());
  const from=child.getWorldPosition(new THREE.Vector3())
   .sub(origin);

  if(from.lengthSq()<1e-8||direction.lengthSq()<1e-8)return;

  const delta=new THREE.Quaternion().setFromUnitVectors(
   from.normalize(),direction.clone().normalize()
  );

  const q=bone.getWorldQuaternion(new THREE.Quaternion());
  q.premultiply(delta);

  const parent=bone.parent?.getWorldQuaternion(
   new THREE.Quaternion()
  )??new THREE.Quaternion();

  bone.quaternion.copy(parent.invert().multiply(q));
  bone.updateMatrixWorld(true);
 }

 function pose(velocity:number){
  if(!supported||!Number.isFinite(velocity))return false;

  restore();

  saved=new Map(
   [...affected].map(b=>[b,b.quaternion.clone()])
  );

  root.updateMatrixWorld(true);

  const q=root.getWorldQuaternion(new THREE.Quaternion());

  // Walking avatar faces its local positive Z axis.
  const direction=(x:number,y:number,z:number)=>
   new THREE.Vector3(x,y,z).normalize().applyQuaternion(q);

  const ascent=THREE.MathUtils.clamp(velocity/4.1,-1,1);
  const tuck=1-Math.abs(ascent);

  arms.forEach((chain,i)=>{
   if(!chain)return;
   const side=i===0?-1:1;
   aim(chain[0],chain[1],
    direction(side*.16,-.85,.22+ascent*.28));
   aim(chain[1],chain[2],
    direction(side*.10,-.15,.85));
  });

  legs.forEach((chain,i)=>{
   if(!chain)return;
   const lead=i===0?1:.65;
   aim(chain[0],chain[1],
    direction(0,-1,lead*(.22+tuck*.48)));
   aim(chain[1],chain[2],
    direction(0,-1,-(.30+tuck*.55)));
  });

  root.updateMatrixWorld(true);
  return true;
 }

 return {supported,pose,restore};
}

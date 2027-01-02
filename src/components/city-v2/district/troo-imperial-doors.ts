import * as THREE from 'three';

export const IMPERIAL_DOOR_IDS=['FL','FR','RL','RR'] as const;
export type ImperialDoorId=typeof IMPERIAL_DOOR_IDS[number];

const OPEN_ANGLE=THREE.MathUtils.degToRad(62);
const ANGULAR_SPEED=1.5;
const STOP_THRESHOLD=.25;

const PROFILES:Record<ImperialDoorId,{
 hinge:[number,number,number];sign:number
}>={
 FL:{hinge:[.956,.7,1.124],sign:-1},
 FR:{hinge:[-.956,.7,1.124],sign:1},
 RL:{hinge:[.968,.7,-.036],sign:-1},
 RR:{hinge:[-.968,.7,-.036],sign:1}
};

export function createImperialDoors(model:THREE.Object3D){
 const entries=IMPERIAL_DOOR_IDS.map(id=>{
  const name='Imperial_Door_'+id;
  const matches:THREE.Object3D[]=[];
  model.traverse(o=>{if(o.name===name)matches.push(o);});

  if(matches.length!==1||!(matches[0] instanceof THREE.Mesh))
   throw Error('Invalid Imperial door: '+id);

  const mesh=matches[0],profile=PROFILES[id];

  if(mesh.position.distanceTo(new THREE.Vector3(...profile.hinge))>.001
    ||mesh.userData.hingeAxis!=='Y'
    ||mesh.userData.openingSign!==profile.sign
    ||mesh.userData.maxOpeningDegrees!==64
    ||mesh.quaternion.angleTo(new THREE.Quaternion())>.001)
   throw Error('Invalid Imperial hinge: '+id);

  return {id,mesh,sign:profile.sign,target:0,angle:0};
 });

 const stopped=(speed:number)=>
  Number.isFinite(speed)&&Math.abs(speed)<STOP_THRESHOLD;

 const find=(id:ImperialDoorId)=>entries.find(e=>e.id===id);

 function isAt(id:ImperialDoorId,open:boolean){
  const e=find(id);
  const desired=open?OPEN_ANGLE:0;
  return !!e&&Math.abs(e.angle-desired)<1e-6
   &&Math.abs(e.target-desired)<1e-6;
 }

 return {
  meshes:entries.map(e=>e.mesh),

  request(id:ImperialDoorId,open:boolean,speed:number){
   const e=find(id);
   if(!e||!stopped(speed))return false;

   // One passenger-service door at a time.
   if(open&&entries.some(other=>
    other.id!==id&&!isAt(other.id,false)
   ))return false;

   e.target=open?OPEN_ANGLE:0;
   return true;
  },

  step(dt:number,speed:number){
   if(!stopped(speed)||!Number.isFinite(dt)||dt<=0)return false;
   const amount=Math.min(dt,.1)*ANGULAR_SPEED;

   for(const e of entries){
    const change=e.target-e.angle;
    e.angle+=Math.sign(change)*Math.min(Math.abs(change),amount);
    e.mesh.rotation.y=e.angle===0?0:e.sign*e.angle;
   }

   return true;
  },

  isAt,

  allClosed(){
   return entries.every(e=>isAt(e.id,false));
  }
 };
}

export type ImperialDoorController=
 ReturnType<typeof createImperialDoors>;

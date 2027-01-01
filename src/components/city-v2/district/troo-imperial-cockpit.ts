import * as THREE from 'three';
import {
 createCockpitDisplays,
 type CockpitDisplayProfile
} from './vehicle-cockpit-displays';

export {IMPERIAL_DRIVER_EYE} from '../../../lib/troo-world/verse-vehicle';

export const IMPERIAL_DISPLAY_PROFILE:CockpitDisplayProfile={
 clusterSize:[.31,.105],
 clusterPosition:[.40,1.075,.54],
 navigationSize:[.37,.14],
 navigationPosition:[-.035,1.065,.54]
};

export function createImperialCockpit(){
 const root=new THREE.Group();
 root.name='Imperial luxury cockpit';

 const leather=new THREE.MeshStandardMaterial({
  color:'#24262b',roughness:.86
 });
 const trim=new THREE.MeshStandardMaterial({
  color:'#15191f',roughness:.48
 });
 const metal=new THREE.MeshStandardMaterial({
  color:'#a1a9b2',metalness:.78,roughness:.32
 });
 const carpet=new THREE.MeshStandardMaterial({
  color:'#101217',roughness:1
 });
 const ambient=new THREE.MeshStandardMaterial({
  color:'#183c48',emissive:'#37c7e8',
  emissiveIntensity:.35
 });

 function panel(
  parent:THREE.Object3D,name:string,
  w:number,h:number,d:number,
  x:number,y:number,z:number,
  material:THREE.Material
 ){
  const mesh=new THREE.Mesh(
   new THREE.BoxGeometry(w,h,d),material
  );
  mesh.name=name;
  mesh.position.set(x,y,z);
  parent.add(mesh);
  return mesh;
 }

 // Floor and dashboard assembly.
 panel(root,'Imperial cabin floor',
  1.65,.08,2.45,0,.48,-.45,carpet);

 panel(root,'Imperial padded dashboard',
  1.65,.17,.36,0,1.00,.76,leather);

 panel(root,'Imperial dashboard lower fascia',
  1.65,.22,.12,0,.83,.65,trim);

 panel(root,'Imperial cabin firewall',
  1.65,.43,.06,0,.70,.97,trim);

 panel(root,'Imperial brushed metal dashboard trim',
  1.58,.025,.025,0,.985,.565,metal);

 panel(root,'Imperial ambient dashboard strip',
  1.56,.012,.018,0,.96,.558,ambient);

 // Front seats and door trim.
 for(const side of [-1,1]){
  const x=side*.43;

  panel(root,'Imperial seat cushion',
   .49,.16,.52,x,.65,-.40,leather);

  const back=panel(root,'Imperial seat back',
   .49,.53,.14,x,.94,-.69,leather);
  back.rotation.x=-.12;

  panel(root,'Imperial headrest',
   .27,.17,.12,x,1.29,-.73,leather);

  panel(root,'Imperial inner door trim',
   .09,.47,1.20,side*.84,.79,-.12,leather);

  panel(root,'Imperial door armrest',
   .13,.07,.52,side*.77,.92,-.12,trim);

  panel(root,'Imperial door ambient strip',
   .014,.012,1.02,side*.78,1.01,-.12,ambient);
 }

 // Center console.
 panel(root,'Imperial center console',
  .24,.25,.85,0,.72,-.05,trim);

 panel(root,'Imperial console leather armrest',
  .23,.08,.34,0,.89,-.29,leather);

 panel(root,'Imperial console metal trim',
  .20,.018,.34,0,.86,.12,metal);

 // Steering wheel pivot.
 const wheel=new THREE.Group();
 wheel.name='Imperial cockpit steering pivot';
 wheel.position.set(.40,.99,.34);
 root.add(wheel);

 const rim=new THREE.Mesh(
  new THREE.TorusGeometry(.145,.023,12,48),
  leather
 );
 rim.name='Imperial leather steering rim';
 wheel.add(rim);

 for(const angle of [0,Math.PI*2/3,Math.PI*4/3]){
  const spoke=new THREE.Mesh(
   new THREE.BoxGeometry(.115,.034,.028),metal
  );
  spoke.position.set(
   Math.cos(angle)*.075,
   Math.sin(angle)*.075,0
  );
  spoke.rotation.z=angle;
  wheel.add(spoke);
 }

 const hub=new THREE.Mesh(
  new THREE.CylinderGeometry(.065,.065,.04,24),
  trim
 );
 hub.rotation.x=Math.PI/2;
 wheel.add(hub);

 panel(root,'Imperial steering column',
  .075,.075,.24,.40,.99,.46,trim);

 // Shared live instrument and navigation displays.
 const displays=createCockpitDisplays(
  root,IMPERIAL_DISPLAY_PROFILE
 );

 root.visible=false;

 return {
  root,
  displays,
  pose(speed:number,steer:number){
   wheel.rotation.z=steer*1.6;
   displays.speed(speed);
  },
  setVisible(visible:boolean){
   root.visible=visible;
  }
 };
}

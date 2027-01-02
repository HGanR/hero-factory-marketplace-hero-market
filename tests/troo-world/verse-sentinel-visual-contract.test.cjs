const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {splitSentinelBody,SENTINEL_HINGE,SENTINEL_DOOR_ANGLE}=require('../../src/lib/troo-world/verse-sentinel-door-mesh.ts');
const {sentinelTransfer,SENTINEL_TRANSFER_SECONDS}=require('../../src/lib/troo-world/verse-sentinel-transfer.ts');
const area=(a,b,c)=>{const u=b.map((x,i)=>x-a[i]),v=c.map((x,i)=>x-a[i]);return Math.hypot(u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0])/2;};
test('original Sentinel front panels separate without losing the original textured body area',()=>{
 const file=fs.readFileSync(path.resolve(__dirname,'../../public/troo-verse/vehicles/troo-sentinel-wheel-rig.glb'));
 const length=file.readUInt32LE(12),doc=JSON.parse(file.subarray(20,20+length).toString()),base=28+length;
 function accessor(id){
  const a=doc.accessors[id],v=doc.bufferViews[a.bufferView],dims={SCALAR:1,VEC2:2,VEC3:3}[a.type];
  const size=a.componentType===5123?2:4;
  const offset=base+(v.byteOffset||0)+(a.byteOffset||0);
  return i=>Array.from({length:dims},(_,j)=>{
   const start=offset+i*(v.byteStride||dims*size)+j*size;
   return a.componentType===5126?file.readFloatLE(start):size===2?file.readUInt16LE(start):file.readUInt32LE(start);
  });
 }
 const primitive=doc.meshes.find(m=>m.name==='Sentinel_Body').primitives[0],p=accessor(primitive.attributes.POSITION),n=accessor(primitive.attributes.NORMAL),uv=accessor(primitive.attributes.TEXCOORD_0),idx=accessor(primitive.indices);
 const triangles=[];let original=0;
 for(let i=0;i<doc.accessors[primitive.indices].count;i+=3){
  const tri=[i,i+1,i+2].map(k=>{const j=idx(k)[0];return {position:p(j),normal:n(j),uv:uv(j)};});
  original+=area(...tri.map(v=>v.position));triangles.push(tri);
 }
 const parts=splitSentinelBody(triangles,true);let total=0;
 for(const [name,m] of Object.entries(parts)){
  assert(m.position.length>900,name);
  assert.equal(m.normal.length,m.position.length);assert.equal(m.uv.length,m.position.length*2/3);
  assert(m.position.every(Number.isFinite)&&m.uv.every(Number.isFinite));
  for(let i=0;i<m.position.length;i+=9)total+=area(m.position.slice(i,i+3),m.position.slice(i+3,i+6),m.position.slice(i+6,i+9));
 }
 assert(Math.abs(total-original)<1e-4,'clipping preserves triangle surface area when doors are shut');
 assert(parts.rear.position.length>900);
 assert(parts.rear.position.filter((_,i)=>i%3===0).every(x=>x<=-.64+1e-6));
 for(const [panel,side] of [[parts.left,1],[parts.right,-1]]){
  assert(panel.position.filter((_,i)=>i%3===0).every(x=>x*side>=.64-1e-6));
  const rearZ=Math.min(...panel.position.filter((_,i)=>i%3===2));
  const angle=-side*SENTINEL_DOOR_ANGLE;
  const movedX=side*SENTINEL_HINGE.x+Math.sin(angle)*(rearZ-SENTINEL_HINGE.z);
  assert(movedX*side>1.8,'rear door edge swings outward');
 }
});
test('both doors fully open before the seated guard crosses the opening',()=>{
 for(const entering of [false,true]){
  for(let t=0;t<=SENTINEL_TRANSFER_SECONDS;t+=.01){
   const s=sentinelTransfer(t,entering);
   if(s.outside>1e-6&&s.outside<1-1e-6)assert(s.door>.999,'no passing through a closed door');
  }
  assert.equal(sentinelTransfer(0,entering).door,0);
  assert.equal(sentinelTransfer(SENTINEL_TRANSFER_SECONDS,entering).door,0);
 }
 assert.equal(sentinelTransfer(0,false).outside,0);
 assert.equal(sentinelTransfer(SENTINEL_TRANSFER_SECONDS,false).outside,1);
 assert.equal(sentinelTransfer(0,true).outside,1);
 assert.equal(sentinelTransfer(SENTINEL_TRANSFER_SECONDS,true).outside,0);
});

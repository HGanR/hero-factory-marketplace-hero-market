import {test} from "node:test";
import assert from "node:assert/strict";
import {operate,brief} from "./merchant-production-contract.ts";
const id="12345678-1234-1234-1234-123456789abc",worker="a".repeat(32),project="b".repeat(32);
const b={businessName:"Fictional",location:"Atlanta",officialWebsite:"https://merchant.example.com",objective:"Showroom",fidelity:"concept-redesign",identityConfirmed:true};
function store(){let row=null;const p={get:async()=>row,create:async(i,v,h)=>{if(row)throw Error();row={id:i,brief:v,state:"queued",workerId:null,localProjectId:null,requestHash:h};},claim:async(i,w)=>{if(!row||row.state!=="queued")return false;row={...row,state:"claimed",workerId:w};return true;},acknowledge:async(i,w,j)=>{if(!row||row.state!=="claimed"||row.workerId!==w)return false;row={...row,state:"imported",localProjectId:j};return true;},report:async(i,w,j,previous,next)=>{if(!row||row.id!==i||row.workerId!==w||row.localProjectId!==j||JSON.stringify(row.progress??null)!==JSON.stringify(previous))return false;row={...row,progress:next};return true;},cancel:async()=>{if(!row||row.state!=="queued")return false;row={...row,state:"cancelled"};return true;}};return p;}
const submit={operation:"submit",requestId:id,brief:b,confirmed:true};
test("explicit consent, same request dedup, changed brief rejects",async()=>{const p=store();await assert.rejects(operate({...submit,confirmed:false},p));const x=await operate(submit,p);assert.deepEqual(x,await operate(submit,p));await assert.rejects(operate({...submit,brief:{...b,objective:"Different"}},p));});
test("claim only once and acknowledge only same worker",async()=>{const p=store();await operate(submit,p);const x=await operate({operation:"claim",requestId:id,workerId:worker},p);assert.equal(x?.state,"claimed");await assert.rejects(operate({operation:"claim",requestId:id,workerId:project},p));await assert.rejects(operate({operation:"acknowledge",requestId:id,workerId:project,localProjectId:project},p));const ack={operation:"acknowledge",requestId:id,workerId:worker,localProjectId:project};assert.equal((await operate(ack,p))?.state,"imported");assert.deepEqual(await operate(ack,p),await operate(ack,p));});
test("cancel before claim only",async()=>{const p=store();await operate(submit,p);assert.equal((await operate({operation:"cancel",requestId:id},p))?.state,"cancelled");await assert.rejects(operate({operation:"claim",requestId:id,workerId:worker},p));});
test("invalid website, unknown fields or no confirmation fail",()=>{for(const officialWebsite of ["http://merchant.example.com","https://127.0.0.1","https://a.internal","https://user@merchant.example.com","https://merchant.example.com/#x"])assert.throws(()=>brief({...b,officialWebsite}));assert.throws(()=>brief({...b,owner:"other"}));assert.throws(()=>brief({...b,identityConfirmed:false}));});

const civil={kind:"civil-concept",cityName:"Troo City",buildings:[{name:"Studio",floors:2}],glass:"clear",neon:true};
test("civil explicit feature gate and idempotency with isolated brief",async()=>{const p=store();const req={...submit,brief:civil};await assert.rejects(operate(req,p));const x=await operate(req,p,true);assert.deepEqual(x?.brief,civil);assert.deepEqual(await operate(req,p,true),x);});
test("civil rejects unsupported floors, duplicate signs, arbitrary fields and missing consent",async()=>{for(const bad of [{...civil,buildings:[{name:"Tower",floors:3}]},{...civil,buildings:[{name:"Tower",floors:1},{name:"tower",floors:2}]},{...civil,script:"run"},{...civil,glass:"unrecognized"}])assert.throws(()=>brief(bad));await assert.rejects(operate({...submit,brief:civil,confirmed:false},store(),true));});

test("only the imported civil receiver can report progress; no false or regressing completion",async()=>{
 const p=store();await operate({...submit,brief:civil},p,true);
 await operate({operation:"claim",requestId:id,workerId:worker},p);
 await operate({operation:"acknowledge",requestId:id,workerId:worker,localProjectId:project},p);
 const req={operation:"report",requestId:id,workerId:worker,localProjectId:project,progress:{state:"running",completed:0,total:1}};
 await assert.rejects(operate({...req,workerId:project},p));await assert.rejects(operate({...req,progress:{state:"ready-for-review",completed:0,total:1}},p));
 assert.deepEqual((await operate(req,p))?.progress,req.progress);
 const done={...req,progress:{state:"ready-for-review",completed:1,total:1}};
 assert.deepEqual((await operate(done,p))?.progress,done.progress);
 await assert.rejects(operate(req,p));
});
test('civil reference JPEG envelope stays in canonical brief and binds request hash',async()=>{
 const referenceImage=Buffer.from([255,216,255,224,0,1,255,217]).toString('base64');
 const p=store(),req={...submit,brief:{...civil,referenceImage}};
 const row=await operate(req,p,true);assert.equal(row.brief.referenceImage,referenceImage);
 await assert.rejects(operate({...req,brief:civil},p,true));
 for(const bad of ['abcd','a'.repeat(48004),' /9j/2Q=='])assert.throws(()=>brief({...civil,referenceImage:bad}));
});

test("civil optional dimensions are bounded and paired in request hash",async()=>{
 const p=store();const b={...civil,buildings:[{name:"Studio",floors:2,width:30,depth:40}]};
 const row=await operate({...submit,brief:b},p,true);assert.deepEqual(row.brief.buildings,b.buildings);
 for(const sizes of [{width:30},{width:11,depth:40},{width:30.5,depth:40},{width:61,depth:40}])assert.throws(()=>brief({...civil,buildings:[{name:"Studio",floors:2,...sizes}]}));
 await assert.rejects(operate({...submit,brief:{...b,buildings:[{...b.buildings[0],width:31}]}},p,true));
});

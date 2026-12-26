import assert from "node:assert/strict";
import { test } from "node:test";
import { buildWorkforceNetworkView } from "./workforce-network-view";
import { createDefaultAgentIntelligenceRecords } from "../agent-intelligence-bus";

const slots=[{routeKey:"skipper",displayName:"SKIPPER",domainLabel:"Nexus"},{routeKey:"executive_admin",displayName:"Executive Admin",domainLabel:"Admin"},{routeKey:"reality",displayName:"Reality",domainLabel:"ENGAGEMENT"},{routeKey:"reality",displayName:"Reality",domainLabel:"ENGAGEMENT"},{routeKey:"jarva",displayName:"Jarva",domainLabel:"TRUST"}];
const agent={id:"owned-1",name:"Reality",description:null,status:"draft",runtimeType:"general",assignments:[],assignmentStatus:"unknown" as const};
test("configured desks remain visible when the owner registry is unavailable",()=>{
 const nodes=buildWorkforceNetworkView(slots,createDefaultAgentIntelligenceRecords(),null);
 assert.deepEqual(nodes.map(n=>[n.key,n.status]),[["desk:reality","unknown"],["desk:jarva","unknown"]]);
 assert.ok(nodes.every(n=>n.source==="desk"));
});
test("real owned agents and configured desks are distinct, even with matching names",()=>{
 const nodes=buildWorkforceNetworkView(slots,[],[agent]);
 assert.deepEqual(nodes.map(n=>n.key),["desk:reality","desk:jarva","registry:owned-1"]);
 assert.equal(nodes[2].source,"registry");
});
test("Skipper remains the sole executive node, not a satellite",()=>{
 const nodes=buildWorkforceNetworkView(slots,[],[{...agent,name:"Skipper"},{...agent,name:"other",runtimeType:"executive_admin"},{...agent,name:"Executive Admin"}]);
 assert.equal(nodes.length,2);
});
test("only real metrics are surfaced and configured-only desks are never marked online",()=>{
 const metrics=createDefaultAgentIntelligenceRecords().map(a=>a.agentKey==="reality"?{...a,status:"online" as const,source:"db" as const}:a);
 const nodes=buildWorkforceNetworkView(slots,metrics,[]);
 assert.equal(nodes[0].status,"online");
 assert.equal(nodes[1].status,"unknown");
});

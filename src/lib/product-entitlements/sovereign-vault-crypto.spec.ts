import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import ts from "typescript";
import vm from "node:vm";
import * as crypto from "node:crypto";
const source=readFileSync("src/lib/product-entitlements/sovereign-vault-crypto.ts","utf8");
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function vault(key?:string){
 const exports:any={};
 vm.runInNewContext(compiled,{exports,require:(name:string)=>{if(name==="server-only")return {};if(name==="node:crypto")return crypto;throw Error(name);},Buffer,process:{env:{SOVEREIGN_VAULT_KEY:key}}});
 return exports;
}
test("encrypted vault round trip, random IV, owner and project binding",()=>{
 const v=vault("ab".repeat(32)),draft={title:"Private title",project:{version:1,name:"Private identity"}};
 const a=v.encryptSovereignProject(1,"project-a",draft),b=v.encryptSovereignProject(1,"project-a",draft);
 assert.notEqual(a,b);assert.ok(!a.includes(draft.title));assert.ok(!a.includes(draft.project.name));
 assert.equal(JSON.stringify(v.decryptSovereignProject(1,"project-a",a)),JSON.stringify(draft));
 assert.throws(()=>v.decryptSovereignProject(2,"project-a",a));
 assert.throws(()=>v.decryptSovereignProject(1,"project-b",a));
 const envelope=JSON.parse(a);const bytes=Buffer.from(envelope.data,"base64");bytes[0]^=1;envelope.data=bytes.toString("base64");
 assert.throws(()=>v.decryptSovereignProject(1,"project-a",JSON.stringify(envelope)));
 assert.throws(()=>vault("cd".repeat(32)).decryptSovereignProject(1,"project-a",a));
});
test("missing or malformed vault key fails closed",()=>{
 for(const key of [undefined,"invalid"])assert.throws(()=>vault(key).encryptSovereignProject(1,"project-a",{}));
});

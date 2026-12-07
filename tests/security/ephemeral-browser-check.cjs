const { chromium } = require("playwright");
const ts = require("typescript");
const fs = require("node:fs");
const assert = require("node:assert/strict");
const root = "src/lib/accounting/";
function compile(name) {
  return ts.transpileModule(fs.readFileSync(root+name+".ts","utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
}
(async()=>{
  const browser=await chromium.launch({headless:true});
  try {
    const context=await browser.newContext({serviceWorkers:"block"});
    const page=await context.newPage();
    await page.route("https://privacy-test.invalid/",r=>r.fulfill({contentType:"text/html",body:"<!doctype html><title>Isolated privacy test</title>"}));
    await page.goto("https://privacy-test.invalid/");
    const requests=[], logs=[];
    context.on("request",r=>requests.push(r.url()));
    page.on("console",m=>logs.push(m.text()));
    page.on("pageerror",e=>logs.push(e.message));
    await context.route("**/*",r=>r.abort());
    const result=await page.evaluate(async ({parser,engine})=>{
      const modules={};
      function load(name,code){
        const exports={};
        new Function("exports","require",code)(exports,n=>{if(!(n in modules))throw Error("Unexpected import");return modules[n];});
        modules[name]=exports;
      }
      load("./private-document-analysis",parser);
      load("./ephemeral-financial-analysis",engine);
      const bytes=new TextEncoder().encode("date,description,amount,account\n2026-01-01,PRIVATE_CANARY_NAME,12.34,PRIVATE_CANARY_ACCOUNT\n").buffer;
      const output=modules["./ephemeral-financial-analysis"].analyzeEphemeralFinancialCsv(bytes,{date:0,description:1,amount:2,header:true,positiveMeans:"inflow"});
      return {output,cleared:new Uint8Array(bytes).every(v=>v===0),local:localStorage.length,session:sessionStorage.length,databases:(await indexedDB.databases()).length,caches:(await caches.keys()).length};
    },{parser:compile("private-document-analysis"),engine:compile("ephemeral-financial-analysis")});
    assert.equal(result.output.transactions[0].cents,1234);
    assert.equal(JSON.stringify(result).includes("PRIVATE_CANARY"),false);
    assert.equal(result.cleared,true);
    for(const key of ["local","session","databases","caches"])assert.equal(result[key],0,key);
    assert.deepEqual(requests,[]);
    assert.deepEqual(logs,[]);
    console.log("PASS: isolated Chromium processor canary; no observed network, console or persistent browser storage");

    // Separate context: real IndexedDB and Web Crypto, simulated member-session endpoint.
    const vaultContext=await browser.newContext({serviceWorkers:"block"});
    try {
      let owner="101";
      await vaultContext.route("**/*",r=>{
        const url=r.request().url();
        if(url==="https://vault-test.invalid/") return r.fulfill({contentType:"text/html",body:"<!doctype html><title>Vault isolation</title>"});
        if(url==="https://vault-test.invalid/api/financial-readiness/vault-session") return r.fulfill({status:owner?200:401,contentType:"application/json",body:JSON.stringify({owner})});
        return r.abort();
      });
      const vault=await vaultContext.newPage();
      await vault.goto("https://vault-test.invalid/");
      await vault.evaluate(codes=>{
        const modules={};
        for(const [name,code] of codes){
          const exports={};
          new Function("exports","require",code)(exports,n=>{if(!(n in modules))throw Error("Unexpected import");return modules[n];});
          modules[name]=exports;
        }
        window.testStore=modules["./private-document-store"];
      },["private-vault-crypto","private-document-crypto","private-document-store"].map(n=>["./"+n,compile(n)]));
      const id=await vault.evaluate(async()=>{
        const s=window.testStore,p="synthetic-passphrase-101",signal=new AbortController().signal;
        const id=await s.savePrivateDocument("101",p,new TextEncoder().encode("SYNTHETIC_PRIVATE_101").buffer,signal,{name:"synthetic.csv",mimeType:"text/csv"});
        window.testBackup=await s.exportPrivateDocument("101",id,p,signal);
        return id;
      });
      owner="202";
      const denied=await vault.evaluate(async id=>{
        const s=window.testStore,p="synthetic-passphrase-101",signal=new AbortController().signal;
        const list=await s.listPrivateDocuments("202",p,signal);
        const attempts=[()=>s.readPrivateDocument("101",id,p,signal),()=>s.readPrivateDocument("202",id,p,signal),()=>s.deletePrivateDocument("101",id,p,signal),()=>s.exportPrivateDocument("101",id,p,signal),()=>s.restorePrivateDocument("202",window.testBackup,p,signal)];
        return {count:list.length,blocked:await Promise.all(attempts.map(async fn=>{try{await fn();return false;}catch{return true;}}))};
      },id);
      assert.equal(denied.count,0);
      assert.deepEqual(denied.blocked,[true,true,true,true,true]);
      owner="101";
      assert.equal(await vault.evaluate(async id=>new TextDecoder().decode(await window.testStore.readPrivateDocument("101",id,"synthetic-passphrase-101",new AbortController().signal)),id),"SYNTHETIC_PRIVATE_101");
      owner=null;
      assert.equal(await vault.evaluate(async id=>{try{await window.testStore.readPrivateDocument("101",id,"synthetic-passphrase-101",new AbortController().signal);return false;}catch{return true;}},id),true);
      console.log("PASS: real browser IndexedDB isolation with simulated member sessions, cross-owner backup rejection and session revocation");
    } finally {await vaultContext.close();}

  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

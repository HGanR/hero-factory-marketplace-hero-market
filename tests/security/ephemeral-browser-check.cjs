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
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

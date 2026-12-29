const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),ts=require("typescript");
const source=fs.readFileSync(path.resolve(__dirname,"../../src/lib/executive-agent/skipper-commercial-ai-provider.ts"),"utf8");
const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
function fixture(overrides={}) {
 const env={VERCEL_ENV:"production",SKIPPER_COMMERCIAL_AI_ENABLED:"true",SKIPPER_COMMERCIAL_AI_PRIVACY_REVIEWED:"true",
  SKIPPER_COMMERCIAL_AI_USE_EXISTING_OPENAI_KEY:"true",SKIPPER_COMMERCIAL_AI_MODEL:"gpt-4o-mini",OPENAI_API_KEY:"synthetic-shared-key",...overrides};
 const calls=[],m={exports:{}};
 new Function("require","module","exports","process","fetch",compiled)(id=>{assert.equal(id,"server-only");return {};},m,m.exports,{env},async(url,options)=>{
   calls.push({url,options});return new Response(JSON.stringify({choices:[{finish_reason:"stop",message:{content:"READY"}}]}));
 });
 return {api:m.exports,calls};
}
const prompt=[{role:"user",content:"Synthetic check"}];
test("explicit production shared credential opt-in uses fixed OpenAI endpoint without request storage",async()=>{
 const f=fixture();assert.equal(f.api.isSkipperCommercialProviderConfigured(),true);
 assert.equal(await f.api.invokeSkipperCommercialAi(prompt),"READY");
 assert.equal(f.calls.length,1);
 assert.equal(f.calls[0].url,"https://api.openai.com/v1/chat/completions");
 assert.equal(f.calls[0].options.headers.Authorization,"Bearer synthetic-shared-key");
 const body=JSON.parse(f.calls[0].options.body);
 assert.equal(body.store,false);assert.deepEqual(body.messages,prompt);
});
test("dedicated credential takes precedence",async()=>{
 const f=fixture({SKIPPER_COMMERCIAL_AI_API_KEY:"synthetic-dedicated-key"});
 await f.api.invokeSkipperCommercialAi(prompt);
 assert.equal(f.calls[0].options.headers.Authorization,"Bearer synthetic-dedicated-key");
});
for(const overrides of [
 {VERCEL_ENV:"preview"},{VERCEL_ENV:"development"},{VERCEL_ENV:undefined},
 {SKIPPER_COMMERCIAL_AI_USE_EXISTING_OPENAI_KEY:undefined},{SKIPPER_COMMERCIAL_AI_USE_EXISTING_OPENAI_KEY:"false"},
 {SKIPPER_COMMERCIAL_AI_ENABLED:"false"},{SKIPPER_COMMERCIAL_AI_PRIVACY_REVIEWED:"false"},
 {OPENAI_API_KEY:""},{SKIPPER_COMMERCIAL_AI_MODEL:"invalid model"}
]) test("fallback fails closed "+JSON.stringify(overrides),async()=>{
 const f=fixture(overrides);assert.equal(f.api.isSkipperCommercialProviderConfigured(),false);
 await assert.rejects(f.api.invokeSkipperCommercialAi(prompt),/Commercial AI provider unavailable/);
 assert.equal(f.calls.length,0);
});

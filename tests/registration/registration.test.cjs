const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const vm=require('node:vm');const ts=require('typescript');const root=path.resolve(__dirname,'../..');
function fixture(consentOnly=false){let accounts=[],events=[],preferences=[],backup;const env={failEvent:false,closed:0};const db={async execute(sql,values){if(sql.startsWith('SELECT id'))return [accounts.filter(a=>a.email===values[0]||a.username===values[1])];if(sql.startsWith('INSERT INTO marketplace')){const id=accounts.length+1;accounts.push({id,email:values[0],username:values[1],isApproved:false,isActive:false,passwordHash:null});return [{insertId:id}];}if(sql.startsWith('INSERT INTO site_analytics')){if(env.failEvent)throw Error('Injected event failure');events.push({eventType:values[4],source:values[5],metadata:JSON.parse(values[8])});return [{}];}if(sql.includes('INSERT INTO skipper_correspondence_preferences')){preferences.push({memberId:values[0],email:values[1]});return [{}];}throw Error(sql);},async beginTransaction(){backup=structuredClone({accounts,events,preferences});},async commit(){backup=null;},async rollback(){({accounts,events,preferences}=backup);},async end(){env.closed++;}};
const cache={};function load(file){if(cache[file])return cache[file];const module={exports:{}};const code=ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,esModuleInterop:true,target:ts.ScriptTarget.ES2022}}).outputText;vm.runInNewContext(code,{module,exports:module.exports,process:{env:{DATABASE_URL:'test',...(consentOnly?{SKIPPER_REGISTRATION_CONSENT_ONLY_ENABLED:'true'}:{})}},TextDecoder,Response,console,require:id=>{if(id==='server-only')return {};if(id==='@/lib/db/verified-application-connection')return {createVerifiedApplicationConnection:async()=>db};if(id==='@/lib/marketplace/skipper-public-request-guard')return {enforceSkipperPublicRequestLimit:async()=>({allowed:true})};if(id==='@/lib/marketplace/skipper-email-verification-store')return {issueSkipperEmailVerification:async()=>{throw Error('Unexpected verification token');}};if(id==='@/lib/marketplace/skipper-verification-outbox')return {enqueueSkipperVerification:async()=>{throw Error('Unexpected verification email');}};if(id==='next/server')return {NextResponse:{json:(body,options)=>new Response(JSON.stringify(body),options)}};if(id==='mysql2/promise')return {__esModule:true,default:{createConnection:async()=>db}};if(id==='@/lib/db/mysql2-connection-options')return {mysql2ConnectionOptionsFromUrl:value=>value};if(id.startsWith('@/'))return load('src/'+id.slice(2)+'.ts');return require(id);}});cache[file]=module.exports;return module.exports;}
return {env,db,load,accounts:()=>accounts,events:()=>events,preferences:()=>preferences,post:body=>load('src/app/api/marketplace/register/route.ts').POST(new Request('https://troothhurtz.app/api/marketplace/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}))};}
test('website and mobile create shared pending accounts and one source-labelled analytics receipt each',async()=>{const f=fixture();for(const registrationSource of ['website','mobile']){const r=await f.post({username:registrationSource,email:registrationSource+'@example.test',registrationSource,isApproved:true});assert.equal(r.status,200);const body=await r.json();assert.equal(body.pending,true);assert.equal(body.analyticsRecorded,true);}assert.equal(f.accounts().filter(a=>!a.isApproved).length,2);assert.ok(f.accounts().every(a=>a.passwordHash===null&&!a.isActive));assert.deepEqual(f.events().map(e=>e.metadata.eventName),['account.registration.website','account.registration.mobile']);assert.ok(f.events().every(e=>e.metadata.accountStatus==='pending'&&e.metadata.paymentVerified===false));});
test('duplicate retries do not add another account or analytics receipt',async()=>{const f=fixture();const input={email:'member@example.test',username:'Member'};assert.equal((await f.post(input)).status,200);assert.equal((await f.post(input)).status,409);assert.equal(f.accounts().length,1);assert.equal(f.events().length,1);});
test('analytics failure rolls back account creation so pending and analytics remain consistent',async()=>{const f=fixture();f.env.failEvent=true;assert.equal((await f.post({email:'member@example.test',username:'Member'})).status,503);assert.equal(f.accounts().length,0);assert.equal(f.events().length,0);assert.equal(f.env.closed,1);});
test('registration validates before opening storage and normalizes email',async()=>{const f=fixture();assert.equal((await f.post({email:'invalid',username:'Member'})).status,400);assert.equal(f.env.closed,0);assert.equal((await f.post({email:' MEMBER@EXAMPLE.TEST ',username:' Member '})).status,200);assert.equal(f.accounts()[0].email,'member@example.test');});
test('briefing keeps source counts and mobile PayPal triggers separate from confirmed payments',()=>{const f=fixture();const calculate=f.load('src/lib/analytics/registration-briefing.ts').registrationBriefingActivity;assert.deepEqual(JSON.parse(JSON.stringify(calculate([{eventName:'account.registration.mobile',clicks:2},{eventName:'account.registration.website',clicks:3},{eventName:'mobile.troo_token.paypal.open',clicks:4},{eventName:'unrelated',clicks:99}]))),{mobile:2,website:3,total:5,mobileTrooPayPalClicks:4});});

test("one-contact registration stores explicit consent without issuing mailbox verification", async () => {
  const f = fixture(true);
  const registration = f.load("src/lib/marketplace/registration.ts");
  const input = registration.registrationInput({
    email: "consented@example.com",
    username: "consented",
    registrationSource: "website",
    skipperEmailConsent: true
  });
  const result = await registration.registerPendingAccount(f.db, input);
  assert.deepEqual(f.preferences(), [{memberId: 1, email: "consented@example.com"}]);
  assert.equal(result.publicResult.correspondenceQueued, false);
  assert.match(result.publicResult.message, /one introductory email/);
});
test("one-contact registration never infers consent from an unchecked checkbox", async () => {
  const f = fixture(true);
  const registration = f.load("src/lib/marketplace/registration.ts");
  const input = registration.registrationInput({
    email: "no-consent@example.com",
    username: "no-consent",
    registrationSource: "website",
    skipperEmailConsent: false
  });
  await registration.registerPendingAccount(f.db, input);
  assert.equal(f.preferences().length, 0);
});

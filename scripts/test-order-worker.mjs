// Run with Node 22.13+ (built-in TypeScript transform). No network or real secrets.
import assert from 'node:assert/strict';
import { stripTypeScriptTypes } from 'node:module';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import test, { after } from 'node:test';
const dir=await fs.mkdtemp(path.join(os.tmpdir(),'flora-order-worker-test-'));
const dirUrl=new URL('../src/lib/',import.meta.url);
for (const file of ['firebaseServerConfig','serverFirestoreAdmin']) {
 const source=await fs.readFile(new URL(file+'.ts',dirUrl),'utf8');
 await fs.writeFile(path.join(dir,file+'.js'),stripTypeScriptTypes(source,{mode:'transform'}));
}
await fs.writeFile(path.join(dir,'package.json'),' {"type":"module"}');
process.env.FIREBASE_PROJECT_ID='mock-project';
process.env.FIREBASE_API_KEY='mock-public-key';
process.env.FIREBASE_FIRESTORE_DATABASE_ID='mock-db';
delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
delete process.env.FIRESTORE_EMULATOR_HOST;
const fixture={uid:'mockWorker',email:'test-worker@florafaten.store',password:'TEST_ONLY_NOT_A_REAL_PASSWORD_123456789'};
const realFetch=globalThis.fetch;
let sequence=0;
function freshModule() { return import(pathToFileURL(path.join(dir,'serverFirestoreAdmin.js')).href+'?test='+ ++sequence); }
const token=(patch={})=>'e30.'+Buffer.from(JSON.stringify({sub:fixture.uid,aud:'mock-project',iss:'https://securetoken.google.com/mock-project',firebase:{sign_in_provider:'password'},...patch})).toString('base64url')+'.mock';
function mockSignIn(patch={}) {return Response.json({localId:fixture.uid,idToken:token(),expiresIn:'3600',...patch});}
const ctx={preferServiceAccount:true,useOrderWorker:true};
test('missing worker credential preserves fail-closed behavior',async()=>{delete process.env.FIREBASE_ORDER_WORKER_JSON; const m=await freshModule();assert.equal(m.hasOrderFirestorePrivilege(),false);assert.equal(await m.getFirestoreDocServer('orders','missing',ctx),null);});
test('configured worker not considered generic administrative privilege; no implicit credential use',async()=>{process.env.FIREBASE_ORDER_WORKER_JSON=JSON.stringify(fixture);const m=await freshModule();assert.equal(m.hasOrderFirestorePrivilege(),true);assert.equal(m.hasServerFirestorePrivilege(),false);assert.equal(m.isOrderWorkerUid(fixture.uid),true);globalThis.fetch=async()=>assert.fail('unsolicited authentication'); assert.equal(await m.getFirestoreDocServer('users','customer'),null);});
test('correct worker Firebase ID token exclusively used on explicitly opted-in requests',async()=>{process.env.FIREBASE_ORDER_WORKER_JSON=JSON.stringify(fixture);const m=await freshModule();let signIns=0;globalThis.fetch=async(url,opts)=>{if(url.startsWith('https://identitytoolkit.googleapis.com/')){signIns++;assert.equal(opts.redirect,'error');return mockSignIn();}assert.match(url,/^https:\/\/firestore.googleapis.com/);assert.equal(opts.headers.Authorization,'Bearer '+token());return Response.json({fields:{id:{stringValue:'test-order'}}});};const results=await Promise.all([m.getFirestoreDocServer('orders','test-order',ctx),m.getFirestoreDocServer('orders','test-order',ctx)]);assert.equal(results[0].id,'test-order');assert.equal(signIns,1);});
test('unexpected UID, project, or provider is rejected before Firestore',async()=>{for(const bad of [{localId:'other'},{idToken:token({aud:'other'})},{idToken:token({firebase:{sign_in_provider:'google.com'}})}]){const m=await freshModule();globalThis.fetch=async(url)=>{assert.match(url,/identitytoolkit/);return mockSignIn(bad);};await assert.rejects(m.getFirestoreDocServer('orders','test-order',ctx),/identity mismatch/);}});
test('signed ordinary caller never switched to worker on explicit caller authorization',async()=>{const m=await freshModule();globalThis.fetch=async(url,opts)=>{assert.match(url,/firestore.googleapis.com/);assert.equal(opts.headers.Authorization,'Bearer caller-token');return new Response(null,{status:404});};assert.equal(await m.getFirestoreDocServer('orders','missing',{userIdToken:'caller-token',preferServiceAccount:false}),null);});
test('SDK adapter requires reads before changes, rejects other collections and prevents overwrites',async()=>{const m=await freshModule();const writes=[];const tx={get:async ref=>({exists:()=>ref.id==='stock',id:ref.id,data:()=>({stock:20})}),set:(ref,data)=>writes.push(['set',ref,data]),update:(ref,data)=>writes.push(['update',ref,data])};const scoped=m.createOrderWorkerTransactionAdapter(tx,(collection,id)=>({collection,id}));await assert.rejects(scoped.get('users','customer'),/denied/);assert.throws(()=>scoped.create('orders','existing',{}),/read missing/);await scoped.get('orders','test-order');scoped.create('orders','test-order',{id:'test-order',status:'new'});await scoped.get('products','stock');scoped.update('products','stock',{stock:19});assert.throws(()=>scoped.update('products','not-read',{stock:0}),/denied/);assert.throws(()=>scoped.delete('orders','test-order'),/denied/);assert.equal(writes.length,2);});
test('secret/auth errors do not leak password; denied reads are not treated as missing',async()=>{let m=await freshModule();globalThis.fetch=async()=>new Response('TEST_ONLY secret body',{status:400});await assert.rejects(m.getFirestoreDocServer('orders','test-order',ctx),e=> e.message==='Order worker authentication failed (400)');m=await freshModule();globalThis.fetch=async(url)=>url.includes('identitytoolkit')?mockSignIn():new Response(null,{status:403});await assert.rejects(m.getFirestoreDocServer('orders','test-order',ctx),/access denied/);});
after(async()=>{globalThis.fetch=realFetch; await fs.rm(dir,{recursive:true,force:true});});

const {test}=require('node:test');
const assert=require('node:assert/strict');
require('fake-indexeddb/auto');
require('../offline-draft-store.js');
const store=globalThis.PakKomDraftStore;
test('identity isolation and revision conflict',async()=>{
 const a=store.key('u1','exam','session'),b=store.key('u2','exam','session');
 assert.notEqual(a,b);
 assert.equal(await store.read(a),null);
 const saved=await store.write(a,0,{answers:{q:'A'},locked:false});
 assert.equal(saved.revision,1);
 assert.equal(await store.read(b),null);
 await assert.rejects(store.write(a,0,{answers:{q:'B'}}),/revision conflict/);
 assert.deepEqual((await store.read(a)).answers,{q:'A'});
});
test('locked snapshot cannot be changed or unlocked',async()=>{
 const a=store.key('u3','exam','session');
 await store.write(a,0,{answers:{q:'essay'},locked:true});
 await assert.rejects(store.write(a,1,{answers:{q:'changed'},locked:true}),/locked/);
 await assert.rejects(store.write(a,1,{answers:{q:'essay'},locked:false}),/locked/);
 assert.equal((await store.read(a)).revision,1);
});
test('concurrent writes with same revision cannot both commit',async()=>{
 const a=store.key('u4','exam','session');
 const results=await Promise.allSettled([store.write(a,0,{answers:{q:'A'}}),store.write(a,0,{answers:{q:'B'}})]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 assert.equal((await store.read(a)).revision,1);
});

test('locked submission ID remains immutable across retries',async()=>{
 const a=store.key('u5','exam','session');
 await store.write(a,0,{answers:{q:'A'},locked:true,submissionId:'original'});
 await assert.rejects(store.write(a,1,{answers:{q:'A'},locked:true,submissionId:'other'}),/locked/);
 await store.write(a,1,{answers:{q:'A'},locked:true,submissionId:'original',serverRevision:1});
 assert.equal((await store.read(a)).submissionId,'original');
});

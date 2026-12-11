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

test('offline session metadata survives storage round trip and remains isolated by session',async()=>{
 const id=store.key('qa-offline','exam','session-1');
 const snapshot={uid:'qa-offline',studentId:'student',examId:'exam',sessionId:'session-1',answers:{q:1},dirty:{q:1},i:0,locked:false,deadline:200000,offlineSession:{version:1,exam:{id:'exam',startAt:100000,endAt:200000,questionCount:1},questions:[{id:'q',type:'multiple_choice',question:'QA',options:['A','B']}],serverValidatedAt:100000,deviceSavedAt:100000}};
 await store.write(id,0,snapshot);
 const restored=await store.read(id);
 for(const field of Object.keys(snapshot))assert.deepEqual(restored[field],snapshot[field]);
 assert.equal(await store.read(store.key('qa-offline','exam','session-2')),null);
 assert.equal(await store.read(store.key('other-user','exam','session-1')),null);
 await store.write(id,1,{...snapshot,locked:true,submissionId:'qa-submission'});
 await assert.rejects(store.write(id,2,{...snapshot,answers:{q:0},locked:true,submissionId:'qa-submission'}),/locked/);
 assert.deepEqual((await store.read(id)).offlineSession,snapshot.offlineSession);
});

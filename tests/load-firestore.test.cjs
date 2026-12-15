const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {initializeTestEnvironment, assertFails} = require('@firebase/rules-unit-testing');
const {doc, getDocFromServer, writeBatch, runTransaction, setDoc, serverTimestamp} = require('firebase/firestore');

test('60 verified students concurrently save, submit and replay on local emulator', async t => {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  assert.match(host || '', /^127\.0\.0\.1:\d+$/);
  const env = await initializeTestEnvironment({
    projectId:'demo-pakkom-load',
    firestore:{host:'127.0.0.1',port:Number(host.split(':')[1]),
      rules:fs.readFileSync('tests/firestore.apk-integrated.rules','utf8')}
  });
  t.after(()=>env.cleanup());
  const examId = 'mock-'+Date.now();
  const users = Array.from({length:60},(_,i)=>'mock-'+i);
  await env.withSecurityRulesDisabled(async ctx=>{
    const db = ctx.firestore(), batch = writeBatch(db);
    batch.set(doc(db,'examPublic',examId),{active:true,archived:false,examType:'internal',
      allowedClasses:['mock'],startAt:new Date(Date.now()-60000),endAt:new Date(Date.now()+600000)});
    for(const uid of users){
      batch.set(doc(db,'students',uid),{active:true,approved:true,classId:'mock'});
      batch.set(doc(db,'studentIdentities',uid),{studentId:uid,active:true});
    }
    await batch.commit();
  });
  const refs = users.map(uid=>doc(env.authenticatedContext(uid,{firebase:{sign_in_provider:'password'}})
    .firestore(),'internalExamSessions',uid,'attempts',examId));
  const wave = async (name,fn)=>{
    const start = performance.now();
    const times = await Promise.all(refs.map(async(ref,i)=>{
      await fn(ref,users[i]);
      return performance.now()-start;
    }));
    times.sort((a,b)=>a-b);
    t.diagnostic(JSON.stringify({name,p95Ms:Math.round(times[56]),maxMs:Math.round(times[59])}));
  };
  await wave('start',(ref,studentId)=>setDoc(ref,{studentId,examId,status:'in_progress',
    answers:{},startedAt:serverTimestamp(),updatedAt:serverTimestamp()}));
  const answers = uid=>({q1:uid});
  for(const phase of ['save','final','replay']){
    await wave(phase,(ref,uid)=>runTransaction(ref.firestore,async tx=>{
      const old = (await tx.get(ref)).data();
      assert.equal(old.studentId,uid);
      assert.deepEqual(old.answers,phase==='save'?{}:answers(uid));
      assert.equal(old.status,phase==='replay'?'completed':'in_progress');
      if(phase==='replay') return;
      tx.update(ref,{answers:answers(uid),updatedAt:serverTimestamp(),
        ...(phase==='final'?{status:'completed',completedAt:serverTimestamp()}:{})});
    }));
  }
  await assertFails(getDocFromServer(doc(refs[0].firestore,refs[1].path)));
  await assertFails(setDoc(refs[0],{answers:{q1:'overwrite'},updatedAt:serverTimestamp()},{merge:true}));
});

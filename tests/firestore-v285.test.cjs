const {initializeTestEnvironment,assertSucceeds,assertFails}=require('@firebase/rules-unit-testing');
const {doc,setDoc,updateDoc,getDoc,serverTimestamp,Timestamp}=require('firebase/firestore');
const {test}=require('node:test');
const fs=require('node:fs');
test('candidate rules: verified session revision, ownership and final lock',async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-pakkom-v285',firestore:{rules:fs.readFileSync('firestore.v285.candidate.rules','utf8')}});
 try{
 await env.withSecurityRulesDisabled(async c=>{
 const db=c.firestore();
 for(const uid of ['a','b']){
 await setDoc(doc(db,'studentIdentities',uid),{studentId:uid,active:true});
 await setDoc(doc(db,'students',uid),{active:true,approved:true,classId:'9F'});
 }
 await setDoc(doc(db,'examPublic','e'),{examType:'internal',active:true,archived:false,allowedClasses:['9F'],startAt:Timestamp.fromMillis(Date.now()-60000),endAt:Timestamp.fromMillis(Date.now()+600000),questionCount:1});
 await setDoc(doc(db,'internalQuestionSecrets','q'),{examId:'e',answer:1});
 await setDoc(doc(db,'examAttempts','legacy'),{createdByAuthUid:'a',studentId:'a',examId:'e',status:'in_progress',violationCount:1});
 });
 const a=env.authenticatedContext('a',{firebase:{sign_in_provider:'password'}}).firestore();
 const b=env.authenticatedContext('b',{firebase:{sign_in_provider:'password'}}).firestore();
 const ref=doc(a,'internalExamSessions/a/attempts/e');
 await assertSucceeds(setDoc(ref,{studentId:'a',examId:'e',status:'in_progress',answers:{},startedAt:serverTimestamp(),updatedAt:serverTimestamp()}));
 await assertFails(getDoc(doc(b,'internalExamSessions/a/attempts/e')));
 await assertFails(updateDoc(doc(b,'students/a'),{passwordHash:'bad'}));
 await assertFails(getDoc(doc(a,'internalQuestionSecrets/q')));
 await assertFails(updateDoc(doc(b,'examAttempts/legacy'),{status:'completed',autoCompleted:true,completionReason:'left_exam_twice',violationCount:2,updatedAt:serverTimestamp()}));
 await assertSucceeds(updateDoc(ref,{answers:{q:1},revision:1,updatedAt:serverTimestamp()}));
 await assertFails(updateDoc(ref,{answers:{q:2},revision:1,updatedAt:serverTimestamp()}));
 await assertFails(updateDoc(ref,{status:'completed',revision:2,updatedAt:serverTimestamp(),completedAt:serverTimestamp()}));
 await assertSucceeds(updateDoc(ref,{status:'completed',revision:2,submissionId:'12345678-1234-4234-8234-123456789abc',updatedAt:serverTimestamp(),completedAt:serverTimestamp()}));
 await assertFails(updateDoc(ref,{answers:{q:2},revision:3,updatedAt:serverTimestamp()}));
 }finally{await env.cleanup()}
});

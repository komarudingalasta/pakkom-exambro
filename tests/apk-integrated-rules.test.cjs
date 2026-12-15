const {before,after,test}=require('node:test');
const fs=require('node:fs');
const {initializeTestEnvironment,assertSucceeds,assertFails}=require('@firebase/rules-unit-testing');
const {doc,getDoc,setDoc,getDocs,collection}=require('firebase/firestore');
let env;
const now=Date.now(), record={code:'MTK926',title:'Test',url:'https://example.com',startAt:now-3600000,endAt:now+3600000,active:true};
before(async()=>{env=await initializeTestEnvironment({projectId:'demo-pakkom-apk',firestore:{rules:fs.readFileSync('tests/firestore.apk-integrated.rules','utf8')}});await env.withSecurityRulesDisabled(async c=>{const db=c.firestore();await setDoc(doc(db,'admins','teacher'),{role:'admin',active:true});await setDoc(doc(db,'studentIdentities','student'),{studentId:'S1',active:true});await setDoc(doc(db,'apkAccessCodes','MTK926'),record);});});
after(async()=>{if(env)await env.cleanup();});
test('real identity gates code lookup',async()=>{const ref=c=>doc(c.firestore(),'apkAccessCodes','MTK926');await assertFails(getDoc(ref(env.authenticatedContext('anon',{firebase:{sign_in_provider:'anonymous'}}))));await assertFails(getDoc(ref(env.authenticatedContext('unknown',{firebase:{sign_in_provider:'password'}}))));await assertSucceeds(getDoc(ref(env.authenticatedContext('student',{firebase:{sign_in_provider:'password'}}))));const admin=env.authenticatedContext('teacher').firestore();await assertSucceeds(getDocs(collection(admin,'apkAccessCodes')));});

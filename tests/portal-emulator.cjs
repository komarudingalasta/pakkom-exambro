// From repository root with Auth and Firestore emulators. No production requests.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {initializeTestEnvironment}=require('@firebase/rules-unit-testing');
const {doc,setDoc}=require('firebase/firestore');
const {chromium}=require('playwright');
const fs=require('node:fs');
const path=require('node:path');

test('native portal validates a password account and gates the destination on Firestore',async t=>{
 const auth=process.env.FIREBASE_AUTH_EMULATOR_HOST;
 const db=process.env.FIRESTORE_EMULATOR_HOST;
 for(const host of [auth,db])assert.match(host||'',/^127\.0\.0\.1:\d+$/);
 const projectId='demo-pakkom-apk';
 const env=await initializeTestEnvironment({projectId,firestore:{
   rules:fs.readFileSync('tests/firestore.apk-integrated.rules','utf8')}});
 t.after(()=>env.cleanup());
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 t.after(()=>browser.close());
 const sdk=path.dirname(require.resolve('firebase/package.json'));
 const now=Date.now();
 for(const [i,code] of ['MTK926','OFF123','EXP123','FUT123','UNK123'].entries()){
  const nis=String(now+i),password='synthetic-only';
  const email='student-'+Buffer.from(nis).toString('hex')+'@students.pakkom.invalid';
  const res=await fetch('http://'+auth+'/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password,returnSecureToken:true})});
  assert.ok(res.ok);
  const {localId}=await res.json();
  await env.withSecurityRulesDisabled(async ctx=>{
   const firestore=ctx.firestore();
   await setDoc(doc(firestore,'studentIdentities',localId),{active:true,studentId:nis});
   if(i!==4)await setDoc(doc(firestore,'apkAccessCodes',code),{
    title:'Synthetic',code,url:'https://example.org/test',active:i!==1,
    startAt:now+(i===3?3600000:-3600000),endAt:now+(i===2?-1000:7200000)});
  });
  const page=await browser.newPage({permissions:['local-network-access']});
  await page.route('**/*',route=>{
   const u=new URL(route.request().url()),file=path.basename(u.pathname);
   if([auth,db].includes(u.host))return route.continue();
   if(u.hostname==='www.gstatic.com'&&/^firebase-(app|auth|firestore)-compat\.js$/.test(file))
     return route.fulfill({path:path.join(sdk,file)});
   if(u.host!=='localhost:3333')return route.abort();
   if(file==='config.js')return route.fulfill({contentType:'application/javascript',body:`
    window.FIREBASE_CONFIG={apiKey:"demo",projectId:"demo-pakkom-apk"};
    const init=firebase.initializeApp.bind(firebase);
    firebase.initializeApp=(...args)=>{
      const app=init(...args);
      app.auth().useEmulator("http://${auth}",{disableWarnings:true});
      app.firestore().useEmulator("127.0.0.1",${Number(db.split(':')[1])});
      return app;
    };`});
   if(['apk-entry.html','apk-access-code.js','apk-entry.js','style.css'].includes(file))
     return route.fulfill({path:path.resolve(file)});
   return route.abort();
  });
  await page.goto('http://localhost:3333/apk-entry.html?native=1#'+code);
  await page.fill('#nis',nis);
  await page.fill('#password',password);
  await page.click('#submitCode');
  await page.waitForFunction(()=>['ok','error'].includes(window.pakkomValidation?.status));
  const result=await page.evaluate(()=>window.pakkomValidation);
  assert.deepEqual(result,i===0?{version:1,status:'ok',url:'https://example.org/test'}:{version:1,status:'error'});
  await page.close();
  t.diagnostic(code+' '+result.status);
 }
});

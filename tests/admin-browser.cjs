// Run with node tests/admin-browser.cjs and Playwright + Chromium installed.
const {chromium}=require('playwright');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');

function fakeFirebase(){
 const codes=new Map();
 const auth={currentUser:{uid:'admin'},setPersistence:async()=>{},onAuthStateChanged:cb=>cb()};
 const db={
  collection(name){
   return {
    doc(id){
     return {
      id, get:async()=>name==='admins'?{exists:true,data:()=>({role:'admin',active:true})}:
        {exists:codes.has(id),data:()=>codes.get(id)}
     };
    },
    orderBy(){return this;},limit(){return this;},
    async get(){
     const docs=name==='apkAccessCodes'?Array.from(codes,([id,data])=>({id,ref:this.doc(id),data:()=>data})):[];
     return {docs,size:docs.length,forEach:cb=>docs.forEach(cb)};
    }
   };
  },
  runTransaction:fn=>fn({
   get:ref=>ref.get(),set:(ref,d)=>codes.set(ref.id,d),
   update:(ref,d)=>codes.set(ref.id,{...codes.get(ref.id),...d})
  })
 };
 window.FIREBASE_CONFIG={};
 window.firebase={apps:[{}],auth:()=>auth,firestore:()=>db};
 window.firebase.auth.Auth={Persistence:{LOCAL:'local'}};
}

test('admin opens APK menu and creates, copies, disables and enables a code using simulated Firestore',async t=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:390,height:844},permissions:['clipboard-read','clipboard-write']});
 page.setDefaultTimeout(4000);
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(fakeFirebase);
 await page.route('**/*',route=>{
  const url=new URL(route.request().url());
  const local=['/index.html','/app.js','/style.css','/apk-access-code.js','/offline-draft-store.js','/emergency-backup.js'];
  if(url.origin==='https://test.invalid' && local.includes(url.pathname))
   return route.fulfill({path:path.join(__dirname,'..',url.pathname)});
  return route.fulfill({status:200,body:''});
 });
 await page.goto('https://test.invalid/index.html');
 await page.locator('nav button').filter({hasText:'Ujian'}).click();
 await page.locator('#v21HubLinks button').filter({hasText:'Kode Akses APK'}).click();
 await page.fill('#apkTitle','Matematika');
 await page.fill('#apkUrl','https://example.org');
 await page.fill('#apkStart','2020-01-01T07:00');
 await page.fill('#apkEnd','2099-01-01T08:00');
 await page.click('#apkCreate');
 const code=(await page.locator('#apkList strong').innerText()).split(' ')[0];
 assert.match(code,/^[A-Z0-9]{6}$/);
 await page.getByText('Salin kode',{exact:true}).click();
 await page.getByText('Tersalin',{exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),code);
 await page.getByText('Nonaktifkan',{exact:true}).click();
 await page.getByText('Nonaktif (1)',{exact:true}).waitFor();
 await page.getByText('Aktifkan',{exact:true}).click();
 await page.getByText('Aktif (1)',{exact:true}).waitFor();
 assert.deepEqual(errors,[]);
});

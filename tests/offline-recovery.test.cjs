// Real Chromium IndexedDB, synthetic Firestore. No outgoing network.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const src=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
const runner=src.slice(src.indexOf('function answersMatch('),src.indexOf('\n})();',src.indexOf('async function openVerifiedInternalExam')));
test('reload after autosave ACK loss, submit during autosave, stale writer and duplicate submit',async t=>{
 const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
 t.after(()=>browser.close());
 const page=await browser.newPage();
 await page.route('**/*',route=>route.fulfill({contentType:'text/html',body:'<main id="app"></main>'}));
 async function boot(answer,expected=/^$/){
   await page.goto('https://example.test/');
   await page.addScriptTag({path:path.join(__dirname,'../offline-draft-store.js')});
   await page.addScriptTag({content:runner});
   await page.evaluate(async answer=>{
    const session={studentId:'s',examId:'e',startedAt:{toMillis:()=>100},status:'in_progress',answers:answer};
    const doc=data=>({exists:true,data:()=>data});
    const ref={get:()=>doc(session)};
    Object.assign(window,{
     session,alertText:'',writes:0,finals:0,
     auth:{currentUser:{uid:'u'}},state:{student:{id:'s'}},
     db:{
      collection:name=>({
       doc:()=>({get:()=>doc(name==='studentIdentities'?{active:true,studentId:'s'}:{examType:'internal',questionCount:1}),
        collection:()=>({doc:()=>ref})}),
       where:()=>({get:()=>({docs:[{id:'q',data:()=>({order:1})}]})})
      }),
      runTransaction:async callback=>{
       const before=window.writes;
       const result=await callback({get:ref.get,update:(_,patch)=>{
         Object.assign(session,patch);
         window.writes++;
         if(patch.status==='completed')window.finals++;
       }});
       if(before===0&&window.writes===1)await new Promise(resolve=>window.release=resolve);
       return result;
      }
     },
     firebase:{firestore:{FieldValue:{serverTimestamp:Date.now}}},
     nowMs:Date.now,toDate:x=>new Date(x),esc:x=>x,el:id=>document.getElementById(id),
     internalQuestionMarkup:(_,value)=>'<textarea>'+(value||'')+'</textarea>',
     readInternalAnswer:root=>root.querySelector('textarea').value,
     pakkomConfirm:()=>true,pakkomAlert:text=>window.alertText=text,studentDashboard:()=>{}
    });
    await openVerifiedInternalExam({id:'e',name:'dummy',endAt:Date.now()+600000});
   },answer);
   assert.match(await page.evaluate(()=>alertText),expected);
 }
 const sync=async()=>{
   await page.evaluate(()=>dispatchEvent(new Event('online')));
   await page.waitForFunction(()=>!!window.release);
 };
 await boot({});
 await page.fill('textarea','A');
 await sync();
 await page.fill('textarea','B');
 await page.waitForFunction(async()=> (await PakKomDraftStore.read(PakKomDraftStore.key('u','e','100')))?.answers.q==='B');
 const server=await page.evaluate(()=>session.answers);
 assert.deepEqual(server,{q:'A'});
 await boot({q:"conflict"},/Konflik revision/);
 await boot(server);
 assert.equal(await page.inputValue('textarea'),'B');
 await sync();
 await page.fill('textarea','C');
 await page.click('#v27Finish');
 await page.click('#v27Finish');
 await page.evaluate(()=>release());
 await page.waitForFunction(()=>alertText.includes('diterima'),null,{timeout:3000});
 assert.deepEqual(await page.evaluate(()=>[session.answers,writes,finals]),[{q:'C'},2,1]);
 const result=await page.evaluate(async()=>{
   const key=PakKomDraftStore.key('u','e','100');
   const draft=await PakKomDraftStore.read(key);
   return Promise.all([draft.revision-1,draft.revision].map(async rev=>{
    try{await PakKomDraftStore.write(key,rev,{...draft,answers:{q:'X'}});return 'accepted'}catch(e){return e.message}
   }));
 });
 assert.deepEqual(result,['Draft revision conflict','Draft locked']);
});

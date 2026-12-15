// Run with node --test tests/load-drafts.test.cjs and Playwright + Chromium.
const test = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const path = require('node:path');

test('60 synthetic students retain separate locked answers after page closure', async t => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH || undefined});
  t.after(() => browser.close());
  const context = await browser.newContext({offline:true});
  await context.route('**/*', route => route.request().url() === 'https://draft.invalid/'
    ? route.fulfill({contentType:'text/html',body:'<!doctype html><title>Offline</title>'})
    : route.abort());
  const open = async () => {
    const page = await context.newPage();
    await page.goto('https://draft.invalid/');
    await page.addScriptTag({path:path.join(__dirname,'../offline-draft-store.js')});
    return page;
  };
  const count = 60;
  const page = await open();
  const metrics = await page.evaluate(async count => {
    const {key,write} = PakKomDraftStore;
    const samples = [];
    const start = performance.now();
    await Promise.all(Array.from({length:count},async (_,i) => {
      const uid = 'student-'+i;
      const id = key(uid,'exam','1');
      const snapshot = {uid,studentId:uid,examId:'exam',sessionId:'1',answers:{},locked:false};
      for(let j=0;j<40;j++){
        snapshot.answers[j] = uid+'-'+j;
        const before = performance.now();
        await write(id,j,snapshot);
        samples.push(performance.now()-before);
      }
      const final = {...snapshot,locked:true,submissionId:'submit-'+i};
      const attempts = await Promise.allSettled([write(id,40,final),write(id,40,final)]);
      if(attempts.filter(a=>a.status==='fulfilled').length!==1 ||
         !attempts.some(a=>/revision conflict/i.test(a.reason?.message))) throw Error('Concurrent final conflict missing');
      for(const patch of [{locked:false},{answers:{}},{submissionId:'replacement'}]){
        await write(id,41,{...final,...patch}).then(()=>{throw Error('Lock bypass')},error=>{
          if(!/locked/i.test(error.message)) throw error;
        });
      }
    }));
    samples.sort((a,b)=>a-b);
    return {writes:samples.length,p95Ms:samples[Math.ceil(samples.length*.95)-1],
      elapsedMs:performance.now()-start,heapBytes:performance.memory?.usedJSHeapSize};
  },count);
  t.diagnostic(JSON.stringify(metrics));
  await page.close();
  const reopened = await open();
  const receipts = await reopened.evaluate(count=>Promise.all(Array.from({length:count},(_,i)=>
    PakKomDraftStore.read(PakKomDraftStore.key('student-'+i,'exam','1')))),count);
  receipts.forEach((r,i)=>{
    assert.equal(r.revision,41);
    assert.equal(r.locked,true);
    assert.equal(r.submissionId,'submit-'+i);
    assert.deepEqual(r.answers,Object.fromEntries(Array.from({length:40},(_,j)=>[j,'student-'+i+'-'+j])));
  });
});

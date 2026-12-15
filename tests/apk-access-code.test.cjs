const {test}=require('node:test');
const assert=require('node:assert/strict');
globalThis.crypto ||= require('node:crypto').webcrypto;
require('../apk-access-code.js');
const api=globalThis.PakKomApkAccess;
test('code format and normalization',()=>{assert.equal(api.normalize(' mtk926 '),'MTK926');for(const x of ['MTK926','123456','ABCDEF'])assert.equal(api.validCode(x),true);for(const x of ['ABC','ABCDEFG','AB-123','<html>',''])assert.equal(api.validCode(x),false);});
test('generator produces valid codes',()=>{const codes=new Set();for(let i=0;i<1000;i++){const c=api.generateCode();assert.match(c,/^[A-Z0-9]{6}$/);codes.add(c);}assert.ok(codes.size>990);});
test('HTTPS only',()=>{assert.equal(api.validateUrl('https://example.com/exam'),'https://example.com/exam');for(const x of ['http://example.com','javascript:alert(1)','https://user:pass@example.com','file:///tmp/x',''])assert.equal(api.validateUrl(x),null);});
test('draft rejects invalid schedule and fields',()=>{const d={code:'MTK926',title:'Math',url:'https://example.com',startAt:1000,endAt:2000,active:true};assert.equal(api.validateDraft(d).code,'MTK926');for(const p of [{endAt:1000},{startAt:NaN},{code:'bad'},{title:''},{url:'http://example.com'}])assert.throws(()=>api.validateDraft({...d,...p}));});

test('schedule groups use half-open intervals',()=>{
 const d={startAt:100,endAt:200,active:true};
 assert.deepEqual([99,100,199,200].map(t=>api.statusAt(d,t)),['Terjadwal','Aktif','Aktif','Kedaluwarsa']);
 assert.equal(api.statusAt({...d,active:false},150),'Nonaktif');
});
test('reserve retries collisions without replacing an existing code',async()=>{
 const records=new Map([['ABCDEF','existing']]);
 const db={collection:()=>({doc:id=>id}),runTransaction:fn=>fn({
  get:id=>({exists:records.has(id)}),set:(id,data)=>records.set(id,data)
 })};
 const codes=['ABCDEF','NEW123'];
 const d={title:'Math',url:'https://example.org',startAt:1,endAt:2,active:true};
 const result=await api.reserve(db,d,()=>codes.shift());
 assert.equal(result.code,'NEW123');
 assert.equal(records.get('ABCDEF'),'existing');
 await assert.rejects(api.reserve(db,d,()=>'ABCDEF'),/unik/);
});
test('reject ambiguous HTTPS targets',()=>{
 for(const x of ['https:example.org','https:///example.org','https://a\nb.org','https://a.org/'+'x'.repeat(2048)])assert.equal(api.validateUrl(x),null);
});

test('portal v1 authenticates, writes attempt and uses server-only get before navigation',async()=>{
 const script=require('node:fs').readFileSync(require.resolve('../apk-entry.js'),'utf8');
 for(const scenario of ['native','browser','denied','inactive','offline','badurl']){
  const fields={nis:{value:'123'},password:{value:'dummy'},login:{hidden:true},status:{},retry:{}};
  const calls=[],window={};
  const auth={setPersistence:async mode=>calls.push(mode),signInWithEmailAndPassword:async email=>{
    calls.push(email);return {user:{uid:'student'}};
  },signOut:async()=>{}};
  const db={collection:name=>({doc:id=>({
   set:async data=>calls.push([name,id,data.code,data.at]),
   get:async opts=>{
    calls.push([name,id,opts.source]);
    if(scenario==='denied')throw Error();
    return {exists:true,data:()=>({code:'ABC123',url:scenario==='badurl'?'http://example.org':'https://example.org',title:'Math',startAt:1,endAt:2,active:scenario!=='inactive'})};
   }
  })})};
  const firebase={initializeApp:()=>({auth:()=>auth,firestore:()=>db}),auth:{Auth:{Persistence:{NONE:'memory'}}},firestore:{FieldValue:{serverTimestamp:()=>42}}};
  let redirect;
  const location={hash:'#ABC123',search:scenario==='browser'?'':'?native=1',replace:url=>{redirect=url;}};
  require('node:vm').runInNewContext(script,{window,location,document:{getElementById:id=>fields[id]},firebase,TextEncoder,navigator:{onLine:scenario!=='offline'},PakKomApkAccess:api,setTimeout,clearTimeout});
  await fields.login.onsubmit({preventDefault(){}});
  assert.equal(redirect,scenario==='browser'?'https://example.org/':undefined);
  if(scenario==='browser')continue;
  assert.equal(window.pakkomValidation.status,scenario==='native'?'ok':'error');
  assert.equal(window.pakkomValidation.url,scenario==='native'?'https://example.org/':undefined);
  assert.deepEqual(calls,scenario==='offline'?[]:['memory','student-313233@students.pakkom.invalid',['apkCodeAttempts','student','ABC123',42],['apkAccessCodes','ABC123','server']]);
 }
});

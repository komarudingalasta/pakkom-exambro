const {test}=require('node:test');
const assert=require('node:assert/strict');
globalThis.crypto ||= require('node:crypto').webcrypto;
require('../apk-access-code.js');
const api=globalThis.PakKomApkAccess;
test('code format and normalization',()=>{assert.equal(api.normalize(' mtk926 '),'MTK926');for(const x of ['MTK926','123456','ABCDEF'])assert.equal(api.validCode(x),true);for(const x of ['ABC','ABCDEFG','AB-123','<html>',''])assert.equal(api.validCode(x),false);});
test('generator produces valid codes',()=>{const codes=new Set();for(let i=0;i<1000;i++){const c=api.generateCode();assert.match(c,/^[A-Z0-9]{6}$/);codes.add(c);}assert.ok(codes.size>990);});
test('HTTPS only',()=>{assert.equal(api.validateUrl('https://example.com/exam'),'https://example.com/exam');for(const x of ['http://example.com','javascript:alert(1)','https://user:pass@example.com','file:///tmp/x',''])assert.equal(api.validateUrl(x),null);});
test('draft rejects invalid schedule and fields',()=>{const d={code:'MTK926',title:'Math',url:'https://example.com',startAt:1000,endAt:2000,active:true};assert.equal(api.validateDraft(d).code,'MTK926');for(const p of [{endAt:1000},{startAt:NaN},{code:'bad'},{title:''},{url:'http://example.com'}])assert.throws(()=>api.validateDraft({...d,...p}));});

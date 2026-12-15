const {test}=require('node:test');
const assert=require('node:assert/strict');
const {generateKeyPairSync,sign}=require('node:crypto');
require('../emergency-backup.js');
const {send}=global.PakKomEmergencyBackup;
const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const endpoint='https://rfqnbeavnxfmmwuclcqn.supabase.co/functions/v1/exambro-emergency';
const row={submission_id:'0ba33653-3bb6-4731-9264-9300586b6581',firebase_uid:'u',student_id:'s',exam_id:'e',session_id:'100',server_revision:0,answers:{q:'A'}};
const user={uid:'u',isAnonymous:false,getIdToken:async()=>'synthetic'};
const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
function grant(extra={}){
 const now=Math.floor(Date.now()/1000);
 const data=encode({alg:'RS256'})+'.'+encode({iss:'pakkom-session-v1',aud:endpoint,sub:'u',student_id:'s',exam_id:'e',session_id:'100',nbf:now-60,exp:now+60,...extra});
 return data+'.'+sign('sha256',Buffer.from(data),privateKey).toString('base64url');
}
const config={enabled:true,publicKey:publicKey.export({format:'jwk'}),getGrant:grant.bind(null,{})};
test('default off and refusal before network',async t=>{
 const mock=t.mock.method(global,'fetch',()=>{throw Error('Unexpected request')});
 assert.equal(await send(undefined,user,row,'unavailable'),false);
 for(const code of ['unauthenticated','permission-denied','deadline-exceeded',undefined])assert.equal(await send(config,user,row,code),false);
 assert.equal(await send(config,{...user,isAnonymous:true},row,'unavailable'),false);
 assert.equal(await send(config,user,{...row,answers:{q:'a'.repeat(262144)}},'unavailable'),false);
 for(const bad of [{exp:1},{nbf:9999999999},{exam_id:'other'},{session_id:'other'},{sub:'other'},{student_id:'other'},{aud:'other'}]){
   await assert.rejects(send({...config,getGrant:()=>grant(bad)},user,row,'unavailable'),/Grant denied/);
 }
 await assert.rejects(send({...config,getGrant:()=>grant()+'AAAA'},user,row,'unavailable'),/signature/);
 assert.equal(mock.mock.callCount(),0);
});
test('only pending receipts with matching submission ID accepted',async t=>{
 let id=row.submission_id;
 t.mock.method(global,'fetch',async(url,opts)=>{
   assert.equal(url,endpoint);
   assert.equal(opts.redirect,'error');
   assert.equal(opts.headers.Authorization,'Bearer synthetic');
   assert.deepEqual(JSON.parse(opts.body).submission,row);
   return {ok:true,json:async()=>({submission_id:id,status:'pending'})};
 });
 for(const code of ['unavailable','resource-exhausted'])assert.equal(await send(config,user,row,code),true);
 id='other';
 assert.equal(await send(config,user,row,'unavailable'),false);
});

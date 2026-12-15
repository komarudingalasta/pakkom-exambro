/* Optional emergency transport. No client database credentials or direct table access. */
(function(root){
'use strict';
const endpoint='https://rfqnbeavnxfmmwuclcqn.supabase.co/functions/v1/exambro-emergency';
const encoder=new TextEncoder();
function decode(s){
 if(!/^[A-Za-z0-9_-]+$/.test(s))throw Error('Invalid grant encoding');
 return Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),v=>v.charCodeAt(0));
}
const parse=s=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(decode(s)));

async function verify(grant,publicKey,row){
 if(typeof grant!=='string'||grant.length>8192)throw Error('Missing grant');
 const parts=grant.split('.');
 if(parts.length!==3||parse(parts[0]).alg!=='RS256')throw Error('Invalid grant');
 const key=await crypto.subtle.importKey('jwk',publicKey,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
 if(key.algorithm.modulusLength<2048||!await crypto.subtle.verify(key.algorithm,key,decode(parts[2]),encoder.encode(parts[0]+'.'+parts[1])))throw Error('Invalid signature');
 const claims=parse(parts[1]),now=Date.now()/1000;
 if(claims.iss!=='pakkom-session-v1'||claims.aud!==endpoint||claims.sub!==row.firebase_uid||
   claims.student_id!==row.student_id||claims.exam_id!==row.exam_id||claims.session_id!==row.session_id||
   !Number.isSafeInteger(claims.nbf)||!Number.isSafeInteger(claims.exp)||now<claims.nbf||now>=claims.exp)throw Error('Grant denied');
}

async function send(config,user,row,reason){
 if(config?.enabled!==true||!['resource-exhausted','unavailable'].includes(reason))return false;
 if(!user||user.isAnonymous||user.uid!==row.firebase_uid||!row.submission_id||
   !row.answers||typeof row.answers!=='object'||Array.isArray(row.answers))return false;
 // PostgreSQL jsonb::text inserts extra whitespace. Use a conservative upper bound.
 const json=JSON.stringify(row.answers);
 if(encoder.encode(json).length+(json.match(/[,:]/g)||[]).length>262144)return false;
 const body=JSON.stringify({version:1,reason,submission:row});
 const grant=await config.getGrant(row.firebase_uid,row.exam_id,row.session_id);
 await verify(grant,config.publicKey,row);
 const token=await user.getIdToken();
 if(!token)return false;
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),10000);
 try{
   const response=await fetch(endpoint,{method:'POST',redirect:'error',credentials:'omit',cache:'no-store',
    referrerPolicy:'no-referrer',signal:controller.signal,
    headers:{'Content-Type':'application/json','Authorization':'Bearer '+token,'X-Session-Grant':grant},body});
   if(!response.ok)return false;
   const receipt=await response.json();
   return receipt.submission_id===row.submission_id&&receipt.status==='pending';
 }finally{clearTimeout(timer)}
}
root.PakKomEmergencyBackup=Object.freeze({send});
})(globalThis);

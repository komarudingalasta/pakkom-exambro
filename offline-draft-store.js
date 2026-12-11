/* PakKom V28.5 local draft store. No network access. */
(function(root){
'use strict';
let opening;
function open(){
 if(!opening) opening=new Promise((resolve,reject)=>{
  const req=indexedDB.open('pakkom-exambro-drafts',1);
  req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains('drafts'))req.result.createObjectStore('drafts');};
  req.onsuccess=()=>{const db=req.result;db.onversionchange=()=>{db.close();opening=null;};resolve(db);};
  req.onerror=()=>reject(req.error);
  req.onblocked=()=>reject(new Error('IndexedDB upgrade blocked'));
 }).catch(e=>{opening=null;throw e;});
 return opening;
}
function key(uid,examId,sessionId){
 if([uid,examId,sessionId].some(v=>typeof v!=='string'||!v))throw new Error('Invalid draft identity');
 return JSON.stringify([uid,examId,sessionId]);
}
async function read(id){
 const db=await open();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('drafts','readonly'),req=tx.objectStore('drafts').get(id);
  tx.oncomplete=()=>resolve(req.result||null);
  tx.onabort=()=>reject(tx.error||new Error('Draft read aborted'));
 });
}
async function write(id,expectedRevision,snapshot){
 const db=await open();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('drafts','readwrite'),store=tx.objectStore('drafts'),req=store.get(id);
  let saved, failure;
  req.onsuccess=()=>{
   const old=req.result,revision=old?old.revision:0;
   if(revision!==expectedRevision){failure=new Error('Draft revision conflict');tx.abort();return;}
   if(old&&old.locked&&(!snapshot.locked||JSON.stringify(old.answers)!==JSON.stringify(snapshot.answers)||(old.submissionId&&old.submissionId!==snapshot.submissionId))){failure=new Error('Draft locked');tx.abort();return;}
   try{saved={...snapshot,revision:revision+1,updatedAt:Date.now()};store.put(saved,id);}
   catch(e){failure=e;tx.abort();}
  };
  tx.oncomplete=()=>resolve(saved);
  tx.onabort=()=>reject(failure||tx.error||new Error('Draft write aborted'));
 });
}
root.PakKomDraftStore=Object.freeze({key,read,write});
})(globalThis);

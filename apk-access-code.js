/* Shared APK access-code contract. No Firebase writes or public URL exposure. */
(function(root){
  "use strict";
  const alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  function normalize(value){return String(value??"").trim().toUpperCase();}
  function validCode(value){return /^[A-Z0-9]{6}$/.test(normalize(value));}
  function generateCode(){
    let result="";
    while(result.length<6){
      const bytes=new Uint8Array(16);
      root.crypto.getRandomValues(bytes);
      for(const byte of bytes){
        if(byte<252 && result.length<6) result+=alphabet[byte%36];
      }
    }
    return result;
  }
  function validateUrl(value){
    try{
      if(typeof value!=="string" || !/^https:\/\/[^/\\?#]/i.test(value.trim()) || /[\\\x00-\x1f\x7f]/.test(value)) return null;
      const u=new URL(value.trim());
      if(u.href.length>2048) return null;
      if(u.protocol!=="https:" || !u.hostname || u.username || u.password) return null;
      return u.href;
    }catch{return null;}
  }
  function validateDraft(draft){
    const code=normalize(draft.code);
    const url=validateUrl(draft.url);
    const start=Number(draft.startAt), end=Number(draft.endAt);
    if(!validCode(code)) throw new Error("Kode harus enam karakter A-Z atau 0-9.");
    if(!url) throw new Error("Link HTTPS tidak valid.");
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>=end) throw new Error("Jadwal tidak valid.");
    const title=String(draft.title??"").trim();
    if(!title || title.length>120) throw new Error("Nama ujian tidak valid.");
    return {code,url,title,startAt:start,endAt:end,active:draft.active===true};
  }
  function statusAt(record, now){
    if(record.active!==true) return "Nonaktif";
    if(now>=record.endAt) return "Kedaluwarsa";
    return now<record.startAt ? "Terjadwal" : "Aktif";
  }
  async function reserve(db, fields, generate=generateCode){
    for(let i=0;i<5;i++){
      const draft=validateDraft({...fields,code:generate()});
      const ref=db.collection("apkAccessCodes").doc(draft.code);
      const created=await db.runTransaction(async tx=>{
        if((await tx.get(ref)).exists) return false;
        tx.set(ref,draft);
        return true;
      });
      if(created) return draft;
    }
    throw Error("Belum mendapat kode unik. Coba lagi.");
  }
  root.PakKomApkAccess=Object.freeze({reserve,statusAt,normalize,validCode,generateCode,validateUrl,validateDraft});
})(globalThis);

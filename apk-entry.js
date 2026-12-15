(function(){
 "use strict";
 const el=id=>document.getElementById(id);
 const status=el("status"), retry=el("retry"), form=el("login");
 const native=location.search==="?native=1";
 const report=(state,extra={})=>{
  if(native)window.pakkomValidation={version:1,status:state,...extra};
 };
 function fail(message){
  report("error");
  form.hidden=true;
  status.textContent=message;
  retry.hidden=false;
 }
 retry.onclick=()=>location.reload();
 try{
  const api=PakKomApkAccess, code=api.normalize(location.hash.slice(1));
  if(!api.validCode(code))return fail("Format kode tidak valid.");
  // Separate, memory-only session. Never replace a Web admin/student session.
  const portal=firebase.initializeApp(window.FIREBASE_CONFIG,"apk-portal");
  const auth=portal.auth(), db=portal.firestore();
  async function validate(nis,password){
   const hex=Array.from(new TextEncoder().encode(nis),b=>b.toString(16).padStart(2,"0")).join("");
   await auth.setPersistence(firebase.auth.Auth.Persistence.NONE);
   const credential=await auth.signInWithEmailAndPassword("student-"+hex+"@students.pakkom.invalid",password);
   await db.collection("apkCodeAttempts").doc(credential.user.uid).set({
    code,at:firebase.firestore.FieldValue.serverTimestamp()
   });
   const snap=await db.collection("apkAccessCodes").doc(code).get({source:"server"});
   if(!snap.exists)throw Error();
   const data=api.validateDraft(snap.data());
   if(data.active!==true || data.code!==code)throw Error();
   return data.url;
  }
  form.onsubmit=async event=>{
   event.preventDefault();
   if(form.hidden)return;
   if(!navigator.onLine)return fail("Internet diperlukan untuk memvalidasi kode.");
   form.hidden=true;
   report("pending");
   status.textContent="Memvalidasi akun dan kode…";
   let timer;
   try{
    const attempt=validate(el("nis").value.trim(),el("password").value);
    el("password").value="";
    const url=await Promise.race([attempt,new Promise((_,reject)=>{timer=setTimeout(reject,25000);})]);
    status.textContent="Kode diterima. Membuka ujian…";
    if(native)report("ok",{url});
    else location.replace(url);
   }catch(e){
    if(["auth/invalid-credential","auth/invalid-login-credentials","auth/wrong-password","auth/user-not-found"].includes(e?.code)){
     status.textContent="Periksa NIS dan kata sandi akun ujian.";
     form.hidden=false;
     report("login");
    }else fail("Ujian belum dibuka. Periksa akun, kode, jadwal dan koneksi. Tunggu 5 detik sebelum mencoba lagi.");
   }finally{
    clearTimeout(timer);
    auth.signOut().catch(()=>{});
   }
  };
  form.hidden=false;
  status.textContent="Masuk untuk memeriksa akses ujian.";
  report("login");
 }catch(e){fail("Portal gagal dimuat. Periksa koneksi.");}
})();

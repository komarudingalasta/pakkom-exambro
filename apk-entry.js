(async function(){
"use strict";
const status=document.getElementById("status"), retry=document.getElementById("retry");
retry.onclick=()=>location.reload();
try{
 const code=PakKomApkAccess.normalize(location.hash.slice(1));
 if(!PakKomApkAccess.validCode(code)) throw Error("Format kode tidak valid.");
 if(!navigator.onLine) throw Error("Internet diperlukan untuk memvalidasi kode.");
 firebase.initializeApp(window.FIREBASE_CONFIG);
 const auth=firebase.auth();
 await auth.setPersistence(firebase.auth.Auth.Persistence.NONE);
 await auth.signInAnonymously();
 const snap=await firebase.firestore().collection("apkAccessCodes").doc(code).get({source:"server"});
 if(!snap.exists) throw Error("Kode tidak tersedia.");
 const data=snap.data(), url=PakKomApkAccess.validateUrl(data.url);
 if(data.active!==true || !url || !Number.isFinite(data.startAt)||!Number.isFinite(data.endAt)||Date.now()<data.startAt||Date.now()>=data.endAt) throw Error("Kode tidak aktif atau di luar jadwal.");
 status.textContent="Kode diterima. Membuka ujian…";
 location.replace(url);
}catch(e){status.textContent="Ujian belum dibuka. Periksa kode, jadwal, dan koneksi atau hubungi guru.";retry.hidden=false;}
})();
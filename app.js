(function(){
'use strict';
var app=document.getElementById('app'),boot=document.getElementById('boot');
var db,auth;
var SESSION_KEY='pakkom_v12_lite_student';
var ACTIVE_EXAM_KEY='pakkom_v12_lite_active_exam';
var EXAM_WARN_KEY='pakkom_v16_exam_warnings';
var SERVER_OFFSET_MS=0,SERVER_TIME_SYNCED=false,monitorUnsubs=[];
var INACTIVITY_LIMIT=12*60*60*1000, ACTIVITY_WRITE_GAP=15000,EXAM_SESSION_HEARTBEAT=60000,lastWrite=0,examSessionHeartbeatHandle=null;
var state={classId:'',student:null,exams:[],currentExam:null};
var classList=[],adminStudents=[],examTimerHandle=null,examGuardActive=false,lastExamViolationAt=0,networkWasOffline=false;
var branding={appName:'PakKom Exambro',schoolName:'',logoDataUrl:''};

function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function el(id){return document.getElementById(id);}
function msg(id,text,type){var n=el(id);if(n)n.innerHTML='<div class="'+(type||'error')+'">'+esc(text)+'</div>';}
function hideBoot(){if(boot)boot.classList.add('hide');}
function fatal(s){if(window.PAKKOM_BOOT_ERROR)window.PAKKOM_BOOT_ERROR(s);}
function https(u){return /^https:\/\//i.test(String(u||''));}
function fmt(ts){try{var d=ts&&ts.toDate?ts.toDate():(ts instanceof Date?ts:null);return d?d.toLocaleString('id-ID'):'-';}catch(e){return '-';}}
function toDate(ts){try{return ts&&ts.toDate?ts.toDate():(ts instanceof Date?ts:null);}catch(e){return null;}}
function dateKey(ts){var d=toDate(ts);if(!d)return '9999-99-99';return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
function dateInfo(ts){var d=toDate(ts);if(!d)return {key:'9999-99-99',day:'Tanpa jadwal',date:'-',month:'',full:'Jadwal belum ditentukan',short:'Tanpa jadwal'};return {key:dateKey(ts),day:d.toLocaleDateString('id-ID',{weekday:'long'}),date:String(d.getDate()),month:d.toLocaleDateString('id-ID',{month:'short'}),full:d.toLocaleDateString('id-ID',{weekday:'long',day:'numeric',month:'long',year:'numeric'}),short:d.toLocaleDateString('id-ID',{day:'numeric',month:'short',year:'numeric'})};}
function timeOnly(ts){var d=toDate(ts);return d?d.toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit'}).replace('.',':'):'--:--';}
function nowMs(){return Date.now()+SERVER_OFFSET_MS;}
function nowDate(){return new Date(nowMs());}
var clockSyncAt=0,clockSyncUid='',clockSyncPending=null;
async function syncServerClock(){var uid=auth.currentUser&&auth.currentUser.uid;if(!uid)return;if(clockSyncPending&&clockSyncUid===uid)return clockSyncPending;if(clockSyncUid===uid&&Date.now()-clockSyncAt<300000&&Date.now()>=clockSyncAt)return;clockSyncUid=uid;clockSyncPending=performClockSync(uid);try{await clockSyncPending;}finally{if(clockSyncUid===uid)clockSyncPending=null;}}
async function performClockSync(uid){try{if(!auth.currentUser||auth.currentUser.uid!==uid)return;var ref=db.collection('timeSync').doc(auth.currentUser.uid);await ref.set({serverAt:firebase.firestore.FieldValue.serverTimestamp()});var d=await ref.get({source:'server'});var st=d.exists&&d.data().serverAt&&d.data().serverAt.toDate?d.data().serverAt.toDate():null;if(st){if(auth.currentUser&&auth.currentUser.uid===uid){SERVER_OFFSET_MS=st.getTime()-Date.now();SERVER_TIME_SYNCED=true;clockSyncAt=Date.now();}}}catch(e){console.warn('server clock',e);} }
function serverClockLabel(){return SERVER_TIME_SYNCED?'Waktu server':'Waktu perangkat';}
function stopRealtimeMonitor(){monitorUnsubs.forEach(function(u){try{u();}catch(e){}});monitorUnsubs=[];}
function formatClock(ts){var d=toDate(ts);return d?d.toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit',second:'2-digit'}).replace(/\./g,':'):'-';}
function sortExamsBySchedule(list){return list.slice().sort(function(a,b){var ad=toDate(a.startAt),bd=toDate(b.startAt),av=ad?ad.getTime():8640000000000000,bv=bd?bd.getTime():8640000000000000;return av-bv||String(a.name||'').localeCompare(String(b.name||''));});}
function groupByExamDate(list){var groups={},order=[];sortExamsBySchedule(list).forEach(function(x){var k=dateKey(x.startAt);if(!groups[k]){groups[k]=[];order.push(k);}groups[k].push(x);});return order.map(function(k){return {key:k,info:dateInfo(groups[k][0].startAt),items:groups[k]};});}
function sameDay(a,b){return a&&b&&a.getFullYear()===b.getFullYear()&&a.getMonth()===b.getMonth()&&a.getDate()===b.getDate();}
function formatDuration(ms){if(ms<=0)return '00:00:00';var total=Math.floor(ms/1000),h=Math.floor(total/3600),m=Math.floor((total%3600)/60),sec=total%60;return String(h).padStart(2,'0')+':'+String(m).padStart(2,'0')+':'+String(sec).padStart(2,'0');}
function examDurationText(x){var st=toDate(x.startAt),en=toDate(x.endAt);if(!st||!en)return 'Durasi mengikuti penyelenggara';var mins=Math.max(0,Math.round((en-st)/60000));return mins+' menit';}
function stopExamTimer(){if(examTimerHandle){clearInterval(examTimerHandle);examTimerHandle=null;}}
function startExamTimer(x){stopExamTimer();var node=el('examCountdown');function tick(){if(!node)return stopExamTimer();var en=toDate(x.endAt);if(!en){node.textContent='Tanpa batas waktu';return;}var left=en.getTime()-nowMs();node.textContent=left>0?formatDuration(left):'00:00:00';node.classList.toggle('danger-time',left<=10*60*1000);if(left<=0){stopExamTimer();closeExpiredExam(x);}}examTimerHandle=setInterval(tick,1000);tick();}

async function sha256(s){var data=new TextEncoder().encode(String(s));var h=await crypto.subtle.digest('SHA-256',data);return Array.from(new Uint8Array(h)).map(function(b){return b.toString(16).padStart(2,'0');}).join('');}
function brandName(){return branding.appName||'PakKom Exambro';}
function brandLogo(cls){var c=cls||'logo';return branding.logoDataUrl?'<span class="'+c+' brand-logo-img"><img src="'+esc(branding.logoDataUrl)+'" alt="Logo"></span>':'<span class="'+c+'">P</span>'; }
async function loadBranding(){try{var d=await db.collection('settings').doc('branding').get();if(d.exists){var x=d.data()||{};branding={appName:String(x.appName||'PakKom Exambro').trim()||'PakKom Exambro',schoolName:String(x.schoolName||'').trim(),logoDataUrl:String(x.logoDataUrl||'')};}}catch(e){console.warn('branding',e);}return branding;}
function examWarnMap(){try{return JSON.parse(localStorage.getItem(EXAM_WARN_KEY)||'{}')||{};}catch(e){return {};}}
function getExamWarningCount(examId){var m=examWarnMap();return Number(m[attemptId(examId)]||0);}
function setExamWarningCount(examId,n){var m=examWarnMap();m[attemptId(examId)]=Number(n)||0;localStorage.setItem(EXAM_WARN_KEY,JSON.stringify(m));}
function clearExamWarningCount(examId){var m=examWarnMap();delete m[attemptId(examId)];localStorage.setItem(EXAM_WARN_KEY,JSON.stringify(m));}
function beepWarning(){try{var C=window.AudioContext||window.webkitAudioContext;if(!C)return;var c=new C(),master=c.createGain();master.gain.setValueAtTime(.22,c.currentTime);master.connect(c.destination);[[0,1080],[.18,760],[.36,1080]].forEach(function(p){var o=c.createOscillator(),g=c.createGain(),t=c.currentTime+p[0];o.type='square';o.frequency.setValueAtTime(p[1],t);g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(.55,t+.015);g.gain.exponentialRampToValueAtTime(.0001,t+.13);o.connect(g);g.connect(master);o.start(t);o.stop(t+.14);});setTimeout(function(){c.close().catch(function(){});},750);}catch(e){}}
function enableExamGuard(){examGuardActive=true;lastExamViolationAt=0;}
function disableExamGuard(){examGuardActive=false;}
async function appendViolationLog(x,count,type){
 try{
  var ref=db.collection('examAttempts').doc(attemptId(x.id));
  var item={type:type||'visibility_hidden',count:Number(count)||1,at:new Date(nowMs()).toISOString(),label:'Keluar/pindah tab'};
  await db.runTransaction(async tx=>{var at=await tx.get(ref);if(!at.exists||at.data().status!=='in_progress')return;var old=Number(at.data().violationCount)||0;if(old>=count)return;tx.update(ref,{violationCount:Math.max(old,Number(count)||1),violationLog:firebase.firestore.FieldValue.arrayUnion(item),updatedAt:firebase.firestore.FieldValue.serverTimestamp()})});
 }catch(e){console.warn('violation log',e);}
}
function examSecurity(x){var q=(x&&x.security)||{};return {exitPolicy:q.exitPolicy||'limited',maxExitCount:Math.max(1,Number(q.maxExitCount||2)),logExitActivity:q.logExitActivity!==false};}
async function registerExamViolation(){
 if(!examGuardActive||!state.currentExam||!state.student)return;var now=nowMs();if(now-lastExamViolationAt<1400)return;lastExamViolationAt=now;var x=state.currentExam,sec=examSecurity(x);if(sec.exitPolicy==='allowed'&&!sec.logExitActivity)return;var count=getExamWarningCount(x.id)+1;setExamWarningCount(x.id,count);if(sec.exitPolicy!=='allowed')beepWarning();if(sec.logExitActivity&&navigator.onLine)void appendViolationLog(x,count,'visibility_hidden');if(sec.exitPolicy==='allowed')return;var limit=sec.exitPolicy==='blocked'?1:sec.maxExitCount;if(count>=limit){disableExamGuard();await forceCompleteForViolation(x,count,limit);return;}await pakkomAlert('Peringatan '+count+' dari '+limit+'. Anda terdeteksi keluar dari halaman ujian atau membuka tab/aplikasi lain. Jika mencapai batas '+limit+' kali, ujian otomatis selesai dan dikunci.','Peringatan Ujian');
}
var examLockBusy=false;
async function forceCompleteForViolation(x,count,limit){if(examLockBusy||!state.student||!state.currentExam||state.currentExam.id!==x.id)return;disableExamGuard();stopExamTimer();app.innerHTML='<div class="login card"><h2>Ujian dikunci</h2><p id="lockStatus">Menunggu sinkronisasi. Jangan tutup halaman.</p><button class="btn block" id="retryLock">Coba sinkronisasi</button></div>';el('retryLock').onclick=function(){forceCompleteForViolation(x,count,limit);};if(!navigator.onLine)return;examLockBusy=true;try{count=Math.max(1,Number(count||getExamWarningCount(x.id)||1));var ref=db.collection('examAttempts').doc(attemptId(x.id));await db.runTransaction(async tx=>{var at=await tx.get(ref);if(!at.exists)throw Error('Attempt tidak ditemukan');if(at.data().status==='completed')return;tx.update(ref,Object.assign({status:'completed',completedAt:firebase.firestore.FieldValue.serverTimestamp(),updatedAt:firebase.firestore.FieldValue.serverTimestamp(),autoCompleted:true,completionReason:'left_exam_twice',violationCount:Math.max(count,Number(at.data().violationCount)||0)},internalSubmission(x)))});stopExamTimer();stopExamSessionHeartbeat();saveActiveExam('');clearExamWarningCount(x.id);state.currentExam=null;await pakkomAlert('Batas keluar tab/aplikasi telah tercapai ('+count+' kali). Ujian otomatis selesai dan dikunci.','Ujian Dikunci');studentDashboard();}catch(e){if(el('lockStatus'))el('lockStatus').textContent='Sinkronisasi gagal: '+(e.code||e.message)+'. Coba lagi atau hubungi guru.';}finally{examLockBusy=false;}}

function uiIcon(name){
 var p={
  classes:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
  students:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
  exam:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>',
  monitor:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3v18h18M7 16l4-5 4 3 5-8"/></svg>',
  result:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20M4 4.5A2.5 2.5 0 0 1 6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5z"/></svg>',
  settings:'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-2.83 2.83-.06-.06A1.7 1.7 0 0 0 15 19.4a1.7 1.7 0 0 0-1 .6 1.7 1.7 0 0 0-.4 1.1V21h-4v-.1A1.7 1.7 0 0 0 8.6 19.4a1.7 1.7 0 0 0-1.88.34l-.06.06-2.83-2.83.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-.6-1 1.7 1.7 0 0 0-1.1-.4H3v-4h.1A1.7 1.7 0 0 0 4.6 8.6a1.7 1.7 0 0 0-.34-1.88l-.06-.06 2.83-2.83.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-.6 1.7 1.7 0 0 0 .4-1.1V3h4v.1A1.7 1.7 0 0 0 15.4 4.6a1.7 1.7 0 0 0 1.88-.34l.06-.06 2.83 2.83-.06.06A1.7 1.7 0 0 0 19.4 9c.12.36.33.7.6 1 .3.27.68.4 1.1.4h.1v4h-.1c-.42 0-.8.13-1.1.4-.27.3-.48.64-.6 1z"/></svg>',
  calendar:'<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/></svg>',
  clock:'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  people:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8"/></svg>'
 };
 return '<span class="ui-icon">'+(p[name]||p.settings)+'</span>';
}

function top(title,body,backFn,backText){var view=String(title||'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');document.body.dataset.view=view;app.innerHTML='<div class="top"><div class="brand">'+brandLogo('logo')+'<div class="top-brand-copy"><b>'+esc(title)+'</b>'+(branding.schoolName?'<span>'+esc(branding.schoolName)+'</span>':'')+'</div></div><button class="btn gray small" id="topBack">'+esc(backText||'Kembali')+'</button></div>'+body;el('topBack').onclick=backFn||home;}

function pakkomAlert(message,title){
 return new Promise(function(resolve){
  var old=document.getElementById('pakkomModal');if(old)old.remove();
  var wrap=document.createElement('div');wrap.id='pakkomModal';wrap.className='modal-backdrop';
  wrap.innerHTML='<div class="modal-card"><div class="modal-title">'+esc(title||'PakKom Exambro')+'</div><div class="modal-message">'+esc(message)+'</div><div class="modal-actions"><button class="btn" id="pakkomModalOk">Oke</button></div></div>';
  document.body.appendChild(wrap);
  document.getElementById('pakkomModalOk').onclick=function(){wrap.remove();resolve(true);};
 });
}
function pakkomConfirm(message,title){
 return new Promise(function(resolve){
  var old=document.getElementById('pakkomModal');if(old)old.remove();
  var wrap=document.createElement('div');wrap.id='pakkomModal';wrap.className='modal-backdrop';
  wrap.innerHTML='<div class="modal-card"><div class="modal-title">'+esc(title||'PakKom Exambro')+'</div><div class="modal-message">'+esc(message)+'</div><div class="modal-actions"><button class="btn gray" id="pakkomModalCancel">Batal</button><button class="btn" id="pakkomModalOk">Ya, Lanjutkan</button></div></div>';
  document.body.appendChild(wrap);
  document.getElementById('pakkomModalCancel').onclick=function(){wrap.remove();resolve(false);};
  document.getElementById('pakkomModalOk').onclick=function(){wrap.remove();resolve(true);};
 });
}

if(typeof firebase==='undefined'){fatal('Firebase tidak berhasil dimuat.');return;}
if(!window.FIREBASE_CONFIG){fatal('FIREBASE_CONFIG tidak ditemukan.');return;}
try{
 if(!firebase.apps.length)firebase.initializeApp(window.FIREBASE_CONFIG);
 auth=firebase.auth();db=firebase.firestore();
 auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL).catch(function(){});
}catch(e){fatal('Firebase gagal: '+e.message);return;}
hideBoot();

async function ensureAnon(){
 var u=auth.currentUser;
 if(u)return u;
 var c=await auth.signInAnonymously();return c.user;
}
async function isAdmin(){
 var u=auth.currentUser;if(!u||u.isAnonymous)return false;
 try{var d=await db.collection('admins').doc(u.uid).get();return d.exists&&d.data().role==='admin'&&d.data().active===true;}catch(e){return false;}
}
function readSession(){try{return JSON.parse(localStorage.getItem(SESSION_KEY)||'null');}catch(e){return null;}}
function saveSession(){if(!state.student)return;var now=Date.now();localStorage.setItem(SESSION_KEY,JSON.stringify({id:state.student.id,classId:state.classId,lastActivity:now}));lastWrite=now;}
function stopExamSessionHeartbeat(){if(examSessionHeartbeatHandle){clearInterval(examSessionHeartbeatHandle);examSessionHeartbeatHandle=null;}}
function startExamSessionHeartbeat(){
 stopExamSessionHeartbeat();
 markActivity();
 examSessionHeartbeatHandle=setInterval(function(){
  if(!state.student||!state.currentExam){stopExamSessionHeartbeat();return;}
  var s=readSession();
  if(!s||s.id!==state.student.id)return;
  s.lastActivity=Date.now();
  localStorage.setItem(SESSION_KEY,JSON.stringify(s));
  lastWrite=Date.now();
 },EXAM_SESSION_HEARTBEAT);
}
function clearSession(){stopExamSessionHeartbeat();localStorage.removeItem(SESSION_KEY);localStorage.removeItem(ACTIVE_EXAM_KEY);state={classId:'',student:null,exams:[],currentExam:null};lastWrite=0;}
function saveActiveExam(examId){if(examId)localStorage.setItem(ACTIVE_EXAM_KEY,String(examId));else localStorage.removeItem(ACTIVE_EXAM_KEY);}
function readActiveExam(){return localStorage.getItem(ACTIVE_EXAM_KEY)||'';}
function attemptId(examId){return String(state.student.id)+'__'+String(examId);}
async function getAttempt(examId){try{var d=await db.collection('examAttempts').doc(attemptId(examId)).get();return d.exists?Object.assign({id:d.id},d.data()):null;}catch(e){console.warn('getAttempt',e);return null;}}
async function getAttemptsForStudent(){try{var q=await db.collection('examAttempts').where('studentId','==',state.student.id).get(),m={};q.docs.forEach(function(d){var x=d.data();m[String(x.examId)]=Object.assign({id:d.id},x);});return m;}catch(e){console.warn('getAttemptsForStudent',e);return {};}}
function expired(s){var t=Number(s&&s.lastActivity);return !s||!s.id||!s.classId||!Number.isFinite(t)||t<=0||Date.now()-t>=INACTIVITY_LIMIT||t>Date.now()+60000;}
function markActivity(){if(!state.student)return;var now=Date.now();if(now-lastWrite<ACTIVITY_WRITE_GAP)return;var s=readSession();if(!s||s.id!==state.student.id)return;s.lastActivity=now;localStorage.setItem(SESSION_KEY,JSON.stringify(s));lastWrite=now;}
function checkIdle(){
 if(!state.student)return;
 // Class password verification precedes session creation.
 if(el('studentClassPass'))return;
 // Jangan pernah mengeluarkan siswa hanya karena aktivitas di iframe
 // tidak terdeteksi selama ujian masih berlangsung.
 if(state.currentExam||readActiveExam()){
  markActivity();
  return;
 }
 var s=readSession();
 if(expired(s)){
  clearSession();
  renderHome('Sesi siswa telah berakhir. Silakan masuk kembali.');
 }
}
async function restoreStudent(){
 var s=readSession();if(!s||expired(s)){clearSession();return false;}
 try{await ensureAnon();var u=auth.currentUser;if(u&&!u.isAnonymous){var identity=await db.collection('studentIdentities').doc(u.uid).get({source:'server'});if(!identity.exists||identity.data().active!==true||identity.data().studentId!==s.id){clearSession();return false;}}var d=await db.collection('students').doc(s.id).get();if(!d.exists){clearSession();return false;}var x=d.data();if(x.approved!==true||x.active!==true||String(x.classId)!==String(s.classId)){clearSession();return false;}var cls=await db.collection('classes').doc(s.classId).get();if(!cls.exists||cls.data().active===false){clearSession();return false;}state.classId=s.classId;state.student=Object.assign({id:d.id},x);lastWrite=Number(s.lastActivity)||Date.now();return true;}catch(e){clearSession();return false;}
}

async function home(){
 disableExamGuard();
 if(await restoreStudent()){studentDashboard();return;}
 var u=auth.currentUser;if(u&&!u.isAnonymous&&await isAdmin()){await loadBranding();await syncServerClock();admin();return;}
 try{if(u&&!u.isAnonymous){await auth.signOut();}await ensureAnon();}catch(e){}
 await loadBranding();await syncServerClock();renderHome('');
}
function renderHome(note){
 var logo=branding.logoDataUrl?'<div class="home-brand-logo uploaded"><img src="'+esc(branding.logoDataUrl)+'" alt="Logo"></div>':'<div class="home-brand-logo">P</div>';
 app.innerHTML='<main class="home-page simple-home"><section class="simple-login-shell"><div class="simple-brand">'+logo+'<div><h1>'+esc(brandName())+'</h1>'+(branding.schoolName?'<p>'+esc(branding.schoolName)+'</p>':'')+'</div></div><div class="card simple-login-card"><h2>Masuk</h2><p class="muted">Gunakan NIS siswa atau email admin.</p>'+(note?'<div class="notice">'+esc(note)+'</div>':'')+'<label>NIS / Email Admin</label><input id="unifiedAccount" class="input" autocomplete="username" placeholder="NIS atau email"><label>Password</label><input id="unifiedPass" class="input" type="password" autocomplete="current-password" placeholder="Password"><button class="btn block" id="unifiedLogin">Masuk</button><button class="btn gray block" id="newStudent" style="margin-top:8px">Daftar Siswa Baru</button><div id="unifiedMsg"></div></div><div class="home-version">PakKom Exambro V27.5</div></section></main>';
 el('unifiedLogin').onclick=doUnifiedLogin;el('newStudent').onclick=classGate;el('unifiedPass').onkeydown=function(e){if(e.key==='Enter')doUnifiedLogin();};
}
var unifiedLoginBusy=false;
async function doUnifiedLogin(){if(unifiedLoginBusy)return;unifiedLoginBusy=true;var btn=el('unifiedLogin');if(btn)btn.disabled=true;try{await performUnifiedLogin();}finally{unifiedLoginBusy=false;if(btn)btn.disabled=false;}}
async function verifiedStudentLogin(nis,password){
 var email='student-'+Array.from(new TextEncoder().encode(nis)).map(b=>b.toString(16).padStart(2,'0')).join('')+'@students.pakkom.invalid';
 var credential=await auth.signInWithEmailAndPassword(email,password);
 try{
 var identity=await db.collection('studentIdentities').doc(credential.user.uid).get({source:'server'});
 if(!identity.exists||identity.data().active!==true)throw Error('Identitas belum diaktifkan admin');
 var d=await db.collection('students').doc(identity.data().studentId).get({source:'server'}),x=d.data();
 if(!d.exists||String(x.nis)!==nis||x.active!==true||x.approved!==true)throw Error('Identitas siswa tidak cocok');
 var cls=await db.collection('classes').doc(x.classId).get({source:'server'});
 if(!cls.exists||cls.data().active===false)throw Error('Kelas tidak aktif');
 clearSession();state.classId=x.classId;state.student=Object.assign({id:d.id},x);saveSession();await studentDashboard();
 }catch(e){await auth.signOut();clearSession();throw e}
}
async function performUnifiedLogin(){
 var account=el('unifiedAccount').value.trim(),p=el('unifiedPass').value;if(!account||!p){msg('unifiedMsg','Akun dan password wajib diisi.');return;}msg('unifiedMsg','Memeriksa akun…','info');if(account.startsWith('!')&&account.length>1){try{await verifiedStudentLogin(account.slice(1),p)}catch(e){msg('unifiedMsg','Login akun ujian terverifikasi gagal. Hubungi admin.')}return;}
 if(account.indexOf('@')>=0){try{if(auth.currentUser)await auth.signOut();await auth.signInWithEmailAndPassword(account,p);if(!(await isAdmin())){await auth.signOut();await ensureAnon();msg('unifiedMsg','Akun admin tidak aktif atau tidak memiliki akses.');return;}await loadBranding();admin();}catch(e){try{await ensureAnon();}catch(_){}msg('unifiedMsg','Login admin gagal. Periksa email dan password.');}return;}
 try{await verifiedStudentLogin(account,p);return;}catch(e){if(auth.currentUser&&!auth.currentUser.isAnonymous)await auth.signOut();} 
 try{await ensureAnon();var q=await db.collection('students').where('nis','==',account).limit(2).get({source:'server'});if(q.size>1){msg('unifiedMsg','NIS terdaftar lebih dari sekali. Hubungi admin untuk memperbaiki data.');return;}if(q.empty){msg('unifiedMsg','NIS tidak ditemukan.');return;}var d=q.docs[0],x=d.data();if(x.permanentAccount===true){msg('unifiedMsg','Gunakan password akun permanen. Hubungi admin.');return;}if(x.approved!==true){msg('unifiedMsg','Pendaftaran masih menunggu persetujuan admin.','info');return;}if(x.active!==true){msg('unifiedMsg','Akun siswa sedang tidak aktif.');return;}var ok=x.passwordHash?(await sha256(p))===String(x.passwordHash):String(x.password||'')===String(p);if(!ok){msg('unifiedMsg','Password siswa salah.');return;}var cid=String(x.classId||'');if(!cid)return msg('unifiedMsg','Kelas siswa belum ditentukan. Hubungi admin.');var cls=await db.collection('classes').doc(cid).get({source:'server'});if(!cls.exists||cls.data().active===false)return msg('unifiedMsg','Kelas belum terdaftar atau tidak aktif. Hubungi admin.');clearSession();state.classId=cid;state.student=Object.assign({id:d.id},x);saveSession();await studentDashboard();}catch(e){msg('unifiedMsg','Login siswa gagal: '+(e.code||e.message));}
}

async function studentClassAccessGate(){
 if(!state.student||!state.classId)return home();
 app.innerHTML='<div class="login card"><h1>Masuk Kelas</h1><p class="muted">Akun siswa berhasil diverifikasi. Masukkan password kelas untuk membuka halaman siswa.</p><div class="notice"><b>'+esc(state.student.name)+'</b><br>Kelas '+esc(state.classId)+'</div><label>Password Kelas</label><input id="studentClassPass" class="input" type="password" autocomplete="current-password" placeholder="Password kelas"><button class="btn block" id="verifyStudentClass">Lanjut ke Halaman Siswa</button><button class="btn gray block" id="cancelStudentClass" style="margin-top:8px">Keluar</button><div id="studentClassMsg"></div></div>';
 el('verifyStudentClass').onclick=verifyStudentClassAccess;el('cancelStudentClass').onclick=studentLogout;el('studentClassPass').onkeydown=function(e){if(e.key==='Enter')verifyStudentClassAccess();};
}
async function verifyStudentClassAccess(){
 var p=el('studentClassPass').value;if(!p)return msg('studentClassMsg','Password kelas wajib diisi.');
 msg('studentClassMsg','Memeriksa password kelas…','info');
 try{
  var d=await db.collection('classes').doc(state.classId).get();
  if(!d.exists)return msg('studentClassMsg','Kelas belum terdaftar. Hubungi admin.');
  var x=d.data()||{};if(x.active===false)return msg('studentClassMsg','Kelas sedang dinonaktifkan oleh admin.');
  var ok=x.passwordHash?(await sha256(p))===String(x.passwordHash):String(x.password||x.demoPassword||'')===String(p);
  if(!ok)return msg('studentClassMsg','Password kelas salah.');
  saveSession();studentDashboard();
 }catch(e){msg('studentClassMsg','Kelas tidak dapat diverifikasi: '+(e.code||e.message));}
}

async function loadClasses(){
 await ensureAnon();
 try{var s=await db.collection('classes').where('active','==',true).get();classList=s.docs.map(function(d){return Object.assign({id:d.id},d.data());}).sort(function(a,b){return String(a.id).localeCompare(String(b.id),undefined,{numeric:true});});return true;}catch(e){console.error(e);classList=[];return false;}
}
async function classGate(){
 app.innerHTML='<div class="login card"><h1>Masuk Kelas</h1><label>Kelas</label><select id="kelas"><option>Memuat…</option></select><label>Password Kelas</label><input id="kpw" class="input" type="password"><button class="btn block" id="goClass">Lanjut</button><button class="btn gray block" id="backHome" style="margin-top:8px">Kembali</button><div id="classMsg"></div></div>';
 el('backHome').onclick=home;el('goClass').onclick=verifyClass;
 var ok=await loadClasses();var s=el('kelas');if(ok&&classList.length)s.innerHTML='<option value="">-- Pilih kelas --</option>'+classList.map(function(x){return '<option value="'+esc(x.id)+'">'+esc(x.name||x.id)+'</option>';}).join('');else{s.innerHTML='<option value="">-- Kelas belum tersedia --</option>';msg('classMsg','Kelas gagal dimuat. Pastikan Anonymous Authentication aktif dan Firestore Rules V18.0 sudah dipublish.');}
}
async function verifyClass(){
 var id=el('kelas').value,p=el('kpw').value;if(!id||!p){msg('classMsg','Pilih kelas dan masukkan password.');return;}
 msg('classMsg','Memeriksa kelas…','info');
 try{var d=await db.collection('classes').doc(id).get();if(!d.exists){msg('classMsg','Kelas tidak ditemukan.');return;}var x=d.data();if(x.active===false){msg('classMsg','Kelas sedang dinonaktifkan.');return;}var ok=false;if(x.passwordHash)ok=(await sha256(p))===String(x.passwordHash);else ok=String(x.password||x.demoPassword||'')===String(p);if(!ok){msg('classMsg','Password kelas salah.');return;}state.classId=id;registerStudent();}catch(e){msg('classMsg','Kelas tidak dapat diperiksa: '+(e.code||e.message));}
}
function studentChoice(){registerStudent();}
function loginStudent(){app.innerHTML='<div class="login card"><h1>Login Siswa</h1><span class="pill">Kelas '+esc(state.classId)+'</span><label>NIS</label><input id="lnis" class="input" inputmode="numeric"><label>Password</label><input id="lpw" class="input" type="password"><button class="btn block" id="doSL">Masuk</button><button class="btn gray block" id="bkSL" style="margin-top:8px">Kembali</button><div id="loginMsg"></div></div>';el('doSL').onclick=doStudentLogin;el('bkSL').onclick=studentChoice;}
async function doStudentLogin(){
 var nis=el('lnis').value.trim(),p=el('lpw').value;if(!nis||!p){msg('loginMsg','NIS dan password wajib.');return;}msg('loginMsg','Memeriksa akun…','info');
 try{await ensureAnon();var q=await db.collection('students').where('nis','==',nis).where('classId','==',state.classId).limit(1).get();if(q.empty){msg('loginMsg','NIS tidak ditemukan di kelas ini.');return;}var d=q.docs[0],x=d.data();if(x.approved!==true){msg('loginMsg','Pendaftaran masih menunggu persetujuan admin.','info');return;}if(x.active!==true){msg('loginMsg','Akun siswa belum aktif atau dinonaktifkan.');return;}var ok=x.passwordHash?(await sha256(p))===String(x.passwordHash):String(x.password||'')===String(p);if(!ok){msg('loginMsg','Password siswa salah.');return;}state.student=Object.assign({id:d.id},x);saveSession();studentDashboard();}catch(e){msg('loginMsg','Login gagal: '+(e.code||e.message));}
}
function registerStudent(){app.innerHTML='<div class="login card"><h1>Daftar Mandiri</h1><span class="pill">Kelas '+esc(state.classId)+'</span><label>NIS</label><input id="rnis" class="input" inputmode="numeric"><label>Nama Lengkap</label><input id="rname" class="input"><label>Password</label><input id="rpw" class="input" type="password"><label>Konfirmasi Password</label><input id="rcpw" class="input" type="password"><button class="btn green block" id="doReg">Daftar</button><button class="btn gray block" id="bkReg" style="margin-top:8px">Kembali</button><div id="regMsg"></div></div>';el('doReg').onclick=doRegister;el('bkReg').onclick=home;}
async function doRegister(){
 var nis=el('rnis').value.trim(),name=el('rname').value.trim(),p=el('rpw').value,cp=el('rcpw').value;if(!nis||!name||!p){msg('regMsg','Semua data wajib diisi.');return;}if(p.length<6){msg('regMsg','Password minimal 6 karakter.');return;}if(p!==cp){msg('regMsg','Konfirmasi password tidak sama.');return;}msg('regMsg','Mendaftarkan…','info');
 try{await ensureAnon();var q=await db.collection('students').where('nis','==',nis).limit(1).get();if(!q.empty){msg('regMsg','NIS sudah terdaftar.');return;}var h=await sha256(p);await db.collection('students').add({nis:nis,name:name,classId:state.classId,passwordHash:h,active:false,approved:false,registrationSource:'self',createdByAuthUid:auth.currentUser.uid,createdAt:firebase.firestore.FieldValue.serverTimestamp()});app.innerHTML='<div class="login card"><h1>Pendaftaran Berhasil</h1><div class="notice"><b>'+esc(name)+'</b>, akun Anda sudah dikirim dan <b>menunggu persetujuan admin/guru</b>.</div><p class="muted">Setelah disetujui, kembali ke halaman masuk menggunakan NIS dan password yang dibuat.</p><button class="btn block" id="toLogin">Ke Halaman Masuk</button></div>';el('toLogin').onclick=home;}catch(e){msg('regMsg','Pendaftaran gagal: '+(e.code||e.message));}
}

async function studentDashboard(){
 stopExamTimer();checkIdle();if(!state.student)return;
 var activeId=readActiveExam();
 if(activeId){
  try{
   var pair=await Promise.all([db.collection('examAttempts').doc(attemptId(activeId)).get(),db.collection('examPublic').doc(activeId).get()]);
   if(pair[0].exists&&pair[0].data().status==='in_progress'&&pair[1].exists){var ax=Object.assign({id:pair[1].id},pair[1].data());var allowed=!Array.isArray(ax.allowedClasses)||!ax.allowedClasses.length||ax.allowedClasses.indexOf(state.classId)>=0;if(allowed&&ax.active===true&&!ax.archived){setExamWarningCount(ax.id,Math.max(getExamWarningCount(ax.id),Number(pair[0].data().violationCount||0)));state.currentExam=ax;resumeExam(ax);return;}saveActiveExam('');}
   if(pair[0].exists&&pair[0].data().status==='completed')saveActiveExam('');
  }catch(e){console.warn('restore active exam',e);app.innerHTML='<div class="login card"><h2>Sesi ujian belum dapat diperiksa</h2><p>Sambungkan internet dan coba lagi.</p><button class="btn block" id="restoreRetry">Coba lagi</button></div>';el('restoreRetry').onclick=studentDashboard;return;}
 }
 try{var s=await db.collection('examPublic').where('active','==',true).get();state.exams=sortExamsBySchedule(s.docs.map(function(d){return Object.assign({id:d.id},d.data());}).filter(function(x){return !Array.isArray(x.allowedClasses)||!x.allowedClasses.length||x.allowedClasses.indexOf(state.classId)>=0;}));}catch(e){app.innerHTML='<div class="login card"><h2>Jadwal belum dapat dimuat</h2><button class="btn block" id="scheduleRetry">Muat ulang</button></div>';el('scheduleRetry').onclick=studentDashboard;return;}
 var attempts={};
 try{var ids=state.exams.map(function(x){return x.id;});for(var i=0;i<ids.length;i+=10){var q=await db.collection('examAttempts').where('studentId','==',state.student.id).where('examId','in',ids.slice(i,i+10)).get();q.docs.forEach(function(d){var x=d.data();attempts[String(x.examId)]=Object.assign({id:d.id},x);});}}catch(e){console.warn('load attempt query',e);try{var attemptDocs=await Promise.all(state.exams.map(function(x){return db.collection('examAttempts').doc(attemptId(x.id)).get();}));attemptDocs.forEach(function(d,i){if(d.exists)attempts[String(state.exams[i].id)]=Object.assign({id:d.id},d.data());});}catch(err){await pakkomAlert('Status ujian belum dapat dimuat. Coba buka ulang halaman.');return;}}
 if(auth.currentUser&&!auth.currentUser.isAnonymous){try{var internal=state.exams.filter(x=>x.examType==='internal');var docs=await Promise.all(internal.map(x=>db.collection('internalExamSessions').doc(auth.currentUser.uid).collection('attempts').doc(x.id).get({source:'server'})));for(var j=0;j<docs.length;j++){var d=docs[j],examId=internal[j].id;delete attempts[examId];if(!d.exists)continue;var at=d.data();attempts[examId]=at;if(at.status==='completed'&&at.studentId===state.student.id&&at.examId===examId&&at.startedAt&&globalThis.PakKomDraftStore){try{var local=await PakKomDraftStore.read(PakKomDraftStore.key(auth.currentUser.uid,examId,String(at.startedAt.toMillis())));if(local&&local.locked&&local.studentId===at.studentId){attempts[examId]=Object.assign({},at,{localReceipt:answersMatch(local.answers,at.answers)?'verified':'conflict'});}}catch(e){console.warn('Local receipt unavailable',e);}}}}catch(e){console.warn('Internal status unavailable',e);}}
 await syncServerClock();var now=nowDate(),todayCount=0,completedCount=0,pendingToday=0;
 state.exams.forEach(function(x){var at=attempts[x.id],sd=toDate(x.startAt);if(at&&at.status==='completed')completedCount++;if(sd&&dateKey(sd)<=dateKey(now)&&toDate(x.endAt)&&dateKey(x.endAt)>=dateKey(now)){todayCount++;if(!at||at.status!=='completed')pendingToday++;}});
 var current=[],history=[];state.exams.forEach(function(x){var at=attempts[x.id],end=toDate(x.endAt);if(at&&at.status==='completed'||end&&nowMs()>=end.getTime()&&(!at||at.status!=='in_progress'))history.push(x);else current.push(x);});
 function renderCards(items,empty,isHistory){var cards='';var groups=groupByExamDate(items);if(isHistory)groups.reverse();groups.forEach(function(g){cards+='<section class="student-exam-day"><div class="student-exam-day-title"><div class="exam-date-badge"><strong>'+esc(g.info.date)+'</strong><span>'+esc(g.info.month||'Jadwal')+'</span></div><div><b>'+esc(g.info.full)+'</b></div></div><div class="exam-grid">'+g.items.map(function(x){return examCard(x,attempts[x.id])+(isHistory?'<div class="history-score" data-exam="'+esc(x.id)+'">Nilai belum dimuat</div>':'');}).join('')+'</div></section>';});return cards||'<div class="empty">'+empty+'</div>';}
 var cards='<div role="group" aria-label="Daftar ujian" style="display:flex;gap:8px;margin:12px 0"><button id="examCurrentTab" class="btn" style="flex:1;min-width:0" aria-pressed="true">Ujian ('+current.length+')</button><button id="examHistoryTab" class="btn outline" style="flex:1;min-width:0" aria-pressed="false">Riwayat ('+history.length+')</button></div><div id="examCurrentPanel">'+renderCards(current,'Belum ada ujian aktif atau mendatang.')+'</div><div id="examHistoryPanel" hidden style="display:none">'+renderCards(history,'Belum ada riwayat ujian.',true)+'</div>';
 var hero='<section class="student-hero"><div><h1>Halo, '+esc(state.student.name)+'</h1><p>Kelas '+esc(state.classId)+' • NIS '+esc(state.student.nis)+'</p></div></section>';
 var stats='<section class="student-stats"><div class="student-stat"><b>'+todayCount+'</b><span>Hari Ini</span></div><div class="student-stat"><b>'+pendingToday+'</b><span>Belum Selesai</span></div><div class="student-stat"><b>'+completedCount+'</b><span>Sudah Ujian</span></div></section>';
 top('PakKom Exambro','<div class="wrap student-dashboard compact-student">'+hero+stats+'<div class="card schedule-card">'+cards+'</div></div>',studentLogout,'Keluar');
 Array.prototype.forEach.call(document.querySelectorAll('.exam-start'),function(b){b.onclick=function(){examPin(b.dataset.id);};});
 Array.prototype.forEach.call(document.querySelectorAll('.exam-resume'),function(b){b.onclick=function(){var x=state.exams.find(function(a){return a.id===b.dataset.id;});if(x){state.currentExam=x;saveActiveExam(x.id);resumeExam(x);}};});
 function selectExamTab(history){['Current','History'].forEach(function(k){var selected=(k==='History')===history,p=el('exam'+k+'Panel'),t=el('exam'+k+'Tab');p.hidden=!selected;p.style.display=selected?'':'none';t.className=selected?'btn':'btn outline';t.setAttribute('aria-pressed',String(selected));});}
 el('examCurrentTab').onclick=function(){selectExamTab(false);};el('examHistoryTab').onclick=function(){selectExamTab(true);loadHistoryScores();};
 var loaded=false,loading=false,sid=state.student.id,panel=el('examHistoryPanel');
 async function loadHistoryScores(){if(loaded||loading)return;loading=true;try{var q=await db.collection('examScores').where('studentId','==',sid).get({source:'server'});if(!state.student||state.student.id!==sid||el('examHistoryPanel')!==panel)return;var m=new Map();q.docs.forEach(d=>{var v=d.data();if(v.published===true&&v.score!=null&&Number.isFinite(Number(v.score)))m.set(v.examId,v);});var fmt=v=>Number(v.score).toLocaleString('id-ID',{maximumFractionDigits:2});panel.querySelectorAll('.history-score').forEach(n=>{var v=m.get(n.dataset.exam);n.textContent=v?'Nilai: '+fmt(v):'Nilai belum dipublikasikan';m.delete(n.dataset.exam);});m.forEach(v=>{var n=document.createElement('div');n.className='history-score';n.textContent=(v.examName||'Ujian')+' — Nilai: '+fmt(v);panel.appendChild(n);});loaded=true;}catch(e){panel.querySelectorAll('.history-score').forEach(n=>n.textContent='Nilai gagal dimuat. Buka kembali Riwayat.');}finally{loading=false;}}

 if(el('studentScoresBtn'))el('studentScoresBtn').onclick=studentScores;
}
function examCard(x,attempt){
 var n=nowMs(),sd=toDate(x.startAt),ed=toDate(x.endAt),st=sd?sd.getTime():0,en=ed?ed.getTime():0,future=st&&n<st,past=en&&n>=en;
 var meta='<div class="exam-meta">'+(sd?'<span class="time-chip">Mulai '+esc(timeOnly(x.startAt))+'</span>':'')+(ed?'<span class="time-chip">Selesai '+esc((dateKey(x.startAt)!==dateKey(x.endAt)?dateInfo(x.endAt).short+' ':'')+timeOnly(x.endAt))+'</span>':'')+'</div>';
 if(attempt&&attempt.status==='completed'){
  var violation=attempt.completionReason==='left_exam_twice'||attempt.autoCompleted===true;var timed=attempt.completionReason==='time_expired';
  return '<div class="exam-card-modern"><div class="row"><div><h3>'+esc(x.name)+'</h3><div class="muted">'+esc(x.subject||'Ujian online')+'</div></div><span class="pill '+(violation?'red':'orange')+'">Sudah Ujian</span></div>'+meta+'<div class="notice '+(violation?'violation-note':'')+'">'+(violation?'<b>Diakhiri otomatis karena pelanggaran.</b><br>Batas perpindahan tab/aplikasi telah tercapai.':(timed?'Waktu ujian habis. Akses soal ditutup.':(attempt.localReceipt==='verified'?'Jawaban diterima server.':attempt.localReceipt==='conflict'?'Ujian terkunci. Cadangan lokal berbeda; hubungi pengawas.':'Ujian sudah selesai dan terkunci.')))+'</div></div>';
 }
 if(attempt&&attempt.status==='in_progress'&&past)return '<div class="exam-card-modern"><h3>'+esc(x.name)+'</h3>'+meta+'<div class="notice">Akses berakhir. Hubungi admin untuk status pengerjaan.</div></div>';
 if(attempt&&attempt.status==='in_progress')return '<div class="exam-card-modern"><div class="row"><div><h3>'+esc(x.name)+'</h3><div class="muted">'+esc(x.subject||'Ujian online')+'</div></div><span class="pill orange">Sedang dikerjakan</span></div>'+meta+'<button class="btn block exam-resume" data-id="'+esc(x.id)+'">Lanjutkan Ujian</button></div>';
 if(past)return '<div class="exam-card-modern missed-exam"><div class="row"><div><h3>'+esc(x.name)+'</h3><div class="muted">'+esc(x.subject||'Ujian online')+'</div></div><span class="pill gray">Tidak Ujian</span></div>'+meta+'<div class="notice">Jadwal ujian telah berakhir dan tidak ada aktivitas pengerjaan.</div></div>';
 var disabled=future;
 return '<div class="exam-card-modern"><div class="row"><div><h3>'+esc(x.name)+'</h3><div class="muted">'+esc(x.subject||'Ujian online')+'</div></div><span class="pill '+(disabled?'orange':'green')+'">'+(future?'Belum mulai':'Aktif')+'</span></div>'+meta+'<button class="btn block '+(disabled?'gray':'')+' exam-start" data-id="'+esc(x.id)+'" '+(disabled?'disabled':'')+'>'+(disabled?'Belum tersedia':'Mulai Ujian')+'</button></div>';
}

async function studentChangePassword(){
 if(!state.student)return studentDashboard();
 top('Ganti Sandi','<div class="wrap"><div class="card password-card"><h2>Ganti Sandi Siswa</h2><p class="muted">Masukkan sandi saat ini, lalu buat sandi baru minimal 6 karakter.</p><label>Sandi Saat Ini</label><input id="oldStudentPass" class="input" type="password" autocomplete="current-password"><label>Sandi Baru</label><input id="newStudentPass" class="input" type="password" autocomplete="new-password"><label>Ulangi Sandi Baru</label><input id="confirmStudentPass" class="input" type="password" autocomplete="new-password"><button class="btn green block" id="saveStudentPass">Simpan Sandi Baru</button><div id="studentPassMsg"></div></div></div>',studentDashboard,'Kembali');
 el('saveStudentPass').onclick=saveStudentPassword;
}
async function saveStudentPassword(){
 var oldp=el('oldStudentPass').value,newp=el('newStudentPass').value,confirm=el('confirmStudentPass').value;
 if(!oldp||!newp||!confirm)return msg('studentPassMsg','Semua kolom sandi wajib diisi.');
 if(newp.length<6)return msg('studentPassMsg','Sandi baru minimal 6 karakter.');
 if(newp!==confirm)return msg('studentPassMsg','Pengulangan sandi baru tidak sama.');
 var currentHash=state.student.passwordHash?String(state.student.passwordHash):'',oldOk=currentHash?(await sha256(oldp))===currentHash:String(state.student.password||'')===String(oldp);
 if(!oldOk)return msg('studentPassMsg','Sandi saat ini salah.');
 if(oldp===newp)return msg('studentPassMsg','Sandi baru harus berbeda dari sandi saat ini.');
 try{var h=await sha256(newp);await db.collection('students').doc(state.student.id).update({passwordHash:h,password:firebase.firestore.FieldValue.delete(),passwordUpdatedAt:firebase.firestore.FieldValue.serverTimestamp(),passwordAdminVisible:false});state.student.passwordHash=h;state.student.passwordAdminVisible=false;delete state.student.password;saveSession();await pakkomAlert('Sandi berhasil diganti. Gunakan sandi baru saat login berikutnya.');studentDashboard();}catch(e){msg('studentPassMsg','Sandi gagal diganti: '+(e.code||e.message));}
}

async function examPin(id){
 var x=state.exams.find(function(a){return a.id===id;});if(!x)return;
 if(x.examType==='internal'){
  try{var u=auth.currentUser;if(!u||u.isAnonymous)return pakkomAlert('Akun ujian belum terverifikasi. Hubungi admin untuk aktivasi, lalu keluar dan masuk kembali.');
  var d=await db.collection('examSecrets').doc(id).get({source:'server'});
  if(!d.exists||(!d.data().pinHash&&!d.data().pin)){state.currentExam=x;return showExamPreparation(x);}
  }catch(e){return pakkomAlert('Pemeriksaan ujian gagal: '+(e.code||e.message));}
 }
 var at=x.examType==='internal'?null:await getAttempt(id);
 if(at&&at.status==='completed'){await pakkomAlert('Ujian ini sudah selesai dikerjakan dan tidak dapat dibuka kembali.');studentDashboard();return;}
 if(at&&at.status==='in_progress'){state.currentExam=x;saveActiveExam(x.id);resumeExam(x);return;}
 state.currentExam=x;
 var inf=dateInfo(x.startAt);
 app.innerHTML='<main class="auth-page"><section class="auth-shell"><div class="auth-brand"><span class="logo large">P</span><div><b>PakKom Exambro</b><span>Verifikasi Ujian</span></div></div><div class="card auth-card"><span class="eyebrow">PIN UJIAN</span><h1>'+esc(x.name)+'</h1><p class="muted">'+esc(x.subject||'Ujian online')+' • '+esc(inf.full)+'</p><label>Masukkan PIN ujian</label><input id="pin" class="input pin-input" inputmode="numeric" type="password" placeholder="••••••"><button class="btn block" id="checkPin">Verifikasi PIN</button><button class="btn gray block" id="bkDash" style="margin-top:8px">Kembali ke Jadwal</button><div id="pinMsg"></div></div></section></main>';
 el('checkPin').onclick=verifyPin;el('bkDash').onclick=function(){state.currentExam=null;studentDashboard()};
}
async function verifyPin(){
 var p=el('pin').value.trim();if(!p){msg('pinMsg','PIN wajib diisi.');return;}
 try{var at=state.currentExam.examType==='internal'?null:await getAttempt(state.currentExam.id);if(at&&at.status==='completed'){msg('pinMsg','Ujian ini sudah selesai dikerjakan dan tidak dapat dibuka kembali.');return;}var d=await db.collection('examSecrets').doc(state.currentExam.id).get();if(!d.exists){msg('pinMsg','PIN ujian belum disetel.');return;}var x=d.data(),ok=x.pinHash?(await sha256(p))===String(x.pinHash):String(x.pin||'')===String(p);if(!ok){msg('pinMsg','PIN salah.');return;}showExamPreparation(state.currentExam);}catch(e){msg('pinMsg','PIN tidak dapat diperiksa: '+(e.code||e.message));}
}
function showExamPreparation(x){
 var info=dateInfo(x.startAt),classes=(x.allowedClasses||[]).join(', ')||'Semua kelas';
 app.innerHTML='<main class="prep-page"><section class="prep-shell"><div class="prep-heading"><span class="eyebrow">PERSIAPAN UJIAN</span><h1>'+esc(x.name)+'</h1><p>'+esc(x.subject||'Ujian online')+'</p></div><div class="prep-grid"><div class="card prep-main"><div class="prep-student"><div class="avatar">'+esc((state.student.name||'S').charAt(0).toUpperCase())+'</div><div><b>'+esc(state.student.name)+'</b><span>NIS '+esc(state.student.nis)+' • Kelas '+esc(state.classId)+'</span></div></div><div class="prep-details"><div><span>Hari & Tanggal</span><b>'+esc(info.full)+'</b></div><div><span>Waktu</span><b>'+esc(timeOnly(x.startAt))+' – '+esc((dateKey(x.startAt)!==dateKey(x.endAt)?dateInfo(x.endAt).short+' ':'')+timeOnly(x.endAt))+'</b></div><div><span>Durasi Jadwal</span><b>'+esc(examDurationText(x))+'</b></div><div><span>Peserta</span><b>'+esc(classes)+'</b></div></div></div><div class="card prep-rules"><h3>Sebelum memulai</h3><ol><li>Pastikan koneksi internet stabil dan perangkat memiliki daya yang cukup.</li><li>Jangan menekan tombol selesai sebelum jawaban pada soal benar-benar sudah dikirim.</li><li>Jika halaman direfresh saat mengerjakan, PakKom Exambro akan mengembalikan Anda ke soal.</li><li>Aturan perpindahan tab/aplikasi mengikuti pengaturan keamanan yang ditentukan admin untuk ujian ini.</li><li>Ujian yang sudah ditandai selesai akan terkunci dan hanya admin yang dapat mengaktifkannya kembali.</li></ol><button class="btn green block big" id="beginExam">Mulai Ujian Sekarang</button><button class="btn gray block" id="cancelPrep" style="margin-top:8px">Kembali</button><div id="prepMsg"></div></div></div></section></main>';
 el('beginExam').onclick=function(){launchExam(x);};el('cancelPrep').onclick=function(){state.currentExam=null;studentDashboard()};
}
function embedUrl(url){var u=String(url||'');if(/docs\.google\.com\/forms/i.test(u)){if(u.indexOf('embedded=true')<0)u+=(u.indexOf('?')>=0?'&':'?')+'embedded=true';}return u;}
async function launchExam(x){
 if(x.examType==='internal')return openVerifiedInternalExam(x);if(!https(x.url)){await pakkomAlert('Link ujian eksternal tidak valid.');return studentDashboard();}
 if((toDate(x.startAt)&&nowMs()<toDate(x.startAt).getTime())||(toDate(x.endAt)&&nowMs()>=toDate(x.endAt).getTime())){await pakkomAlert('Ujian berada di luar periode akses.');return studentDashboard();}
 var ref=db.collection('examAttempts').doc(attemptId(x.id)),at;try{var snap=await ref.get({source:'server'});at=snap.exists?snap.data():null;}catch(e){msg('prepMsg','Status ujian tidak dapat diperiksa. Coba lagi saat online.');return;}if(at&&at.status==='completed'){await pakkomAlert('Ujian ini sudah selesai dikerjakan dan tidak dapat dibuka kembali.');return studentDashboard();}
 var b=el('beginExam');if(b){b.disabled=true;b.textContent='Membuka ujian…';}
 if(!at){try{await db.runTransaction(async function(tx){var existing=await tx.get(ref);if(existing.exists){if(existing.data().status!=='in_progress')throw Error('Ujian sudah selesai.');return;}tx.set(ref,{examId:x.id,studentId:state.student.id,nis:state.student.nis,classId:state.classId,status:'in_progress',createdByAuthUid:auth.currentUser.uid,startedAt:firebase.firestore.FieldValue.serverTimestamp(),updatedAt:firebase.firestore.FieldValue.serverTimestamp()});});}catch(e){if(b){b.disabled=false;b.textContent='Mulai Ujian Sekarang';}msg('prepMsg','Ujian belum dapat dimulai: '+(e.code||e.message));return;}}
 if(!at)clearExamWarningCount(x.id);saveActiveExam(x.id);resumeExam(x);
}
async function closeExpiredExam(x){if(examLockBusy||!state.student||!state.currentExam||state.currentExam.id!==x.id)return;disableExamGuard();stopExamTimer();app.innerHTML='<div class="login card"><h2>Waktu ujian habis</h2><p id="lockStatus">Akses soal ditutup. Status menunggu sinkronisasi. Jawaban pada platform eksternal tidak otomatis dikirim.</p><button class="btn block" id="retryLock">Sinkronkan status</button></div>';el('retryLock').onclick=function(){closeExpiredExam(x);};if(!navigator.onLine)return;examLockBusy=true;try{var ref=db.collection('examAttempts').doc(attemptId(x.id));await db.runTransaction(async function(tx){var d=await tx.get(ref);if(!d.exists)throw Error('Attempt tidak ditemukan');if(d.data().status==='completed')return;tx.update(ref,Object.assign({status:'completed',completionReason:'time_expired',autoCompleted:false,completedAt:firebase.firestore.FieldValue.serverTimestamp(),updatedAt:firebase.firestore.FieldValue.serverTimestamp()},internalSubmission(x)));});stopExamSessionHeartbeat();saveActiveExam('');clearExamWarningCount(x.id);state.currentExam=null;await studentDashboard();}catch(e){if(el('lockStatus'))el('lockStatus').textContent='Status belum tersimpan. Coba sinkronkan atau hubungi admin: '+(e.code||e.message);}finally{examLockBusy=false;}}
function resumeExam(x){
 if(x.examType==='internal'){saveActiveExam('');return openVerifiedInternalExam(x);}
 if(!https(x.url)){saveActiveExam('');state.currentExam=null;disableExamGuard();stopExamTimer();stopExamSessionHeartbeat();pakkomAlert('Ujian belum dapat dibuka. Hubungi guru.');return studentDashboard();}
 syncServerClock();state.currentExam=x;saveActiveExam(x.id);if(toDate(x.endAt)&&nowMs()>=toDate(x.endAt).getTime()){closeExpiredExam(x);return;}var u=embedUrl(x.url),wc=getExamWarningCount(x.id),sec=examSecurity(x),limit=sec.exitPolicy==='blocked'?1:sec.maxExitCount;if(sec.exitPolicy!=='allowed'&&wc>=limit){app.innerHTML='<div class="login card"><h2>Mengunci ujian…</h2><p class="muted">Batas keluar tab/aplikasi telah tercapai.</p></div>';disableExamGuard();forceCompleteForViolation(x,wc,limit);return;}var guardText=sec.exitPolicy==='allowed'?'Perpindahan tab/aplikasi diizinkan untuk ujian ini.':(sec.exitPolicy==='blocked'?'Tidak boleh keluar dari halaman ujian. Sekali keluar, ujian akan dikunci.':'Keluar tab/aplikasi dibatasi '+limit+' kali. Saat ini '+wc+'/'+limit+'.');app.innerHTML='<div class="exam-page"><div class="exam-topbar"><div class="exam-title">'+brandLogo('logo')+'<div><b>'+esc(x.name)+'</b><span>'+esc(x.subject||'Ujian online')+'</span></div></div><div class="exam-timer"><span>Sisa Waktu</span><b id="examCountdown">--:--:--</b></div><button class="btn finish-btn" id="finishExam">Sudah Selesai Mengerjakan</button></div><div class="exam-info-bar"><span><b>'+esc(state.student.name)+'</b> • Kelas '+esc(state.classId)+'</span><span>Akses sampai '+esc(toDate(x.endAt)?toDate(x.endAt).toLocaleString('id-ID'):'-')+'</span><button class="btn gray small" id="fullBtn">Fullscreen</button></div><div class="exam-warning"><b>Mode ujian aktif.</b> '+esc(guardText)+'</div><div class="exam-frame-wrap"><iframe class="exam-frame" src="'+esc(u)+'" allow="fullscreen" referrerpolicy="no-referrer-when-downgrade"></iframe></div></div>';el('fullBtn').onclick=function(){var target=document.documentElement;if(target.requestFullscreen)target.requestFullscreen().catch(function(){});};el('finishExam').onclick=finishCurrentExam;startExamSessionHeartbeat();enableExamGuard();startExamTimer(x);
}
async function finishCurrentExam(){
 var x=state.currentExam;if(!x||examLockBusy)return;var confirmed=await pakkomConfirm('Pastikan jawaban sudah dikirim. Setelah ditandai selesai, ujian ini tidak dapat dikerjakan lagi. Lanjutkan?');if(!confirmed||state.currentExam!==x||examLockBusy||!el('finishExam'))return;
 if(!navigator.onLine)return pakkomAlert('Koneksi terputus. Sambungkan internet sebelum menandai ujian selesai.');
 examLockBusy=true;disableExamGuard();var b=el('finishExam');b.disabled=true;b.textContent='Menyimpan…';
 try{var ref=db.collection('examAttempts').doc(attemptId(x.id));await db.runTransaction(async tx=>{var at=await tx.get(ref);if(!at.exists)throw Error('Sesi ujian tidak ditemukan');if(at.data().status==='completed')return;if(at.data().status!=='in_progress')throw Error('Status sesi tidak valid');tx.update(ref,Object.assign({status:'completed',completedAt:firebase.firestore.FieldValue.serverTimestamp(),updatedAt:firebase.firestore.FieldValue.serverTimestamp()},internalSubmission(x)))});stopExamTimer();stopExamSessionHeartbeat();saveActiveExam('');clearExamWarningCount(x.id);state.currentExam=null;await pakkomAlert('Status ujian sudah selesai dan terkunci.');await studentDashboard()}catch(e){if(state.currentExam===x){enableExamGuard();b.disabled=false;b.textContent='Sudah Selesai Mengerjakan';}await pakkomAlert('Status selesai gagal disimpan: '+(e.code||e.message))}finally{examLockBusy=false;if(state.currentExam===x&&toDate(x.endAt)&&nowMs()>=toDate(x.endAt).getTime())closeExpiredExam(x)}
}
async function studentLogout(){disableExamGuard();stopExamTimer();stopExamSessionHeartbeat();clearSession();if(auth.currentUser&&!auth.currentUser.isAnonymous)await auth.signOut();home();}

function adminLogin(){app.innerHTML='<div class="login card"><h1>Login Admin</h1><label>Email</label><input id="aemail" class="input" type="email"><label>Password</label><input id="apass" class="input" type="password"><button class="btn block" id="doAdmin">Masuk</button><button class="btn gray block" id="bkAdmin" style="margin-top:8px">Kembali</button><div id="adminMsg"></div></div>';el('doAdmin').onclick=doAdminLogin;el('bkAdmin').onclick=home;}
async function doAdminLogin(){var email=el('aemail').value.trim(),p=el('apass').value;if(!email||!p){msg('adminMsg','Email dan password wajib.');return;}msg('adminMsg','Memeriksa admin…','info');try{if(auth.currentUser)await auth.signOut();await auth.signInWithEmailAndPassword(email,p);if(!(await isAdmin())){await auth.signOut();await ensureAnon();msg('adminMsg','Akun ini bukan admin aktif.');return;}admin();}catch(e){try{await ensureAnon();}catch(_){}msg('adminMsg','Login admin gagal: '+(e.code||e.message));}}
async function admin(){
 if(!(await isAdmin())){adminLogin();return;}
 await loadBranding();
 var counts={classes:0,students:0,exams:0},examList=[],attempts=[],dashboardError=false;
 try{
  var r=await Promise.all([
   db.collection('classes').get(),
   db.collection('students').get(),
   db.collection('examPublic').get(),
   db.collection('examAttempts').get()
  ]);
  counts={classes:r[0].size,students:r[1].size,exams:r[2].size};
  examList=sortExamsBySchedule(r[2].docs.map(function(d){return Object.assign({id:d.id},d.data());}));
  attempts=r[3].docs.map(function(d){return Object.assign({id:d.id},d.data());});
 }catch(e){console.warn(e);dashboardError=true;}
 var upcoming=examList.filter(function(x){
   if(x.archived===true||x.active===false)return false;
   var en=toDate(x.endAt);
   return !en||en.getTime()>=nowMs();
  }).slice(0,4);
 var violations=attempts.filter(function(a){return a.completionReason==='left_exam_twice'||a.autoCompleted===true;}).length;
 var upcomingHtml=upcoming.length?upcoming.map(function(x,i){
   var dt=toDate(x.startAt),day=dt?String(dt.getDate()).padStart(2,'0'):'--',mon=dt?dt.toLocaleDateString('id-ID',{month:'short'}).replace('.','').toUpperCase():'';
   var cls='';
   return '<button class="dash-exam-row" data-exam-open="1"><span class="dash-date '+cls+'"><b>'+esc(day)+'</b><small>'+esc(mon)+'</small></span><span class="dash-exam-copy"><b>'+esc(x.name||'Ujian')+' • '+esc(x.subject||'')+'</b><small>'+esc(dt?dt.toLocaleDateString('id-ID',{weekday:'short',day:'numeric',month:'short',year:'numeric'}):'Jadwal belum diatur')+' · '+esc(timeOnly(x.startAt))+'–'+esc((dateKey(x.startAt)!==dateKey(x.endAt)?dateInfo(x.endAt).short+' ':'')+timeOnly(x.endAt))+'</small></span><span class="dash-chevron">›</span></button>';
 }).join(''):'<div class="empty compact">Belum ada jadwal ujian.</div>';

 var body=`<main class="wrap v21-dashboard"><h1>Beranda</h1><p class="muted">Ringkasan pengelolaan sekolah</p>${dashboardError?'<section class="card" role="alert">Data ringkasan gagal dimuat. <button class="btn gray small" id="dashRetry">Muat ulang</button></section>':''}<div class="v21-stats">${[['Siswa',counts.students,'students'],['Kelas',counts.classes,'classes'],['Ujian aktif',examList.filter(x=>x.active!==false&&!x.archived&&toDate(x.startAt)&&toDate(x.endAt)&&toDate(x.startAt).getTime()<=nowMs()&&toDate(x.endAt).getTime()>=nowMs()).length,'exam'],['Pelanggaran',violations,'monitor']].map(x=>`<div class="v21-stat">${uiIcon(x[2])}<strong>${dashboardError?'—':x[1]}</strong><span>${x[0]}</span></div>`).join('')}</div><h2>Akses cepat</h2><div class="v21-links" id="v21Quick"></div><section class="card"><h2>Jadwal ujian</h2>${dashboardError?'<p class="muted">Jadwal belum dapat dimuat.</p>':upcomingHtml}</section></main>`;
 top(brandName()+' — Admin',body,adminLogout,'Keluar');
 if(el('dashRetry'))el('dashRetry').onclick=admin;
 v21Links(el('v21Quick'),[['Buat ujian internal','exam',()=>location.href='builder.html'],['Kelola ujian','exam',examsAdmin],['Pantau ujian','monitor',examControlCenter],['Nilai ujian','result',scoresAdmin]]);
 app.querySelectorAll('[data-exam-open]').forEach(b=>b.onclick=examsAdmin);
 v21Nav('home');
}
function v21Links(node,items){node.innerHTML=items.map(x=>`<button type="button" class="v21-link">${uiIcon(x[1])}<span>${esc(x[0])}${x[3]?`<small class="v25-link-desc">${esc(x[3])}</small>`:''}</span><span aria-hidden="true">›</span></button>`).join('');Array.from(node.children).forEach((b,i)=>b.onclick=async()=>{try{await items[i][2]()}catch(e){await pakkomAlert('Menu gagal dibuka: '+(e.message||e))}});}
function v21Nav(active){const items=[['home','Beranda','calendar',admin],['library','Library','result',()=>location.href='builder.html?view=library'],['exam','Ujian','exam',()=>v21Hub('exam')],['grade','Penilaian','monitor',()=>v21Hub('grade')],['more','Lainnya','settings',()=>v21Hub('more')]];const nav=document.createElement('nav');nav.className='v21-nav';nav.setAttribute('aria-label','Navigasi admin');nav.innerHTML=items.map(x=>`<button class="${x[0]===active?'active':''}" ${x[0]===active?'aria-current="page"':''}>${uiIcon(x[2])}<span>${x[1]}</span></button>`).join('');app.appendChild(nav);Array.from(nav.children).forEach((b,i)=>b.onclick=items[i][3]);}
async function v21Hub(key){if(!(await isAdmin()))return adminLogin();const groups={exam:['Ujian',[['Kelola ujian','exam',examsAdmin,'Jadwal, paket dan ujian eksternal'],['Kode Akses APK','exam',apkCodesAdmin,'Buat dan nonaktifkan kode akses'],['Exam Studio','exam',()=>location.href='builder.html','Susun soal ujian internal'],['Monitoring ujian','monitor',examControlCenter,'Pantau status peserta'],['Hasil pengerjaan','result',examResultsAdmin,'Riwayat dan status ujian']]],grade:['Penilaian',[['Nilai ujian','exam',scoresAdmin,'Input dan publikasi nilai'],['Rekap tugas & catatan','result',recapAdmin,'Penilaian tugas dan catatan'],['Teacher Workspace','result',twHome,'Kehadiran dan buku nilai']]],student:['Siswa',[['Kelola siswa & import','students',studentsAdmin],['Kelola kelas','classes',classesAdmin]]],more:['Lainnya',[['Kelola siswa & import','students',studentsAdmin],['Kelola kelas','classes',classesAdmin],['Identitas ujian siswa','students',studentIdentityManager],['Identitas sekolah','settings',brandingAdmin],['Keluar','settings',adminLogout]]]};const g=groups[key];top(g[0],`<main class="wrap"><h1>${g[0]}</h1><div class="v21-links" id="v21HubLinks"></div></main>`,admin,'Beranda');v21Links(el('v21HubLinks'),g[1]);v21Nav(key);}
// V20.2: admin-only assignment and notebook records.
async function recapAdmin(){
 if(!(await isAdmin()))return adminLogin();
 try{
 var col=db.collection('taskRecaps'), docs=(await col.get()).docs.map(d=>({id:d.id,...d.data()}));
 docs=docs.filter(r=>!r.parentId); docs.sort((a,b)=>String(a.title).localeCompare(String(b.title),'id'));
 top('Rekap Tugas & Catatan','<main class="wrap"><section class="card"><button class="btn green" id="rcNew">+ Buat Perekapan</button><div id="rcList"></div></section></main>',admin,'Dashboard');
 el('rcList').innerHTML=docs.map((r,i)=>`<div class="rc-item"><b>${esc(r.title)}</b><p class="muted">${esc((r.classIds||[r.classId]).join(", "))}</p><button class="btn small" data-rc="${i}">Isi / lihat nilai</button> <button class="btn gray small" data-edit="${i}">Pengaturan</button> <button class="btn gray small" data-copy="${i}">Duplikat</button> <button class="btn red small" data-del="${i}">Hapus</button></div>`).join('')||'<p class="muted">Belum ada perekapan.</p>';
 el('rcNew').onclick=()=>recapEdit(null);
 app.querySelectorAll('[data-rc]').forEach(b=>b.onclick=()=>recapClasses(docs[+b.dataset.rc]));
 app.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>recapEdit(docs[+b.dataset.edit]));
 app.querySelectorAll('[data-copy]').forEach(b=>b.onclick=()=>{let r=JSON.parse(JSON.stringify(docs[+b.dataset.copy]));delete r.id;r.title+=' (Salinan)';r.rows=[];recapEdit(r)});
 app.querySelectorAll('[data-del]').forEach(b=>b.onclick=async()=>{let r=docs[+b.dataset.del];if(!await pakkomConfirm('Hapus perekapan '+r.title+'?'))return;try{const children=await col.where("parentId","==",r.id).get();const batch=db.batch();children.docs.forEach(d=>batch.delete(d.ref));batch.delete(col.doc(r.id));await batch.commit();recapAdmin()}catch(e){pakkomAlert(e.message)}});
 }catch(e){pakkomAlert('Rekap gagal dimuat: '+e.message)}
}
// Firestore does not accept arrays nested directly inside arrays.
function recapDecodeValues(v){
 if(Array.isArray(v))return v.map(a=>a.slice());
 return [v.task,v.note].map(a=>a.slice());
}
function recapEncodeValues(v){return {task:v[0].slice(),note:v[1].slice()};}
async function recapEdit(original, filling=false, parent=null){
 if(!(await isAdmin()))return adminLogin();
 try{
 const students=(await db.collection('students').get()).docs.map(d=>({id:d.id,...d.data()})).filter(s=>s.active===true&&s.approved===true);
 const classes=[...new Set(students.map(s=>s.classId).filter(Boolean))].sort();
 const r=original?JSON.parse(JSON.stringify(original)):{title:'',classId:classes[0]||'',weights:[50,50],values:[[100,80,60],[100,80,60]],rows:[]};
 r.classIds=r.classIds||[r.classId].filter(Boolean); r.values=recapDecodeValues(r.values);
 const ref=r.id?db.collection('taskRecaps').doc(r.id):db.collection('taskRecaps').doc();
 let dirty=false,busy=false;
 const labels=['Lengkap','Sedang','Kurang'], codes=['L','S','K'];
 function roster(){r.rows=students.filter(s=>s.classId===r.classId).sort((a,b)=>String(a.name).localeCompare(String(b.name),'id')).map(s=>({id:s.id,nis:String(s.nis||''),name:s.name||'',task:'',note:''}));}
 if(filling&&!r.id)roster();
 function score(v,j){return codes.includes(v)?r.values[j][codes.indexOf(v)]:null}
 function total(x){let a=score(x.task,0),b=score(x.note,1);return (r.weights[0]>0&&a===null)||(r.weights[1]>0&&b===null)?null:Math.round((a*r.weights[0]+b*r.weights[1]))/100}
 function valid(){return r.title.trim()&&(filling?r.classId:r.classIds.length)&&r.weights.every(v=>Number.isFinite(v)&&v>=0&&v<=100)&&Math.abs(r.weights[0]+r.weights[1]-100)<1e-8&&r.values.flat().every(v=>Number.isFinite(v)&&v>=0&&v<=100)}
 function read(){if(filling)return;r.title=el('rcTitle').value.trim();r.weights=[0,1].map(j=>el('rcW'+j).value===''?NaN:Number(el('rcW'+j).value));r.values=[0,1].map(j=>codes.map((c,i)=>el('rcV'+j+i).value===''?NaN:Number(el('rcV'+j+i).value)));}
 function mark(){dirty=true;el('rcStatus').textContent='Belum disimpan';}
 let mode='list',focusIndex=0; const draftKey='pakkom-ledger:'+ (parent?.id||'')+':'+r.classId+':'+(firebase.auth().currentUser?.uid||'');
 try{mode=localStorage.getItem('pakkom-ledger-mode')||'list';if(!['list','focus','matrix'].includes(mode))mode='list';if(filling){const d=JSON.parse(localStorage.getItem(draftKey)||'null');if(d&&Array.isArray(d.rows)&&d.base===JSON.stringify(r.rows)&&confirm('Pulihkan draft penilaian lokal?')){r.rows=d.rows;dirty=true;}}}catch(e){}
 const baseRows=JSON.stringify(original?.rows||r.rows);
 function saveDraft(){try{localStorage.setItem(draftKey,JSON.stringify({base:baseRows,rows:r.rows}));}catch(e){}}
 function change(i,k,c){if(busy)return;const x=r.rows[i];x[k]=c;mark();saveDraft();}
 function drawRows(){if(!filling)return;const q=el('rcSearch').value.toLowerCase();const only=el('rcOnly').checked;const indices=r.rows.map((x,i)=>i).filter(i=>(!only||total(r.rows[i])===null)&&String(r.rows[i].name).toLowerCase().includes(q));
 const cell=(x,k,i)=>`<button type="button" class="ledger-cell rc-${x[k]||'empty'}" data-cycle="${i}" data-key="${k}" aria-label="${esc(x.name)} ${k==='task'?'Tugas':'Catatan'}: ${x[k]||'belum dinilai'}">${x[k]||'–'}</button>`;
 const rating=(x,k,i)=>`<div class="ledger-rating">${codes.map((c,z)=>`<button type="button" data-rate="${i}" data-key="${k}" data-code="${c}" aria-pressed="${x[k]===c}" class="${x[k]===c?'rc-'+c:''}">${labels[z]}</button>`).join('')}</div>`;
 let html='';if(mode==='list'){html='<div class="ledger-line ledger-head"><span>Siswa</span><span>Tugas</span><span>Catatan</span><span>Nilai</span></div>'+indices.map(i=>{const x=r.rows[i];return `<div class="ledger-line"><span>${i+1}. ${esc(x.name)}</span>${cell(x,'task',i)}${cell(x,'note',i)}<b>${total(x)??'–'}</b></div>`}).join('');}
 else if(mode==='matrix'){html='<div class="ledger-matrix">'+indices.map(i=>{const x=r.rows[i];return `<button type="button" data-open="${i}"><span>No. ${i+1} · ${total(x)??'–'}</span><span class="ledger-pair"><span class="rc-${x.task||'empty'}">${x.task||'–'}</span><span class="rc-${x.note||'empty'}">${x.note||'–'}</span></span><small>${esc(x.name)}</small></button>`}).join('')+'</div>';}
 else if(indices.length){if(!indices.includes(focusIndex))focusIndex=indices[0];const i=focusIndex,x=r.rows[i],pos=indices.indexOf(i);html=`<div class="ledger-focus"><small>${i+1} / ${r.rows.length}</small><h2>${esc(x.name)}</h2><p>Nilai: ${total(x)??'–'}</p><b>Tugas</b>${rating(x,'task',i)}<b>Catatan</b>${rating(x,'note',i)}<div class="ledger-prev"><button data-open="${indices[pos-1]??i}" ${pos===0?'disabled':''}>‹ Sebelumnya</button><button data-open="${indices[pos+1]??i}" ${pos===indices.length-1?'disabled':''}>Berikutnya ›</button></div></div>`;}
 el('rcRows').innerHTML=indices.length?html:'<p class="muted">Tidak ada siswa pada filter ini.</p>';const n=r.rows.filter(x=>total(x)!==null).length;el('rcProgress').textContent=n+'/'+r.rows.length+' dinilai';el('rcBar').value=n;
 app.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===mode)));
 app.querySelectorAll('[data-cycle]').forEach(b=>b.onclick=()=>{const i=+b.dataset.cycle,k=b.dataset.key;change(i,k,({'':'L',L:'S',S:'K',K:''})[r.rows[i][k]]||'');drawRows()});
 app.querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>{focusIndex=+b.dataset.open;mode='focus';drawRows()});
 app.querySelectorAll('[data-rate]').forEach(b=>b.onclick=()=>{if(busy)return;const i=+b.dataset.rate,k=b.dataset.key,x=r.rows[i],was=total(x)!==null;change(i,k,x[k]===b.dataset.code?'':b.dataset.code);if(!was&&total(x)!==null){const next=indices[indices.indexOf(i)+1];if(next!==undefined)focusIndex=next;}drawRows()});}
 function render(){const settings=`<section class="card"><h2>Pengaturan perekapan</h2><label>Nama perekapan<input class="input" id="rcTitle" value="${esc(r.title)}"></label><label>Kelas (${r.classIds.length} dipilih)</label><div class="rc-class-grid">${[...new Set([...classes,...r.classIds])].sort().map(c=>`<label><input type="checkbox" data-class="${esc(c)}" ${r.classIds.includes(c)?'checked':''} ${original?.id&&r.classIds.includes(c)?'disabled':''}> ${esc(c)}</label>`).join('')}</div><p class="muted">Kelas yang sudah disimpan tidak dapat dilepas agar nilai tetap aman.</p><div class="rc-grid">${['Tugas','Catatan'].map((k,j)=>`<div><b>${k}</b><label>Bobot (%)<input class="input" type="number" min="0" max="100" id="rcW${j}" value="${r.weights[j]}"></label>${labels.map((l,i)=>`<label>${l}<input class="input" type="number" min="0" max="100" id="rcV${j}${i}" value="${r.values[j][i]}"></label>`).join('')}</div>`).join('')}</div><p id="rcValid"></p></section>`;
 const assessment=`<section class="card v21-assessment ledger"><div class="ledger-title"><div><h2>${esc(r.title)}</h2><small>Kelas ${esc(r.classId)} · Tugas ${r.weights[0]}% · Catatan ${r.weights[1]}%</small></div><details><summary aria-label="Opsi penilaian">⋮</summary><button id="rcAllT">Semua tugas L</button><button id="rcAllN">Semua catatan L</button></details></div><div class="ledger-progress"><span id="rcProgress"></span><progress id="rcBar" max="${r.rows.length||1}" value="0"></progress></div><div class="ledger-modes"><button data-mode="list">Daftar</button><button data-mode="focus">Fokus</button><button data-mode="matrix">Matriks</button></div><div class="ledger-search"><input id="rcSearch" class="input" placeholder="Cari siswa"><label><input type="checkbox" id="rcOnly"> Belum dinilai</label></div><div id="rcRows"></div><p class="ledger-legend">L · Lengkap　 S · Sedang　 K · Kurang</p></section>`;
 top(filling?'Pengisian Penilaian':'Pengaturan Perekapan',`<main class="wrap rc-wrap">${filling?assessment:settings}<div class="v21-save"><p id="rcStatus" role="status">Siap</p><div class="actions"><button class="btn" id="rcSave">${filling?'Simpan Penilaian':'Simpan Perekapan'}</button>${filling?'<button class="btn gray" id="rcExcel">Excel</button>':''}</div></div></main>`,async()=>{if(busy)return;if(!dirty||await pakkomConfirm('Keluar? Draft penilaian lokal tetap tersimpan jika tersedia.'))(parent?recapClasses(parent):recapAdmin())},'Kembali');
 function refresh(){if(filling)drawRows();else el('rcValid').textContent=valid()?'Pengaturan valid':'Isi nama, kelas, nilai 0–100 dan total bobot 100%.';}
 if(filling){if(dirty)el('rcStatus').textContent='Draft dipulihkan';app.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{mode=b.dataset.mode;try{localStorage.setItem('pakkom-ledger-mode',mode)}catch(e){}drawRows()});el('rcSearch').oninput=drawRows;el('rcOnly').onchange=drawRows;['T','N'].forEach((k,j)=>el('rcAll'+k).onclick=async()=>{if(!busy&&await pakkomConfirm('Ubah semua kategori '+(j?'catatan':'tugas')+' menjadi Lengkap?')){r.rows.forEach(x=>x[j?'note':'task']='L');mark();saveDraft();drawRows()}});}else{app.querySelectorAll('#rcTitle,[id^=rcW],[id^=rcV]').forEach(x=>{if(x.tagName==='INPUT')x.oninput=()=>{read();mark();refresh()}});app.querySelectorAll('[data-class]').forEach(x=>x.onchange=()=>{r.classIds=x.checked?[...new Set([...r.classIds,x.dataset.class])]:r.classIds.filter(c=>c!==x.dataset.class);mark();refresh()});}
 el('rcSave').onclick=async()=>{read();if(!valid()||busy)return pakkomAlert('Periksa pengaturan terlebih dahulu.');busy=true;el('rcSave').disabled=true;const snapshot=JSON.stringify(r);try{const data=JSON.parse(snapshot);delete data.id;data.values=recapEncodeValues(data.values);if(filling){await ref.set({parentId:parent.id,classId:r.classId,rows:data.rows,updatedAt:firebase.firestore.FieldValue.serverTimestamp()});}else{data.classId=data.classIds[0];if(!original?.id)data.rows=[];await ref.set({...data,updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});}dirty=JSON.stringify(r)!==snapshot;if(filling&&!dirty){try{localStorage.removeItem(draftKey)}catch(e){}}r.id=ref.id;if(!dirty){await (parent?recapClasses(parent):recapAdmin());return;}el('rcStatus').textContent='Ada perubahan belum disimpan';if(el('rcClass'))el('rcClass').disabled=true;}catch(e){el('rcStatus').textContent='Gagal menyimpan: '+e.message}finally{busy=false;if(el('rcSave'))el('rcSave').disabled=false}};
 if(filling) el('rcExcel').onclick=()=>{read();if(!valid())return pakkomAlert('Pengaturan belum valid.');if(typeof XLSX==='undefined')return pakkomAlert('Excel belum dimuat.');let rows=[['Nama perekapan',r.title],['Kelas',r.classId],['Bobot tugas',r.weights[0]],['Bobot catatan',r.weights[1]],['Kategori','Nilai tugas','Nilai catatan'],...labels.map((l,i)=>[l,r.values[0][i],r.values[1][i]]),[],['NIS','Nama','Kategori tugas','Nilai tugas','Kategori catatan','Nilai catatan','Nilai akhir'],...r.rows.map(x=>[x.nis,x.name,x.task,score(x.task,0),x.note,score(x.note,1),total(x)])];let w=XLSX.utils.book_new();XLSX.utils.book_append_sheet(w,XLSX.utils.aoa_to_sheet(rows),'Rekap');XLSX.writeFile(w,'Rekap-'+r.classId+'.xlsx')};refresh();}
 render();
 }catch(e){pakkomAlert('Gagal membuka perekapan: '+e.message)}
}
async function recapClasses(r){
 if(!(await isAdmin()))return adminLogin();
 try{const col=db.collection('taskRecaps');const fresh=await col.doc(r.id).get();if(!fresh.exists)return recapAdmin();r={...fresh.data(),id:fresh.id};const ids=r.classIds||[r.classId];const children=(await col.where('parentId','==',r.id).get()).docs.map(d=>({...d.data(),id:d.id}));const students=(await db.collection('students').get()).docs.map(d=>({id:d.id,...d.data()})).filter(s=>s.active===true&&s.approved===true);const vals=recapDecodeValues(r.values);const codes=['L','S','K'];const score=(x,j)=>codes.includes(x)?vals[j][codes.indexOf(x)]:null;const total=x=>{const a=score(x.task,0),b=score(x.note,1);return (r.weights[0]>0&&a===null)||(r.weights[1]>0&&b===null)?null:Math.round(a*r.weights[0]+b*r.weights[1])/100};const records=ids.map(c=>{const child=children.find(x=>x.classId===c);const rows=child?child.rows:(c===r.classId&&r.rows?.length?r.rows:students.filter(s=>s.classId===c).sort((a,b)=>String(a.name).localeCompare(String(b.name),'id')).map(s=>({id:s.id,nis:String(s.nis||''),name:s.name||'',task:'',note:''})));return {classId:c,rows,id:child?.id||r.id+'__class__'+encodeURIComponent(c)}});
 top('Pilih Kelas',`<main class="wrap"><section class="card"><h2>${esc(r.title)}</h2><p>${ids.length} kelas · Tugas ${r.weights[0]}% · Catatan ${r.weights[1]}%</p>${records.map((x,i)=>`<div class="rc-item"><b>Kelas ${esc(x.classId)}</b><p>${x.rows.filter(y=>total(y)!==null).length}/${x.rows.length} siswa dinilai</p><button class="btn small" data-fill="${i}">Isi / lihat nilai</button></div>`).join('')}<button class="btn" id="rcExportAll">Excel semua kelas</button></section></main>`,recapAdmin,'Kembali');
 app.querySelectorAll('[data-fill]').forEach(b=>b.onclick=()=>recapEdit({...r,...records[+b.dataset.fill]},true,r));
 el('rcExportAll').onclick=()=>{if(typeof XLSX==='undefined')return pakkomAlert('Excel belum dimuat.');const w=XLSX.utils.book_new();records.forEach((x,i)=>{const rows=[['Nama perekapan',r.title],['Kelas',x.classId],['Bobot tugas',r.weights[0]],['Bobot catatan',r.weights[1]],['NIS','Nama','Kategori tugas','Nilai tugas','Kategori catatan','Nilai catatan','Nilai akhir'],...x.rows.map(y=>[y.nis,y.name,y.task,score(y.task,0),y.note,score(y.note,1),total(y)])];XLSX.utils.book_append_sheet(w,XLSX.utils.aoa_to_sheet(rows),'Kelas '+(i+1)+' '+String(x.classId).replace(/[\\/?*\[\]:]/g,'').slice(0,18))});XLSX.writeFile(w,'Rekap-semua-kelas.xlsx')};
 }catch(e){pakkomAlert('Gagal membuka kelas: '+e.message)}
}
function openAdminQuickMenu(){
 var d=document.createElement('div');d.className='mobile-sheet-backdrop';d.innerHTML='<div class="mobile-sheet admin-nav-sheet"><div class="sheet-handle"></div><div class="sheet-title-row"><div><h2>Menu Admin</h2><p class="muted">Pilih menu pengelolaan.</p></div><button class="sheet-close" aria-label="Tutup">×</button></div><button data-go="class">'+uiIcon('classes')+'<span><b>Kelas</b><small>Data dan password kelas</small></span><span>›</span></button><button data-go="student">'+uiIcon('students')+'<span><b>Siswa</b><small>Akun, import, approval</small></span><span>›</span></button><button data-go="exam">'+uiIcon('exam')+'<span><b>Ujian</b><small>Jadwal dan pengaturan</small></span><span>›</span></button><button data-go="monitor">'+uiIcon('monitor')+'<span><b>Control Center</b><small>Monitoring real-time</small></span><span>›</span></button><button data-go="result">'+uiIcon('result')+'<span><b>Hasil Ujian</b><small>Riwayat pengerjaan</small></span><span>›</span></button><button data-go="recap"><span>▤</span><span><b>Rekap Tugas &amp; Catatan</b><small>Penilaian kategori</small></span><span>›</span></button><button data-go="scores">'+uiIcon('exam')+'<span><b>Kelola Nilai</b><small>Input, import & publikasi</small></span><span>›</span></button><button data-go="questions">'+uiIcon('result')+'<span><b>Bank Soal</b><small>Buat soal & gambar</small></span><span>›</span></button><button data-go="builder">'+uiIcon('exam')+'<span><b>Buat Ujian Internal</b><small>Susun & terbitkan soal</small></span><span>›</span></button><button data-go="brand">'+uiIcon('settings')+'<span><b>Identitas</b><small>Logo dan nama sekolah</small></span><span>›</span></button><button class="sheet-logout" data-go="logout">Keluar</button></div>';
 document.body.appendChild(d);
 function close(){d.remove();}
 d.onclick=function(e){if(e.target===d)close();};d.querySelector('.sheet-close').onclick=close;
 var go={class:classesAdmin,student:studentsAdmin,exam:examsAdmin,monitor:examControlCenter,result:examResultsAdmin,scores:scoresAdmin,recap:recapAdmin,questions:questionBankAdmin,builder:function(){location.href='builder.html';},brand:brandingAdmin,logout:adminLogout};
 d.querySelectorAll('[data-go]').forEach(function(b){b.onclick=function(){var fn=go[b.dataset.go];close();if(fn)fn();};});
}
async function adminLogout(){clearSession();try{await auth.signOut();await ensureAnon();}catch(e){}renderHome('');}

async function brandingAdmin(){if(!(await isAdmin()))return adminLogin();await loadBranding();top('Identitas & Logo','<div class="wrap"><div class="card branding-admin-card"><div class="section-head"><div><h2>Identitas Aplikasi</h2><p class="muted">Semua kolom boleh dikosongkan. Logo dapat diganti kapan saja.</p></div></div><div class="branding-editor"><div class="branding-preview">'+(branding.logoDataUrl?'<img id="brandPreview" src="'+esc(branding.logoDataUrl)+'" alt="Logo">':'<div id="brandPreview" class="brand-placeholder">P</div>')+'</div><div class="branding-fields"><label>Nama Aplikasi</label><input id="brandAppName" class="input" value="'+esc(branding.appName==='PakKom Exambro'?'':branding.appName)+'" placeholder="PakKom Exambro"><label>Nama / Identitas Sekolah</label><input id="brandSchool" class="input" value="'+esc(branding.schoolName)+'" placeholder="Contoh: SMP Negeri ... (boleh kosong)"><label>Upload Logo</label><input id="brandLogoFile" class="input" type="file" accept="image/png,image/jpeg,image/webp"><div class="actions"><button class="btn green" id="saveBrand">Simpan Identitas</button><button class="btn red" id="removeLogo">Hapus Logo</button></div><div id="brandMsg"></div></div></div></div></div>',admin,'Admin');el('brandLogoFile').onchange=previewBrandLogo;el('saveBrand').onclick=saveBranding;el('removeLogo').onclick=removeBrandLogo;}
async function resizeLogo(file){return new Promise(function(resolve,reject){var r=new FileReader();r.onload=function(){var im=new Image();im.onload=function(){var max=256,scale=Math.min(1,max/Math.max(im.width,im.height)),w=Math.max(1,Math.round(im.width*scale)),h=Math.max(1,Math.round(im.height*scale)),c=document.createElement('canvas');c.width=w;c.height=h;c.getContext('2d').drawImage(im,0,0,w,h);resolve(c.toDataURL('image/png'));};im.onerror=reject;im.src=r.result;};r.onerror=reject;r.readAsDataURL(file);});}
async function previewBrandLogo(){var f=el('brandLogoFile').files[0];if(!f)return;try{var data=await resizeLogo(f),old=el('brandPreview');if(old){var img=document.createElement('img');img.id='brandPreview';img.src=data;img.alt='Logo';old.replaceWith(img);}el('brandLogoFile').dataset.preview=data;}catch(e){msg('brandMsg','Logo tidak dapat dibaca.');}}
async function saveBranding(){var appName=el('brandAppName').value.trim()||'PakKom Exambro',school=el('brandSchool').value.trim(),preview=el('brandLogoFile').dataset.preview||branding.logoDataUrl;try{await db.collection('settings').doc('branding').set({appName:appName,schoolName:school,logoDataUrl:preview,updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});await loadBranding();await pakkomAlert('Identitas aplikasi berhasil disimpan.');brandingAdmin();}catch(e){msg('brandMsg','Gagal menyimpan: '+(e.code||e.message));}}
async function removeBrandLogo(){var ok=await pakkomConfirm('Hapus logo dari aplikasi?');if(!ok)return;try{await db.collection('settings').doc('branding').set({logoDataUrl:'',updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});await loadBranding();brandingAdmin();}catch(e){pakkomAlert('Logo gagal dihapus: '+(e.code||e.message));}}

async function syncClassesFromExistingStudents(){
 if(!(await isAdmin()))return 0;
 var ss=await db.collection('students').get();
 var ids=[...new Set(ss.docs.map(function(d){return String((d.data()||{}).classId||'').trim().toUpperCase();}).filter(Boolean))].sort();
 var created=0;
 for(var i=0;i<ids.length;i++){
  try{if(await ensureClassExists(ids[i]))created++;}catch(e){console.warn('sync class '+ids[i],e);}
 }
 return created;
}


async function syncClassesFromStudents(){
  if(!(await isAdmin())) return 0;
  try{
    var s = await db.collection('students').get();
    var classIds = [...new Set(
      s.docs.map(function(d){
        return String((d.data().classId || '')).trim().toUpperCase();
      }).filter(Boolean)
    )];

    var created = 0;
    for(var i=0;i<classIds.length;i++){
      var id = classIds[i];
      var ref = db.collection('classes').doc(id);
      var d = await ref.get();

      if(!d.exists){
        await ref.set({
          name: id,
          passwordHash: await sha256('123456'),
          active: true,
          createdFrom: 'student-sync',
          createdAt: firebase.firestore.FieldValue.serverTimestamp()
        });
        await saveClassCredential(id, '123456');
        created++;
      }
    }
    return created;
  }catch(e){
    console.error('syncClassesFromStudents failed:', e);
    throw e;
  }
}

async function getClassCredential(id){
 try{
  var d=await db.collection('classCredentials').doc(id).get();
  return d.exists?String(d.data().password||''):'';
 }catch(e){
  console.error('classCredentials read failed',e);
  throw e;
 }
}
async function getStudentCredentials(){
 var map={};
 try{
  var s=await db.collection('studentCredentials').get();
  s.docs.forEach(function(d){map[d.id]=String(d.data().password||'');});
  return map;
 }catch(e){
  console.error('studentCredentials read failed',e);
  throw e;
 }
}
async function saveClassCredential(id,password){await db.collection('classCredentials').doc(id).set({password:String(password),updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});}
async function saveStudentCredential(id,password){await db.collection('studentCredentials').doc(id).set({password:String(password),updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});}
async function classesAdmin(){
 if(!(await isAdmin()))return adminLogin();
 try{
   await syncClassesFromStudents();
 }catch(e){
   console.error(e);
   return pakkomAlert('Kelola Kelas gagal dibuka: '+(e && e.message ? e.message : 'gagal sinkronisasi kelas.'));
 }
 var s=await db.collection('classes').get();
 var cred={};
 try{
  var credSnap=await db.collection('classCredentials').get();
  credSnap.docs.forEach(function(d){cred[d.id]=String(d.data().password||'');});
 }catch(e){
  return pakkomAlert('Password kelas tidak dapat dimuat. Pastikan Firestore Rules V18.0 sudah dipublish. '+(e.code||e.message));
 }
 var rows=s.docs.sort(function(a,b){return a.id.localeCompare(b.id);}).map(function(d){var x=d.data(),pw=cred[d.id]||'';return '<tr><td><b>'+esc(d.id)+'</b></td><td>'+esc(x.name||d.id)+'</td><td><span class="admin-password">'+(pw?esc(pw):'<span class="muted">Belum tersimpan</span>')+'</span></td><td>'+(x.active===false?'Nonaktif':'Aktif')+'</td><td><button class="btn gray small class-edit" data-id="'+esc(d.id)+'">Edit</button> <button class="btn small '+(x.active===false?'green':'orange')+' class-toggle" data-id="'+esc(d.id)+'" data-active="'+(x.active===false?'0':'1')+'">'+(x.active===false?'Aktifkan':'Nonaktifkan')+'</button></td></tr>';}).join('');
 top('Kelola Kelas','<div class="wrap"><div class="card"><h2>Tambah Kelas</h2><div class="grid"><input id="cid" class="input" placeholder="Kode kelas, contoh 7A"><input id="cname" class="input" placeholder="Nama kelas"><input id="cpass" class="input" value="123456" placeholder="Password kelas"></div><button class="btn green" id="saveClassBtn">Tambah Kelas</button></div><div class="card"><div class="notice"><b>Password kelas</b> hanya ditampilkan kepada admin. Kelas lama yang sebelumnya hanya menyimpan hash akan bertuliskan <b>Belum tersimpan</b>; klik Edit lalu tetapkan password baru agar dapat ditampilkan.</div><div class="table-wrap"><table><thead><tr><th>Kode</th><th>Nama</th><th>Password</th><th>Status</th><th>Aksi</th></tr></thead><tbody>'+rows+'</tbody></table></div></div></div>',admin,'Admin');
 el('saveClassBtn').onclick=saveClass;document.querySelectorAll('.class-edit').forEach(function(b){b.onclick=function(){editClass(this.dataset.id);};});document.querySelectorAll('.class-toggle').forEach(function(b){b.onclick=function(){toggleClass(this.dataset.id,this.dataset.active==='1');};});
}
async function saveClass(){var id=el('cid').value.trim().toUpperCase(),name=el('cname').value.trim(),p=el('cpass').value;if(!id||p.length<6){alert('Kode kelas dan password minimal 6 karakter wajib.');return;}await db.collection('classes').doc(id).set({name:name||id,passwordHash:await sha256(p),password:firebase.firestore.FieldValue.delete(),demoPassword:firebase.firestore.FieldValue.delete(),active:true,updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});await saveClassCredential(id,p);classesAdmin();}
async function editClass(id){
 var d=await db.collection('classes').doc(id).get();if(!d.exists)return pakkomAlert('Kelas tidak ditemukan.');var x=d.data(),current=await getClassCredential(id);
 top('Edit Kelas','<div class="wrap"><div class="card"><h2>'+esc(id)+'</h2><label>Nama Kelas</label><input id="editClassName" class="input" value="'+esc(x.name||id)+'"><label>Password Kelas</label><input id="editClassPass" class="input" type="text" value="'+esc(current)+'" placeholder="Masukkan password baru"><p class="muted">Password yang tersimpan dapat dilihat admin. Jika kosong karena kelas dibuat pada versi lama, masukkan password baru untuk menyimpannya.</p><div class="actions"><button class="btn green" id="saveClassEdit">Simpan</button><button class="btn gray" id="cancelClassEdit">Batal</button></div></div></div>',classesAdmin,'Kelola Kelas');
 el('cancelClassEdit').onclick=classesAdmin;el('saveClassEdit').onclick=async function(){var name=el('editClassName').value.trim()||id,p=el('editClassPass').value;if(p&&p.length<6)return pakkomAlert('Password minimal 6 karakter.');var data={name:name,updatedAt:firebase.firestore.FieldValue.serverTimestamp()};if(p){data.passwordHash=await sha256(p);data.password=firebase.firestore.FieldValue.delete();data.demoPassword=firebase.firestore.FieldValue.delete();}await db.collection('classes').doc(id).update(data);if(p)await saveClassCredential(id,p);await pakkomAlert('Kelas berhasil diperbarui.');classesAdmin();};
}
async function toggleClass(id,active){await db.collection('classes').doc(id).update({active:!active,updatedAt:firebase.firestore.FieldValue.serverTimestamp()});classesAdmin();}
async function ensureClassExists(id){
 id=String(id||'').trim().toUpperCase();if(!id)return false;
 var ref=db.collection('classes').doc(id),d=await ref.get();if(d.exists)return false;
 await ref.set({name:id,passwordHash:await sha256('123456'),active:true,createdFrom:'student-import',createdAt:firebase.firestore.FieldValue.serverTimestamp()});await saveClassCredential(id,'123456');return true;
}

async function studentsAdmin(){
 if(!(await isAdmin()))return adminLogin();
 var s=await db.collection('students').get();
 try{
  window.adminStudentPasswords=await getStudentCredentials();
 }catch(e){
  return pakkomAlert('Password siswa tidak dapat dimuat. Pastikan Firestore Rules V18.0 sudah dipublish. '+(e.code||e.message));
 }
 adminStudents=s.docs.map(function(d){return Object.assign({id:d.id},d.data());}).sort(function(a,b){return String(a.name||'').localeCompare(String(b.name||''));});var classes=[...new Set(adminStudents.map(function(x){return x.classId;}).filter(Boolean))].sort();top('Kelola Siswa','<div class="wrap"><div class="card"><h2>Tambah Manual</h2><div class="grid"><input id="anIS" class="input" placeholder="NIS"><input id="anName" class="input" placeholder="Nama"><input id="anClass" class="input" placeholder="Kelas"><input id="anPass" class="input" placeholder="Password (default 123456)"></div><button class="btn green" id="addManual">Tambah Siswa</button></div><div class="card"><h2>Upload Excel</h2><p class="muted">Kolom: NIS | Nama | Kelas | Password. Password siswa kosong = 123456. Kelas yang belum ada dibuat otomatis dengan password kelas 123456.</p><input id="excelFile" class="input" type="file" accept=".xlsx,.xls,.csv"><div class="actions"><button class="btn" id="importExcel">Upload Data</button><button class="btn gray" id="templateExcel">Download Template</button></div><div id="importMsg"></div></div><div class="card"><div class="grid"><input id="studentSearch" class="input" placeholder="Cari NIS/nama"><select id="studentFilter"><option value="">Semua kelas</option>'+classes.map(function(c){return '<option>'+esc(c)+'</option>';}).join('')+'</select></div><div class="bulk-bar"><span id="bulkCount">0 dipilih</span><div class="actions"><button class="btn green small" id="bulkApprove" disabled>Approve</button><button class="btn gray small" id="bulkActivate" disabled>Aktifkan</button><button class="btn orange small" id="bulkDeactivate" disabled>Nonaktifkan</button><button class="btn red small" id="bulkDelete" disabled>Hapus</button></div></div><div id="studentTable"></div></div></div>',admin,'Admin');el('addManual').onclick=addStudentManual;el('importExcel').onclick=importExcel;el('templateExcel').onclick=downloadTemplate;el('studentSearch').oninput=renderStudents;el('studentFilter').onchange=renderStudents;el('bulkApprove').onclick=function(){bulkStudents('approve');};el('bulkActivate').onclick=function(){bulkStudents('activate');};el('bulkDeactivate').onclick=function(){bulkStudents('deactivate');};el('bulkDelete').onclick=function(){bulkStudents('delete');};renderStudents();mountPermanentAccounts();}

function mountPermanentAccounts(){
 var host=el('studentFilter').closest('.card'),panel=document.createElement('div');panel.className='card';panel.innerHTML='<h3>Akun Permanen</h3><p class="muted">Pilih kelas pada filter. Akun yang sudah terhubung tidak dibuat ulang.</p><div class="actions"><button class="btn green" id="permanentActivate">Aktivasi akun kelas</button><button class="btn" id="permanentPrint">Cetak kartu kelas</button></div><p id="permanentStatus"></p>';host.prepend(panel);
 var busy=false;
 function rows(){var cls=el('studentFilter').value;if(!cls)throw Error('Pilih satu kelas terlebih dahulu.');return adminStudents.filter(x=>x.classId===cls).sort((a,b)=>Number(a.absen||a.noAbsen||999)-Number(b.absen||b.noAbsen||999)||String(a.name).localeCompare(String(b.name)));}
 async function run(fn){if(busy)return;busy=true;var buttons=panel.querySelectorAll('button');buttons.forEach(b=>b.disabled=true);try{if(!await isAdmin())throw Error('Akses admin diperlukan');await fn(rows());}catch(e){await pakkomAlert(e.message)}finally{busy=false;buttons.forEach(b=>b.disabled=false)}}
 el('permanentActivate').onclick=()=>run(async list=>{
 if(!await pakkomConfirm('Aktivasi akun permanen siswa aktif yang belum terhubung di kelas ini?'))return;
 var ids=await db.collection('studentIdentities').get({source:'server'}),mapped=new Set(ids.docs.map(d=>d.data().studentId)),all=await db.collection('students').get({source:'server'}),counts={};all.docs.forEach(d=>{var n=String(d.data().nis);counts[n]=(counts[n]||0)+1});
 var secondary=firebase.initializeApp(window.FIREBASE_CONFIG,'permanent-'+Date.now()),sa=secondary.auth(),ok=0,skip=0,failed=[];
 try{await sa.setPersistence(firebase.auth.Auth.Persistence.NONE);for(var st of list){
 if(mapped.has(st.id)||!st.active||!st.approved){skip++;continue}
 var nis=String(st.nis||'');if(!nis||counts[nis]!==1){failed.push(st.name+': NIS tidak unik');continue}
 var chars='ABCDEFGHJKMNPQRSTUVWXYZ',p=nis+Array.from(crypto.getRandomValues(new Uint32Array(2)),v=>chars[v%chars.length]).join('');if(p.length<6){failed.push(st.name+': NIS terlalu pendek untuk password minimal 6 karakter');continue}var email='student-'+Array.from(new TextEncoder().encode(nis)).map(b=>b.toString(16).padStart(2,'0')).join('')+'@students.pakkom.invalid',u=null;
 try{u=(await sa.createUserWithEmailAndPassword(email,p)).user;var batch=db.batch();batch.set(db.collection('studentIdentities').doc(u.uid),{studentId:st.id,active:true});batch.set(db.collection('studentCredentials').doc(st.id),{password:p,permanentUid:u.uid,updatedAt:firebase.firestore.FieldValue.serverTimestamp()});batch.update(db.collection('students').doc(st.id),{permanentAccount:true,passwordAdminVisible:true,passwordHash:firebase.firestore.FieldValue.delete(),password:firebase.firestore.FieldValue.delete()});await batch.commit();ok++;}
 catch(e){if(u){try{var check=await db.collection('studentIdentities').doc(u.uid).get({source:'server'});if(!check.exists)await u.delete();else failed.push(st.name+': periksa pengaitan '+u.uid);}catch(_){failed.push(st.name+': periksa UID '+u.uid);}}failed.push(st.name+': '+(e.code||e.message));}
 finally{await sa.signOut().catch(()=>{});}
 el('permanentStatus').textContent='Aktif: '+ok+' | Dilewati: '+skip+' | Kendala: '+failed.length;
 }}finally{await secondary.delete().catch(()=>{});}
 await pakkomAlert('Aktivasi berhasil: '+ok+'; dilewati: '+skip+'; kendala: '+failed.join('; '));await studentsAdmin();
 });
 el('permanentPrint').onclick=()=>run(async list=>{
 var pair=await Promise.all([db.collection('studentIdentities').get({source:'server'}),db.collection('studentCredentials').get({source:'server'})]),map=new Map(pair[0].docs.filter(d=>d.data().active).map(d=>[d.data().studentId,d.id])),cred=new Map(pair[1].docs.map(d=>[d.id,d.data()]));
 var missing=list.filter(x=>!x.active||!x.approved||!map.has(x.id)||!cred.get(x.id)||cred.get(x.id).permanentUid!==map.get(x.id)||!cred.get(x.id).password);
 if(!list.length||missing.length)throw Error('Kartu belum dapat dicetak. Akun/kredensial belum terverifikasi: '+missing.map(x=>x.name).join(', '));
 if(!window.jspdf)throw Error('Modul PDF belum tersedia. Muat ulang aplikasi.');
 var pdf=new window.jspdf.jsPDF({unit:'mm',format:'a4'}),cls=String(list[0].classId);
 list.forEach((st,i)=>{if(i&&i%8===0)pdf.addPage();var x=10+(i%2)*96,y=10+Math.floor((i%8)/2)*69;pdf.setDrawColor(67,56,160);pdf.roundedRect(x,y,94,66,2,2);pdf.setFillColor(49,46,129);pdf.rect(x,y,94,15,'F');pdf.setTextColor(255);pdf.setFontSize(9);pdf.text('PakKom Exambro',x+47,y+5,{align:'center'});pdf.setFontSize(11);pdf.text('KARTU PESERTA UJIAN',x+47,y+11,{align:'center'});pdf.setTextColor(30);pdf.setFontSize(11);pdf.text(pdf.splitTextToSize(String(st.name),86).slice(0,2),x+4,y+22);pdf.setFontSize(9);pdf.text('Kelas: '+cls,x+4,y+33);pdf.text('NIS: '+String(st.nis),x+4,y+41);pdf.setFontSize(12);pdf.text('Password: '+cred.get(st.id).password,x+4,y+49);pdf.setFontSize(7);pdf.text('Rahasiakan password. Hanya untuk pemilik kartu.',x+4,y+57);pdf.text('komarudingalasta.github.io/pakkom-exambro/',x+4,y+62);});pdf.save('Kartu_Ujian_'+cls.replace(/[^a-z0-9_-]/gi,'_')+'.pdf');
 });
}

function selectedStudentIds(){return Array.prototype.map.call(document.querySelectorAll('.student-check:checked'),function(c){return c.dataset.id;});}
function updateBulkBar(){var ids=selectedStudentIds(),c=el('bulkCount');if(c)c.textContent=ids.length+' dipilih';if(el('bulkApprove'))el('bulkApprove').disabled=!ids.length;if(el('bulkDelete'))el('bulkDelete').disabled=!ids.length;if(el('bulkActivate'))el('bulkActivate').disabled=!ids.length;if(el('bulkDeactivate'))el('bulkDeactivate').disabled=!ids.length;}
function renderStudents(){var q=(el('studentSearch')?el('studentSearch').value:'').toLowerCase().trim(),f=el('studentFilter')?el('studentFilter').value:'';var rows=adminStudents.filter(function(x){return (!f||x.classId===f)&&(!q||String(x.nis||'').toLowerCase().includes(q)||String(x.name||'').toLowerCase().includes(q));});el('studentTable').innerHTML='<p class="muted">'+rows.length+' siswa • '+rows.filter(function(x){return x.approved!==true;}).length+' menunggu approval</p><div class="table-wrap"><table class="table"><tr><th><input type="checkbox" id="checkAllStudents" aria-label="Pilih semua"></th><th>NIS</th><th>Nama</th><th>Kelas</th><th>Password</th><th>Approval</th><th>Status</th><th>Aksi</th></tr>'+rows.map(function(x){return '<tr><td><input type="checkbox" class="student-check" data-id="'+esc(x.id)+'"></td><td>'+esc(x.nis)+'</td><td>'+esc(x.name)+'</td><td>'+esc(x.classId)+'</td><td>'+(x.passwordAdminVisible===false?'<span class="muted">Diubah siswa</span>':((window.adminStudentPasswords||{})[x.id]?'<span class="admin-password">'+esc((window.adminStudentPasswords||{})[x.id])+'</span>':'<span class="muted">Belum tersimpan</span>'))+'</td><td>'+(x.approved===true?'<span class="pill green">Disetujui</span>':'<span class="pill orange">Menunggu</span>')+'</td><td>'+(x.active===true?'Aktif':'Nonaktif')+'</td><td><div class="actions">'+(x.approved!==true?'<button class="btn green small approve" data-id="'+esc(x.id)+'">Approve</button>':'')+'<button class="btn orange small toggle" data-id="'+esc(x.id)+'" data-active="'+(x.active===true?'1':'0')+'">'+(x.active===true?'Nonaktifkan':'Aktifkan')+'</button><button class="btn red small delete-student" data-id="'+esc(x.id)+'" data-name="'+esc(x.name||x.nis)+'">Hapus</button></div></td></tr>';}).join('')+'</table></div>';var all=el('checkAllStudents');if(all)all.onchange=function(){document.querySelectorAll('.student-check').forEach(function(c){c.checked=all.checked;});updateBulkBar();};document.querySelectorAll('.student-check').forEach(function(c){c.onchange=updateBulkBar;});document.querySelectorAll('.approve').forEach(function(b){b.onclick=function(){approveStudent(b.dataset.id);};});document.querySelectorAll('.toggle').forEach(function(b){b.onclick=function(){toggleStudent(b.dataset.id,b.dataset.active==='1');};});document.querySelectorAll('.delete-student').forEach(function(b){b.onclick=function(){deleteStudent(b.dataset.id,b.dataset.name);};});updateBulkBar();}
async function deleteStudent(id,name){var ok=await pakkomConfirm('Hapus akun siswa '+name+'? Data akun akan dihapus permanen.');if(!ok)return;try{await db.collection('students').doc(id).delete();try{await db.collection('studentCredentials').doc(id).delete();}catch(_e){}var aq=await db.collection('examAttempts').where('studentId','==',id).get();for(var i=0;i<aq.docs.length;i+=400){var batch=db.batch();aq.docs.slice(i,i+400).forEach(function(d){batch.delete(d.ref);});await batch.commit();}studentsAdmin();}catch(e){pakkomAlert('Siswa gagal dihapus: '+(e.code||e.message));}}
async function bulkStudents(action){var ids=selectedStudentIds();if(!ids.length)return;var label=action==='approve'?'approve':action==='activate'?'aktifkan':action==='deactivate'?'nonaktifkan':'hapus',ok=await pakkomConfirm(label.charAt(0).toUpperCase()+label.slice(1)+' '+ids.length+' siswa terpilih?');if(!ok)return;try{for(var i=0;i<ids.length;i+=400){var batch=db.batch();ids.slice(i,i+400).forEach(function(id){var ref=db.collection('students').doc(id);if(action==='approve')batch.update(ref,{approved:true,active:true,approvedAt:firebase.firestore.FieldValue.serverTimestamp()});else if(action==='activate')batch.update(ref,{active:true});else if(action==='deactivate')batch.update(ref,{active:false});else batch.delete(ref);});await batch.commit();}if(action==='delete'){for(var j=0;j<ids.length;j++){try{await db.collection('studentCredentials').doc(ids[j]).delete();}catch(_e){}var q=await db.collection('examAttempts').where('studentId','==',ids[j]).get();for(var k=0;k<q.docs.length;k+=400){var b2=db.batch();q.docs.slice(k,k+400).forEach(function(d){b2.delete(d.ref);});await b2.commit();}}}studentsAdmin();}catch(e){pakkomAlert('Aksi massal gagal: '+(e.code||e.message));}}
async function approveStudent(id){await db.collection('students').doc(id).update({approved:true,active:true,approvedAt:firebase.firestore.FieldValue.serverTimestamp()});studentsAdmin();}
async function addStudentManual(){var nis=el('anIS').value.trim(),name=el('anName').value.trim(),cls=el('anClass').value.trim().toUpperCase(),p=el('anPass').value||'123456';if(!nis||!name||!cls||p.length<6)return alert('NIS, nama, kelas dan password minimal 6 karakter wajib.');var q=await db.collection('students').where('nis','==',nis).limit(1).get();if(!q.empty)return alert('NIS sudah terdaftar.');await ensureClassExists(cls);var ref=db.collection('students').doc();await ref.set({nis:nis,name:name,classId:cls,passwordHash:await sha256(p),passwordAdminVisible:true,active:true,approved:true,registrationSource:'admin-manual',createdAt:firebase.firestore.FieldValue.serverTimestamp()});await saveStudentCredential(ref.id,p);studentsAdmin();}
async function resetStudent(id){var p=prompt('Password baru:','123456');if(p===null)return;if(p.length<6)return alert('Password minimal 6 karakter.');await db.collection('students').doc(id).update({passwordHash:await sha256(p),password:firebase.firestore.FieldValue.delete(),passwordAdminVisible:true,passwordUpdatedAt:firebase.firestore.FieldValue.serverTimestamp()});await saveStudentCredential(id,p);alert('Password diperbarui dan dapat dilihat admin.');studentsAdmin();}
async function toggleStudent(id,a){await db.collection('students').doc(id).update({active:!a});studentsAdmin();}
function downloadTemplate(){var ws=XLSX.utils.aoa_to_sheet([['NIS','Nama','Kelas','Password'],['10001','Contoh Siswa','7A','123456']]);var wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'Siswa');XLSX.writeFile(wb,'Template-Siswa-PakKom.xlsx');}
function normKey(s){return String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');}
function pick(r,names){var m={};Object.keys(r).forEach(function(k){m[normKey(k)]=r[k];});for(var i=0;i<names.length;i++){if(m[normKey(names[i])]!==undefined)return m[normKey(names[i])];}return '';}
function importExcel(){var file=el('excelFile').files[0];if(!file)return msg('importMsg','Pilih file Excel/CSV terlebih dahulu.');var rd=new FileReader();rd.onload=async function(ev){var rows;try{var wb=XLSX.read(ev.target.result,{type:'array'}),ws=wb.Sheets[wb.SheetNames[0]];rows=XLSX.utils.sheet_to_json(ws,{defval:'',raw:false});}catch(e){return msg('importMsg','File gagal dibaca: '+e.message);}try{await processRows(rows);}catch(e){var detail=(e&&e.code==='permission-denied')?'Izin Firestore menolak penambahan siswa. Pastikan Firestore Rules V16.1 sudah dipublish.':(e.code||e.message);msg('importMsg','Upload data siswa gagal: '+detail);}};rd.onerror=function(){msg('importMsg','File tidak dapat dibuka oleh browser.');};rd.readAsArrayBuffer(file);}
async function processRows(rows){var existing={};adminStudents.forEach(function(x){existing[String(x.nis||'').trim()]=1;});var seen={},valid=[],bad=0,dup=0;for(var i=0;i<rows.length;i++){var r=rows[i],nis=String(pick(r,['NIS','Nomor Induk Siswa','Nomor Induk'])||'').trim(),name=String(pick(r,['Nama','Nama Siswa','Nama Lengkap'])||'').trim(),cls=String(pick(r,['Kelas','Class','ClassId'])||'').trim().toUpperCase(),p=String(pick(r,['Password','Pass','Kata Sandi'])||'').trim()||'123456';if(!nis||!name||!cls||p.length<6){bad++;continue;}if(existing[nis]||seen[nis]){dup++;continue;}seen[nis]=1;valid.push({nis:nis,name:name,classId:cls,passwordHash:await sha256(p),_adminPassword:p,passwordAdminVisible:true,active:true,approved:true,registrationSource:'admin-import'});}if(!valid.length)return msg('importMsg','Tidak ada data baru. Duplikat: '+dup+', tidak valid: '+bad+'.');if(!confirm('Tambahkan '+valid.length+' siswa? Kelas yang belum ada akan dibuat otomatis dengan password 123456.'))return;msg('importMsg','Menyiapkan kelas dan mengunggah '+valid.length+' siswa…','info');var classIds=[...new Set(valid.map(function(x){return x.classId;}))];var newClasses=0;for(var ci=0;ci<classIds.length;ci++){if(await ensureClassExists(classIds[ci]))newClasses++;}for(var start=0;start<valid.length;start+=400){var batch=db.batch();valid.slice(start,start+400).forEach(function(x){var ref=db.collection('students').doc(),studentData=Object.assign({},x,{createdAt:firebase.firestore.FieldValue.serverTimestamp()});delete studentData._adminPassword;batch.set(ref,studentData);batch.set(db.collection('studentCredentials').doc(ref.id),{password:String(x._adminPassword),updatedAt:firebase.firestore.FieldValue.serverTimestamp()});});await batch.commit();}msg('importMsg','Selesai: '+valid.length+' siswa ditambahkan. Kelas baru: '+newClasses+' (password awal 123456). Duplikat: '+dup+', tidak valid: '+bad+'.','success');setTimeout(studentsAdmin,600);}

async function examControlCenter(){
 if(!(await isAdmin()))return adminLogin();stopRealtimeMonitor();await syncServerClock();
 var first;try{first=await Promise.all([db.collection('examPublic').get(),db.collection('students').get()]);}catch(e){await pakkomAlert('Monitoring gagal dimuat: '+(e.code||e.message));return;}
 window.__pakkomMonitorData={exams:first[0].docs.map(function(d){return Object.assign({id:d.id},d.data());}),students:first[1].docs.map(function(d){return Object.assign({id:d.id},d.data());}),attempts:[]};
 top('Exam Control Center','<div class="wrap"><div class="card control-head"><div class="section-head"><div><h2>Monitoring Ujian Real-time</h2><p class="muted">Status diperbarui otomatis. '+serverClockLabel()+' digunakan untuk menentukan jadwal.</p></div><span id="monitorLive" class="live-indicator" role="status">Memuat</span></div><div class="grid result-filter-grid"><select id="monitorExam"></select><select id="monitorClass"><option value="">Semua kelas</option></select></div><div id="monitorSummary"></div></div><div class="card"><div id="monitorTable"></div></div></div>',function(){stopRealtimeMonitor();admin();},'Admin');
 populateMonitorFilters();var unsub=null, generation=0;function subscribe(){if(unsub)unsub();var g=++generation,eid=el('monitorExam').value;window.__pakkomMonitorData.attempts=[];el('monitorLive').textContent='Memuat';el('monitorSummary').innerHTML='';el('monitorTable').textContent='Memuat status peserta…';if(!eid){el('monitorLive').textContent='Pilih ujian';return;}unsub=db.collection('examAttempts').where('examId','==',eid).onSnapshot({includeMetadataChanges:true},function(q){if(g!==generation||!el('monitorLive'))return;window.__pakkomMonitorData.attempts=q.docs.map(d=>Object.assign({id:d.id},d.data()));el('monitorLive').textContent=q.metadata.fromCache?'Data cache':'LIVE';renderMonitor()},function(e){if(g!==generation||!el('monitorLive'))return;el('monitorLive').textContent='Gagal sinkron';el('monitorSummary').innerHTML='';el('monitorTable').textContent='Status gagal dimuat. Buka ulang monitoring.';});}monitorUnsubs.push(()=>{generation++;if(unsub)unsub()});el('monitorExam').onchange=subscribe;el('monitorClass').onchange=()=>{if(el('monitorLive').textContent==='LIVE'||el('monitorLive').textContent==='Data cache')renderMonitor()};subscribe();
}
function populateMonitorFilters(preserve){
 var d=window.__pakkomMonitorData||{exams:[],students:[]},exSel=el('monitorExam'),clSel=el('monitorClass');if(!exSel||!clSel)return;
 var oldE=preserve?exSel.value:'',oldC=preserve?clSel.value:'';
 var exs=sortExamsBySchedule(d.exams).slice().reverse(),classes=[...new Set(d.students.map(function(x){return x.classId;}).filter(Boolean))].sort(function(a,b){return String(a).localeCompare(String(b),undefined,{numeric:true});});
 exSel.innerHTML='<option value="">Pilih ujian</option>'+exs.map(function(x){return '<option value="'+esc(x.id)+'">'+esc(x.name)+' — '+esc(dateInfo(x.startAt).short)+' '+esc(timeOnly(x.startAt))+'</option>';}).join('');
 clSel.innerHTML='<option value="">Semua kelas</option>'+classes.map(function(c){return '<option value="'+esc(c)+'">'+esc(c)+'</option>';}).join('');
 if(oldE&&d.exams.some(function(x){return x.id===oldE;}))exSel.value=oldE;else if(exs.length)exSel.value=exs[0].id;if(oldC)clSel.value=oldC;
 exSel.onchange=renderMonitor;clSel.onchange=renderMonitor;
}
function monitorRows(){
 var d=window.__pakkomMonitorData||{exams:[],students:[],attempts:[]},eid=el('monitorExam')?el('monitorExam').value:'',cls=el('monitorClass')?el('monitorClass').value:'';if(!eid)return [];
 var ex=d.exams.find(function(x){return String(x.id)===String(eid);});if(!ex)return [];
 var amap={};d.attempts.forEach(function(a){amap[String(a.studentId)+'__'+String(a.examId)]=a;});
 return d.students.filter(function(st){return st.approved===true&&st.active===true&&(!cls||String(st.classId)===cls)&&(!Array.isArray(ex.allowedClasses)||!ex.allowedClasses.length||ex.allowedClasses.indexOf(st.classId)>=0);}).map(function(st){var at=amap[String(st.id)+'__'+String(ex.id)]||null,ended=toDate(ex.endAt)&&nowMs()>toDate(ex.endAt).getTime(),status=at&&at.status==='completed'?'completed':at&&at.status==='in_progress'?'in_progress':ended?'missed':'not_started';return {student:st,exam:ex,attempt:at,status:status};}).sort(function(a,b){return String(a.student.classId||'').localeCompare(String(b.student.classId||''),undefined,{numeric:true})||String(a.student.name||'').localeCompare(String(b.student.name||''));});
}
function violationLogHtml(at){var logs=at&&Array.isArray(at.violationLog)?at.violationLog:[];if(!logs.length)return '<span class="muted">'+(at&&Number(at.violationCount)>0?esc(at.violationCount)+' pelanggaran (detail tidak tersedia)':'—')+'</span>';return '<details class="violation-log"><summary>'+logs.length+' catatan</summary>'+logs.map(function(v){var dt=v.at?new Date(v.at):null;return '<div><b>Peringatan '+esc(v.count||'')+'</b><span>'+(dt&&!isNaN(dt)?esc(dt.toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit',second:'2-digit'}).replace(/\\./g,':')):'-')+' • '+esc(v.label||v.type||'Pelanggaran')+'</span></div>';}).join('')+'</details>';}
function renderMonitor(){
 var rows=monitorRows();if(!el('monitorTable'))return;
 var counts={not_started:0,missed:0,in_progress:0,completed:0,violations:0};rows.forEach(function(r){counts[r.status]++;if(r.attempt&&(r.attempt.violationCount>0||r.attempt.completionReason==='left_exam_twice'))counts.violations++;});
 el('monitorSummary').innerHTML='<div class="result-stats result-stats-polish"><div class="stat-chip stat-wait"><b>'+counts.not_started+'</b><span>Belum Ujian</span></div><div class="stat-chip stat-live"><b>'+counts.in_progress+'</b><span>Sedang Mengerjakan</span></div><div class="stat-chip stat-done"><b>'+counts.completed+'</b><span>Selesai</span></div><div class="stat-chip stat-missed"><b>'+counts.missed+'</b><span>Tidak Ujian</span></div><div class="stat-chip stat-violation"><b>'+counts.violations+'</b><span>Ada Pelanggaran</span></div><div class="stat-chip stat-total"><b>'+rows.length+'</b><span>Peserta</span></div></div>';
 function sh(r){if(r.status==='in_progress')return '<span class="pill green">Sedang Mengerjakan</span>';if(r.status==='completed'){var v=r.attempt&&(r.attempt.completionReason==='left_exam_twice'||r.attempt.autoCompleted);return '<span class="pill '+(v?'red':'orange')+'">'+(v?'Selesai • Pelanggaran':r.attempt&&r.attempt.completionReason==='time_expired'?'Selesai • Waktu habis':'Selesai')+'</span>';}if(r.status==='missed')return '<span class="pill gray">Tidak Ujian</span>';return '<span class="pill gray">Belum Ujian</span>';}
 var table='<div class="table-wrap"><table class="table monitor-table"><tr><th>Kelas</th><th>NIS</th><th>Nama</th><th>Status</th><th>Mulai</th><th>Selesai</th><th>Pelanggaran</th><th>Aksi</th></tr>'+rows.map(function(r){var at=r.attempt;return '<tr><td>'+esc(r.student.classId||'-')+'</td><td>'+esc(r.student.nis||'-')+'</td><td><b>'+esc(r.student.name||'-')+'</b></td><td>'+sh(r)+'</td><td>'+esc(formatClock(at&&at.startedAt))+'</td><td>'+esc(formatClock(at&&at.completedAt))+'</td><td>'+violationLogHtml(at)+'</td><td>'+(at?'<button class="btn green small monitor-reset" data-id="'+esc(at.id)+'" data-name="'+esc(r.student.name||r.student.nis)+'">Izinkan Ulang</button>':'<span class="muted">—</span>')+'</td></tr>';}).join('')+'</table></div>';
 el('monitorTable').innerHTML=rows.length?table:'<div class="empty">Pilih ujian atau belum ada peserta.</div>';
 document.querySelectorAll('.monitor-reset').forEach(function(b){b.onclick=function(){resetExamAttempt(b.dataset.id,b.dataset.name,true);};});
}

async function examResultsAdmin(){
 if(!(await isAdmin()))return adminLogin();
 var data=await Promise.all([db.collection('examPublic').get(),db.collection('students').get(),db.collection('examAttempts').get()]);
 var exams=data[0].docs.map(function(d){return Object.assign({id:d.id},d.data());}).sort(function(a,b){return String(a.name||'').localeCompare(String(b.name||''));});
 var students=data[1].docs.map(function(d){return Object.assign({id:d.id},d.data());});
 var attempts=data[2].docs.map(function(d){return Object.assign({id:d.id},d.data());});
 // Internal exams use verified UID-scoped sessions, not legacy examAttempts.
 var internalIds=new Set(exams.filter(e=>e.examType==='internal').map(e=>e.id));
 if(internalIds.size){
   var identities=(await db.collection('studentIdentities').get({source:'server'})).docs;
   var knownStudents=new Set(students.map(st=>st.id));
   var verifiedAttempts=[];
   for(var offset=0;offset<identities.length;offset+=12){
     var batches=await Promise.all(identities.slice(offset,offset+12).filter(d=>knownStudents.has(d.data().studentId)).map(async d=>{
       var sessions=await db.collection('internalExamSessions').doc(d.id).collection('attempts').get({source:'server'});
       return sessions.docs.filter(q=>internalIds.has(q.id)&&q.data().examId===q.id&&q.data().studentId===d.data().studentId).map(q=>Object.assign({id:q.id},q.data()));
     }));
     batches.forEach(batch=>verifiedAttempts.push(...batch));
   }
   var verifiedMap=new Map();
   verifiedAttempts.forEach(at=>{var key=JSON.stringify([at.studentId,at.examId]),prev=verifiedMap.get(key);if(!prev||(prev.status!=='completed'&&at.status==='completed'))verifiedMap.set(key,at);});
   attempts=attempts.filter(at=>!internalIds.has(at.examId)).concat(Array.from(verifiedMap.values()));
 }
 var classes=[...new Set(students.map(function(x){return x.classId;}).filter(Boolean))].sort(function(a,b){return String(a).localeCompare(String(b),undefined,{numeric:true});});
 window.__pakkomResultData={exams:exams,students:students,attempts:attempts};
 top('Hasil Pengerjaan Ujian','<div class="wrap"><div class="card result-filter-card"><div class="section-head"><div><h2>Status Pengerjaan Siswa</h2><p class="muted">Belum Ujian = jadwal belum berakhir dan belum membuka soal. Tidak Ujian = jadwal sudah lewat tanpa aktivitas pengerjaan. Status pelanggaran ditandai khusus.</p></div></div><div class="grid result-filter-grid"><select id="resultExam"><option value="">Semua ujian</option>'+exams.map(function(x){return '<option value="'+esc(x.id)+'">'+esc(x.name)+'</option>';}).join('')+'</select><select id="resultClass"><option value="">Semua kelas</option>'+classes.map(function(c){return '<option value="'+esc(c)+'">'+esc(c)+'</option>';}).join('')+'</select></div><div id="resultSummary"></div></div><div class="card"><div id="resultTable"></div></div></div>',admin,'Admin');
 el('resultExam').onchange=renderExamResults;el('resultClass').onchange=renderExamResults;renderExamResults();
}
function renderExamResults(){
 var d=window.__pakkomResultData||{exams:[],students:[],attempts:[]},eid=el('resultExam')?el('resultExam').value:'',cls=el('resultClass')?el('resultClass').value:'';
 var attemptMap={};
 d.attempts.forEach(function(a){attemptMap[String(a.studentId)+'__'+String(a.examId)]=a;});
 var selectedExams=d.exams.filter(function(e){return !eid||String(e.id)===eid;});
 var selectedStudents=d.students.filter(function(st){return st.approved===true&&st.active===true&&(!cls||String(st.classId)===cls);});
 var rows=[];
 selectedExams.forEach(function(ex){
   selectedStudents.forEach(function(st){
     var allowed=!Array.isArray(ex.allowedClasses)||!ex.allowedClasses.length||ex.allowedClasses.indexOf(st.classId)>=0;
     if(!allowed)return;
     var at=attemptMap[String(st.id)+'__'+String(ex.id)]||null;
     var ended=toDate(ex.endAt)&&nowMs()>toDate(ex.endAt).getTime();rows.push({student:st,exam:ex,attempt:at,status:at&&at.status==='completed'?'completed':at&&at.status==='in_progress'?'in_progress':ended?'missed':'not_started'});
   });
 });
 rows.sort(function(a,b){return String(a.student.classId||'').localeCompare(String(b.student.classId||''),undefined,{numeric:true})||String(a.student.name||a.student.nis||'').localeCompare(String(b.student.name||b.student.nis||''))||String(a.exam.name||'').localeCompare(String(b.exam.name||''));});
 var completed=rows.filter(function(r){return r.status==='completed';}).length;
 var inprogress=rows.filter(function(r){return r.status==='in_progress';}).length;
 var notstarted=rows.filter(function(r){return r.status==='not_started';}).length;
 var missed=rows.filter(function(r){return r.status==='missed';}).length;
 var violations=rows.filter(function(r){return r.status==='completed'&&r.attempt&&(r.attempt.completionReason==='left_exam_twice'||r.attempt.autoCompleted===true);}).length;
 if(el('resultSummary'))el('resultSummary').innerHTML='<div class="result-stats result-stats-polish"><div class="stat-chip stat-wait"><b>'+notstarted+'</b><span>Belum Ujian</span></div><div class="stat-chip stat-missed"><b>'+missed+'</b><span>Tidak Ujian</span></div><div class="stat-chip stat-live"><b>'+inprogress+'</b><span>Sedang Mengerjakan</span></div><div class="stat-chip stat-done"><b>'+completed+'</b><span>Sudah Ujian</span></div><div class="stat-chip stat-violation"><b>'+violations+'</b><span>Pelanggaran</span></div><div class="stat-chip stat-total"><b>'+rows.length+'</b><span>Total Peserta</span></div></div>';
 function statusHTML(r){if(r.status==='completed'){var v=r.attempt&&(r.attempt.completionReason==='left_exam_twice'||r.attempt.autoCompleted===true);return '<span class="pill '+(v?'red':'orange')+'">'+(v?'Sudah Ujian • Pelanggaran':r.attempt&&r.attempt.completionReason==='time_expired'?'Sudah Ujian • Waktu habis':'Sudah Ujian')+'</span>';}if(r.status==='in_progress')return '<span class="pill green">Sedang Mengerjakan</span>';if(r.status==='missed')return '<span class="pill gray">Tidak Ujian</span>';return '<span class="pill gray">Belum Ujian</span>';}
 function noteHTML(r){if(r.attempt&&r.attempt.completionReason==='time_expired')return '<span class="muted">Akses ditutup karena waktu habis.</span>'+violationLogHtml(r.attempt);if(r.status==='completed'&&r.attempt&&(r.attempt.completionReason==='left_exam_twice'||r.attempt.autoCompleted===true))return '<div class="violation-text">Otomatis dikunci: batas keluar tab tercapai</div>'+violationLogHtml(r.attempt);if(r.status==='missed')return '<span class="muted">Jadwal berakhir tanpa pengerjaan</span>';return '<span class="muted">—</span>'; }
 function actionHTML(r){return r.status==='completed'&&r.attempt?'<button class="btn green small result-reset" data-id="'+esc(r.attempt.id)+'" data-name="'+esc(r.student.name||r.student.nis||'siswa')+'">Aktifkan Ulang</button>':'<span class="muted">—</span>';}
 var table='<div class="result-desktop"><div class="table-wrap"><table class="table"><tr><th>Kelas</th><th>NIS</th><th>Nama</th><th>Ujian</th><th>Status</th><th>Keterangan</th><th>Aksi</th></tr>'+rows.map(function(r){return '<tr><td>'+esc(r.student.classId||'-')+'</td><td>'+esc(r.student.nis||'-')+'</td><td><b>'+esc(r.student.name||'-')+'</b></td><td>'+esc(r.exam.name||'-')+'</td><td>'+statusHTML(r)+'</td><td>'+noteHTML(r)+'</td><td>'+actionHTML(r)+'</td></tr>';}).join('')+'</table></div></div>';
 var cards='<div class="result-mobile">'+rows.map(function(r){return '<article class="result-student-card '+esc(r.status)+'"><div class="result-card-head"><div><b>'+esc(r.student.name||'-')+'</b><span>NIS '+esc(r.student.nis||'-')+' • Kelas '+esc(r.student.classId||'-')+'</span></div>'+statusHTML(r)+'</div><div class="result-card-exam">'+esc(r.exam.name||'-')+'</div><div class="result-card-note">'+noteHTML(r)+'</div><div class="result-card-action">'+actionHTML(r)+'</div></article>';}).join('')+'</div>';
 var html=rows.length?table+cards:'<div class="empty">Tidak ada peserta untuk ujian/kelas yang dipilih.</div>';
 if(el('resultTable'))el('resultTable').innerHTML=html;
 document.querySelectorAll('.result-reset').forEach(function(b){b.onclick=function(){resetExamAttempt(b.dataset.id,b.dataset.name);};});
}
async function resetExamAttempt(id,name,fromMonitor){
 var ok=await pakkomConfirm('Aktifkan kembali akses ujian untuk '+name+'? Status Sudah Ujian akan dihapus sehingga siswa dapat memulai ujian lagi.','PakKom Exambro');if(!ok)return;
 try{await db.collection('examAttempts').doc(id).delete();await pakkomAlert('Akses ujian siswa sudah diaktifkan kembali.');if(fromMonitor)renderMonitor();else examResultsAdmin();}catch(e){pakkomAlert('Gagal mengaktifkan kembali: '+(e.code||e.message));}
}

function examAdminStatus(x){var n=nowMs(),st=toDate(x.startAt),en=toDate(x.endAt);if(x.archived===true)return {label:'Diarsipkan',cls:'gray'};if(x.active===false)return {label:'Draft/Nonaktif',cls:'gray'};if(st&&n<st.getTime())return {label:'Akan Datang',cls:'orange'};if(en&&n>en.getTime())return {label:'Selesai',cls:'gray'};return {label:'Berlangsung',cls:'green'};}
async function examsAdmin(){
 if(!(await isAdmin()))return adminLogin();
 var pair=await Promise.all([db.collection('examPublic').get(),db.collection('students').get()]);
 var list=sortExamsBySchedule(pair[0].docs.map(function(d){return Object.assign({id:d.id},d.data());}));
 var students=pair[1].docs.map(function(d){return Object.assign({id:d.id},d.data());});
 var palette=['blue','green','purple','orange'];
 var cards=list.map(function(x,i){
  var st=toDate(x.startAt),status=examAdminStatus(x),day=st?String(st.getDate()).padStart(2,'0'):'--',mon=st?st.toLocaleDateString('id-ID',{month:'short'}).replace('.','').toUpperCase():'';
  var allowed=x.allowedClasses||[],participants=students.filter(function(s){
  if(s.approved!==true||s.active!==true)return false;
  return !allowed.length||allowed.indexOf(String(s.classId||'').toUpperCase())>=0;
 }).length;
  var classes=allowed.join(', ')||'Semua kelas';
  return '<article class="exam-schedule-card"><div class="schedule-date '+palette[i%4]+'"><b>'+esc(day)+'</b><small>'+esc(mon)+'</small></div><div class="schedule-main"><div class="schedule-title-row"><div><h3>'+esc(x.name||'Ujian')+'</h3><p>'+esc(x.subject||'Ujian online')+'</p></div><button class="kebab exam-kebab" aria-label="Aksi ujian" data-id="'+esc(x.id)+'" data-active="'+(x.active===false?'0':'1')+'" data-archived="'+(x.archived===true?'1':'0')+'">⋮</button></div><div class="schedule-lines"><span>'+uiIcon('calendar')+esc(st?st.toLocaleDateString('id-ID',{weekday:'long',day:'numeric',month:'long',year:'numeric'}):'Tanggal belum diatur')+'</span><span>'+uiIcon('clock')+esc(timeOnly(x.startAt))+' - '+esc((dateKey(x.startAt)!==dateKey(x.endAt)?dateInfo(x.endAt).short+' ':'')+timeOnly(x.endAt))+'</span><span>'+uiIcon('people')+participants+' peserta</span></div><div class="schedule-foot"><span class="pill '+status.cls+'">'+status.label+'</span><span class="class-list">'+esc(classes)+'</span></div></div></article>';
 }).join('');
 if(!cards)cards='<div class="empty">Belum ada ujian. Tekan <b>Tambah Ujian</b> untuk membuat jadwal pertama.</div>';
 var today=new Date(),dateVal=today.getFullYear()+'-'+String(today.getMonth()+1).padStart(2,'0')+'-'+String(today.getDate()).padStart(2,'0');
 var addForm='<section id="addExamPanel" class="card exam-create-panel hidden-panel"><div class="section-head"><div><h2>Tambah Ujian</h2><p class="muted">Lengkapi informasi, peserta, keamanan, dan jadwal.</p></div><button class="sheet-close" id="closeExamForm">×</button></div><div class="form-section"><div class="form-section-title"><span class="form-num">1</span>Informasi Ujian</div><div class="form-grid-2"><div class="field"><label>Nama Ujian</label><input id="ename" class="input" placeholder="Contoh: Penilaian Harian 1"></div><div class="field"><label>Mata Pelajaran</label><input id="esub" class="input" placeholder="Contoh: Matematika"></div></div><div class="field"><label>Link Ujian</label><input id="eurl" class="input" placeholder="https://forms.google.com/... atau link Wayground"><div class="field-help">Gunakan link HTTPS. Link join Wayground dapat langsung digunakan tanpa menampilkan kode join terpisah.</div></div></div><div class="form-section"><div class="form-section-title"><span class="form-num">2</span>Peserta & Keamanan</div><div class="form-grid-2"><div class="field"><label>Kelas Peserta</label><input id="eclass" class="input" placeholder="7A,7B,7C atau kosong untuk semua kelas"></div><div class="field"><label>PIN Ujian</label><input id="epin" class="input" type="password" inputmode="numeric" placeholder="Masukkan PIN ujian"></div></div><div class="form-grid-2"><div class="field"><label>Aturan Keluar Tab / Aplikasi</label><select id="eexit" class="input"><option value="limited">Dibatasi</option><option value="blocked">Tidak diizinkan</option><option value="allowed">Diizinkan</option></select></div><div class="field" id="eexitLimitWrap"><label>Maksimal Keluar</label><input id="eexitmax" class="input" type="number" min="1" max="20" value="2"></div></div><label class="v201-check"><input id="elogexit" type="checkbox" checked> Catat aktivitas keluar untuk monitoring</label><div id="eexitHelp" class="field-help"></div></div><div class="form-section"><div class="form-section-title"><span class="form-num">3</span>Rentang Jadwal</div><div class="form-grid-2"><div class="field"><label>Mulai Akses</label><div class="form-grid-2"><input id="estartdate" class="input" type="date" value="'+dateVal+'"><input id="estime" class="input" type="time" value="08:00"></div></div><div class="field"><label>Batas Akhir Akses</label><div class="form-grid-2"><input id="eenddate" class="input" type="date" value="'+dateVal+'"><input id="eetime" class="input" type="time" value="10:00"></div></div></div><div id="schedulePreview" class="schedule-preview"></div></div><button class="btn green block" id="saveExam">Simpan & Jadwalkan Ujian</button><div id="examSaveMsg"></div></section>';
 var body='<main class="wrap exam-admin-v166"><div class="page-title-row"><div><h1>Kelola Ujian</h1><p class="muted">Daftar jadwal ujian.</p></div><div class="page-actions"><button class="btn gray" id="downloadExamTemplate">Template</button><label class="btn outline file-btn">⇧ Import Excel<input id="examImportFile" type="file" accept=".xlsx,.xls,.csv" hidden></label><button class="btn outline add-exam-button" id="toggleExamForm">＋ Tambah Ujian</button></div></div>'+addForm+'<section class="exam-schedule-list">'+cards+'</section></main>';
 top('Kelola Ujian',body,admin,'Dashboard');

 function updatePreview(){var sd=el('estartdate').value,ed=el('eenddate').value,st=el('estime').value,en=el('eetime').value;if(!sd||!ed)return el('schedulePreview').innerHTML='Pilih rentang tanggal ujian.';var a=new Date(sd+'T'+(st||'00:00')),b=new Date(ed+'T'+(en||'00:00'));el('schedulePreview').innerHTML='<b>'+esc(a.toLocaleString('id-ID',{day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit'}))+'</b> sampai <b>'+esc(b.toLocaleString('id-ID',{day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit'}))+'</b>';} function syncExitForm(){var p=el('eexit').value;el('eexitLimitWrap').style.display=p==='limited'?'':'none';el('eexitHelp').textContent=p==='blocked'?'Sekali keluar tab/aplikasi, ujian langsung dikunci.':p==='limited'?'Ujian dikunci setelah mencapai batas keluar yang ditentukan.':'Siswa boleh berpindah tab/aplikasi tanpa penguncian.';} ['estartdate','eenddate','estime','eetime'].forEach(function(id){el(id).oninput=updatePreview;});el('eexit').onchange=syncExitForm;updatePreview();syncExitForm();
 el('saveExam').onclick=saveExam;el('downloadExamTemplate').onclick=downloadExamTemplate;el('examImportFile').onchange=importExamFile;
 el('toggleExamForm').onclick=function(){el('addExamPanel').classList.toggle('hidden-panel');if(!el('addExamPanel').classList.contains('hidden-panel'))el('addExamPanel').scrollIntoView({behavior:'smooth',block:'start'});};
 el('closeExamForm').onclick=function(){el('addExamPanel').classList.add('hidden-panel');};
 document.querySelectorAll('.exam-kebab').forEach(function(b){b.onclick=function(){openExamActionSheet(b.dataset.id,b.dataset.active==='1',b.dataset.archived==='1');};});
}
function openExamActionSheet(id,isActive,isArchived){
 var d=document.createElement('div');d.className='mobile-sheet-backdrop';d.innerHTML='<div class="mobile-sheet exam-action-sheet"><div class="sheet-handle"></div><div class="sheet-title-row"><div><h2>Aksi Ujian</h2><p class="muted">Pilih tindakan untuk jadwal ini.</p></div><button class="sheet-close">×</button></div><button data-act="edit">✎ <span><b>Edit</b><small>Ubah detail, waktu, link, PIN</small></span></button><button data-act="duplicate">▣ <span><b>Duplikat</b><small>Buat salinan ujian</small></span></button><button data-act="toggle">'+(isActive?'Ⅱ':'▶')+' <span><b>'+(isActive?'Nonaktifkan':'Aktifkan')+'</b><small>Atur akses siswa</small></span></button><button data-act="archive">□ <span><b>'+(isArchived?'Buka Arsip':'Arsipkan')+'</b><small>'+(isArchived?'Kembalikan dari arsip':'Sembunyikan tanpa menghapus data')+'</small></span></button><button class="danger" data-act="delete">♲ <span><b>Hapus</b><small>Hapus ujian dan status pengerjaan</small></span></button></div>';
 document.body.appendChild(d);function close(){d.remove();}d.onclick=function(e){if(e.target===d)close();};d.querySelector('.sheet-close').onclick=close;
 d.querySelectorAll('[data-act]').forEach(function(b){b.onclick=function(){var a=b.dataset.act;close();if(a==='edit')editExam(id);else if(a==='duplicate')duplicateExam(id);else if(a==='toggle')toggleExam(id,isActive);else if(a==='archive')archiveExam(id,isArchived);else if(a==='delete')deleteExam(id);};});
}
async function saveExam(){
 var name=el('ename').value.trim(),sub=el('esub').value.trim(),url=el('eurl').value.trim(),pin=el('epin').value.trim(),classes=el('eclass').value.split(',').map(function(x){return x.trim().toUpperCase();}).filter(Boolean),startDate=el('estartdate').value,endDate=el('eenddate').value,stime=el('estime').value,etime=el('eetime').value,exitPolicy=el('eexit').value,maxExit=Math.max(1,Number(el('eexitmax').value||2)),logExit=el('elogexit').checked;
 if(!name||!sub||!https(url)||!pin||!startDate||!endDate||!stime||!etime){msg('examSaveMsg','Nama ujian, mata pelajaran, link HTTPS, PIN, tanggal/jam mulai, dan tanggal/jam akhir wajib diisi.');return;}
 var start=new Date(startDate+'T'+stime),end=new Date(endDate+'T'+etime);if(end<=start){msg('examSaveMsg','Batas akhir akses harus setelah waktu mulai akses.');return;}
 try{var data={name:name,subject:sub,url:url,allowedClasses:classes,active:true,archived:false,startAt:start,endAt:end,scheduleDate:startDate,scheduleEndDate:endDate,security:{exitPolicy:exitPolicy,maxExitCount:exitPolicy==='blocked'?1:(exitPolicy==='allowed'?null:maxExit),logExitActivity:logExit},createdAt:firebase.firestore.FieldValue.serverTimestamp()};var ref=await db.collection('examPublic').add(data);await db.collection('examSecrets').doc(ref.id).set({pinHash:await sha256(pin)});await pakkomAlert('Ujian berhasil dijadwalkan dari '+start.toLocaleString('id-ID')+' sampai '+end.toLocaleString('id-ID')+'.');examsAdmin();}catch(e){msg('examSaveMsg','Ujian gagal disimpan: '+(e.code||e.message));}
}
async function duplicateExam(id){
 if(!(await isAdmin()))return adminLogin();
 try{var pair=await Promise.all([db.collection('examPublic').doc(id).get(),db.collection('examSecrets').doc(id).get()]);if(!pair[0].exists)return pakkomAlert('Ujian tidak ditemukan.');var x=pair[0].data(),copy=Object.assign({},x);delete copy.createdAt;delete copy.updatedAt;copy.name=String(x.name||'Ujian')+' (Salinan)';copy.active=false;copy.archived=false;copy.createdAt=firebase.firestore.FieldValue.serverTimestamp();var ref=await db.collection('examPublic').add(copy);if(pair[1].exists){var sec=pair[1].data();await db.collection('examSecrets').doc(ref.id).set({pinHash:sec.pinHash||'',createdAt:firebase.firestore.FieldValue.serverTimestamp()});}await pakkomAlert('Ujian berhasil diduplikat dalam kondisi Nonaktif. Edit kelas/jadwal terlebih dahulu, lalu aktifkan.');examsAdmin();}catch(e){pakkomAlert('Ujian gagal diduplikat: '+(e.code||e.message));}
}
async function editExam(id){if(!(await isAdmin()))return adminLogin();try{var pair=await Promise.all([db.collection('examPublic').doc(id).get(),db.collection('examSecrets').doc(id).get()]);if(!pair[0].exists)return pakkomAlert('Ujian tidak ditemukan.');var x=pair[0].data(),sd=toDate(x.startAt),ed=toDate(x.endAt),sdate=sd?(sd.getFullYear()+'-'+String(sd.getMonth()+1).padStart(2,'0')+'-'+String(sd.getDate()).padStart(2,'0')):'',edate=ed?(ed.getFullYear()+'-'+String(ed.getMonth()+1).padStart(2,'0')+'-'+String(ed.getDate()).padStart(2,'0')):'',st=sd?(String(sd.getHours()).padStart(2,'0')+':'+String(sd.getMinutes()).padStart(2,'0')):'',en=ed?(String(ed.getHours()).padStart(2,'0')+':'+String(ed.getMinutes()).padStart(2,'0')):'',sec=x.security||{},pol=sec.exitPolicy||'limited',mx=Number(sec.maxExitCount||2),lg=sec.logExitActivity!==false;top('Edit Ujian','<div class="wrap"><div class="card"><h2>'+esc(x.name||'Edit Ujian')+'</h2><div class="form-grid-2"><div class="field"><label>Nama Ujian</label><input id="xname" class="input" value="'+esc(x.name||'')+'"></div><div class="field"><label>Mata Pelajaran</label><input id="xsub" class="input" value="'+esc(x.subject||'')+'"></div></div>'+(x.examType==='internal'?'<p class="notice">Ujian internal · '+esc(x.questionCount||0)+' soal dari paket. Tidak memerlukan link.</p>':'<label>Link Ujian</label><input id="xurl" class="input" value="'+esc(x.url||'')+'">')+'<label>Kelas Peserta</label><input id="xclass" class="input" value="'+esc((x.allowedClasses||[]).join(','))+'"><h3>Rentang Jadwal</h3><div class="form-grid-2"><div class="field"><label>Mulai Akses</label><div class="form-grid-2"><input id="xstartdate" class="input" type="date" value="'+esc(sdate)+'"><input id="xstart" class="input" type="time" value="'+esc(st)+'"></div></div><div class="field"><label>Batas Akhir Akses</label><div class="form-grid-2"><input id="xenddate" class="input" type="date" value="'+esc(edate)+'"><input id="xend" class="input" type="time" value="'+esc(en)+'"></div></div></div><h3>Keamanan Ujian</h3><div class="form-grid-2"><div class="field"><label>Aturan Keluar Tab / Aplikasi</label><select id="xexit" class="input"><option value="limited" '+(pol==='limited'?'selected':'')+'>Dibatasi</option><option value="blocked" '+(pol==='blocked'?'selected':'')+'>Tidak diizinkan</option><option value="allowed" '+(pol==='allowed'?'selected':'')+'>Diizinkan</option></select></div><div class="field" id="xexitLimitWrap"><label>Maksimal Keluar</label><input id="xexitmax" class="input" type="number" min="1" max="20" value="'+esc(mx)+'"></div></div><label class="v201-check"><input id="xlogexit" type="checkbox" '+(lg?'checked':'')+'> Catat aktivitas keluar untuk monitoring</label><div id="xexitHelp" class="field-help"></div><label>PIN Baru <span class="muted">(kosongkan jika tidak diganti)</span></label><input id="xpin" class="input" type="password" inputmode="numeric" placeholder="PIN lama tidak ditampilkan"><div class="actions"><button class="btn green" id="saveEditExam">Simpan Perubahan</button><button class="btn gray" id="cancelEditExam">Batal</button></div><div id="editExamMsg"></div></div></div>',examsAdmin,'Kelola Ujian');function sx(){var p=el('xexit').value;el('xexitLimitWrap').style.display=p==='limited'?'':'none';el('xexitHelp').textContent=p==='blocked'?'Sekali keluar tab/aplikasi, ujian langsung dikunci.':p==='limited'?'Ujian dikunci setelah mencapai batas yang ditentukan.':'Siswa boleh berpindah tab/aplikasi.';}el('xexit').onchange=sx;sx();el('saveEditExam').onclick=function(){saveExamEdit(id,x.examType==='internal');};el('cancelEditExam').onclick=examsAdmin;}catch(e){pakkomAlert('Ujian tidak dapat dibuka: '+(e.code||e.message));}}
async function saveExamEdit(id,internal){var name=el('xname').value.trim(),sub=el('xsub').value.trim(),url=internal?'':el('xurl').value.trim(),classes=el('xclass').value.split(',').map(function(v){return v.trim().toUpperCase();}).filter(Boolean),sd=el('xstartdate').value,ed=el('xenddate').value,st=el('xstart').value,en=el('xend').value,pin=el('xpin').value.trim(),pol=el('xexit').value,mx=Math.max(1,Number(el('xexitmax').value||2)),lg=el('xlogexit').checked;if(!name||!sub||(!internal&&!https(url))||(internal&&!classes.length)||!sd||!ed||!st||!en)return msg('editExamMsg',internal?'Lengkapi nama, pelajaran, kelas dan jadwal.':'Lengkapi nama, pelajaran, link HTTPS, tanggal/jam mulai, dan tanggal/jam akhir.');var start=new Date(sd+'T'+st),end=new Date(ed+'T'+en);if(end<=start)return msg('editExamMsg','Batas akhir akses harus setelah waktu mulai akses.');try{await db.collection('examPublic').doc(id).update({name:name,subject:sub,url:url,allowedClasses:classes,startAt:start,endAt:end,scheduleDate:sd,scheduleEndDate:ed,security:{exitPolicy:pol,maxExitCount:pol==='blocked'?1:(pol==='allowed'?null:mx),logExitActivity:lg},updatedAt:firebase.firestore.FieldValue.serverTimestamp()});if(pin)await db.collection('examSecrets').doc(id).set({pinHash:await sha256(pin),updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});await pakkomAlert('Detail ujian berhasil diperbarui.');examsAdmin();}catch(e){msg('editExamMsg','Perubahan gagal disimpan: '+(e.code||e.message));}}
async function toggleExam(id,a){await db.collection('examPublic').doc(id).update({active:!a,archived:false});examsAdmin();}
async function archiveExam(id,isArchived){var ok=await pakkomConfirm((isArchived?'Keluarkan ujian ini dari arsip?':'Arsipkan ujian ini? Ujian tidak akan tampil di portal siswa, tetapi data pengerjaan tetap disimpan.'));if(!ok)return;await db.collection('examPublic').doc(id).update({archived:!isArchived,active:isArchived?true:false,updatedAt:firebase.firestore.FieldValue.serverTimestamp()});examsAdmin();}
async function deleteExam(id){var ok=await pakkomConfirm('Hapus ujian ini? Detail ujian, PIN, dan seluruh status pengerjaan ujian ini akan dihapus.');if(!ok)return;try{await db.collection('examPublic').doc(id).delete();await db.collection('examSecrets').doc(id).delete().catch(function(){});var q=await db.collection('examAttempts').where('examId','==',id).get();for(var i=0;i<q.docs.length;i+=400){var batch=db.batch();q.docs.slice(i,i+400).forEach(function(d){batch.delete(d.ref);});await batch.commit();}var sq=await db.collection('examScores').where('examId','==',id).get();for(var j=0;j<sq.docs.length;j+=400){var sb=db.batch();sq.docs.slice(j,j+400).forEach(function(d){sb.delete(d.ref);});await sb.commit();}examsAdmin();}catch(e){pakkomAlert('Ujian gagal dihapus: '+(e.code||e.message));}}

function showNetworkState(offline){
 var old=el('networkBanner');if(old)old.remove();if(!state.currentExam)return;
 var b=document.createElement('div');b.id='networkBanner';b.className='network-banner '+(offline?'offline':'online');b.innerHTML=offline?'<b>Koneksi internet terputus.</b> Putus koneksi bukan pelanggaran, tetapi keluar halaman tetap dihitung. Jangan menutup halaman.':'<b>Koneksi kembali.</b> Attempt ujian yang sama tetap aktif.';document.body.appendChild(b);if(!offline)setTimeout(function(){if(b.parentNode)b.remove();},3500);
}

['click','touchstart','keydown','scroll','pointerdown'].forEach(function(evt){document.addEventListener(evt,markActivity,{passive:true});});
document.addEventListener('visibilitychange',function(){if(document.visibilityState==='hidden')registerExamViolation();else checkIdle();});window.addEventListener('focus',checkIdle);window.addEventListener('offline',function(){networkWasOffline=true;showNetworkState(true);});window.addEventListener('online',function(){if(networkWasOffline){networkWasOffline=false;showNetworkState(false);if(state.currentExam&&state.student){var x=state.currentExam,sec=examSecurity(x),count=getExamWarningCount(x.id),limit=sec.exitPolicy==='blocked'?1:sec.maxExitCount;if(sec.exitPolicy!=='allowed'&&count>=limit)forceCompleteForViolation(x,count,limit);else if(toDate(x.endAt)&&nowMs()>=toDate(x.endAt).getTime())closeExpiredExam(x);else if(sec.logExitActivity&&count>0)appendViolationLog(x,count,'reconnect_sync');}}});setInterval(checkIdle,30000);

auth.onAuthStateChanged(function(){if(!window.__pakkom_started){window.__pakkom_started=true;home();}});

/* V17 MODULE — inside application scope */
function normKey(s){return String(s==null?'':s).trim().toLowerCase().replace(/[\s_\-./]+/g,'');}
function rowValue(row,names){var m={};Object.keys(row||{}).forEach(function(k){m[normKey(k)]=row[k];});for(var i=0;i<names.length;i++){var v=m[normKey(names[i])];if(v!==undefined&&v!==null&&String(v).trim()!=='')return v;}return '';}
function parseExcelDate(v){if(v instanceof Date&&!isNaN(v))return v;if(typeof v==='number'&&window.XLSX&&XLSX.SSF){var x=XLSX.SSF.parse_date_code(v);if(x)return new Date(x.y,x.m-1,x.d);}var s=String(v||'').trim(),m=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);if(m)return new Date(+m[1],+m[2]-1,+m[3]);m=s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);if(m)return new Date(+m[3],+m[2]-1,+m[1]);var d=new Date(s);return isNaN(d)?null:d;}
function parseExcelTime(v){if(v instanceof Date)return String(v.getHours()).padStart(2,'0')+':'+String(v.getMinutes()).padStart(2,'0');if(typeof v==='number'){var n=Math.round((v%1)*1440);return String(Math.floor(n/60)%24).padStart(2,'0')+':'+String(n%60).padStart(2,'0');}var m=String(v||'').trim().match(/(\d{1,2})[:.](\d{2})/);return m?String(+m[1]).padStart(2,'0')+':'+m[2]:'';}
function workbookDownload(fn,sn,rows){if(!window.XLSX)return pakkomAlert('Library Excel belum dimuat.');var ws=XLSX.utils.json_to_sheet(rows),wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,sn);XLSX.writeFile(wb,fn);}
function downloadExamTemplate(){workbookDownload('Template-Import-Ujian-PakKom.xlsx','Ujian',[{'Nama Ujian':'PH 1','Mata Pelajaran':'Matematika','Kelas':'7A,7B','Tanggal':'2026-08-25','Jam Mulai':'08:00','Jam Selesai':'09:30','PIN':'1234','Link':'https://example.com/ujian'}]);}
async function importExamFile(ev){var f=ev.target.files&&ev.target.files[0];if(!f)return;try{var wb=XLSX.read(await f.arrayBuffer(),{type:'array',cellDates:true}),rows=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{defval:''}),valid=[],bad=[];for(var i=0;i<rows.length;i++){var r=rows[i],name=String(rowValue(r,['Nama Ujian','Ujian'])).trim(),sub=String(rowValue(r,['Mata Pelajaran','Mapel'])).trim(),cls=String(rowValue(r,['Kelas','Kelas Peserta'])).split(',').map(function(x){return x.trim().toUpperCase();}).filter(Boolean),d=parseExcelDate(rowValue(r,['Tanggal'])),st=parseExcelTime(rowValue(r,['Jam Mulai','Mulai'])),en=parseExcelTime(rowValue(r,['Jam Selesai','Selesai'])),pin=String(rowValue(r,['PIN'])).trim(),url=String(rowValue(r,['Link','URL'])).trim();if(!name||!sub||!d||!st||!en||!pin||!https(url)){bad.push(i+2);continue;}var ds=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'),start=new Date(ds+'T'+st),end=new Date(ds+'T'+en);if(end<=start){bad.push(i+2);continue;}valid.push({name:name,subject:sub,allowedClasses:cls,startAt:start,endAt:end,scheduleDate:ds,url:url,pin:pin});}if(!valid.length)return pakkomAlert('Tidak ada baris valid. Periksa format template.');if(!confirm(valid.length+' ujian valid'+(bad.length?' • '+bad.length+' baris dilewati':'')+'. Import?'))return;for(var j=0;j<valid.length;j++){var x=valid[j],pin=x.pin;delete x.pin;x.active=true;x.archived=false;x.createdAt=firebase.firestore.FieldValue.serverTimestamp();var ref=await db.collection('examPublic').add(x);await db.collection('examSecrets').doc(ref.id).set({pinHash:await sha256(pin)});}await pakkomAlert(valid.length+' ujian berhasil diimport.');examsAdmin();}catch(e){pakkomAlert('Import ujian gagal: '+(e.code||e.message));}finally{ev.target.value='';}}
function scoreDocId(e,s){return String(e)+'__'+String(s);}
async function scoresAdmin(){if(!(await isAdmin()))return adminLogin();try{var p=await Promise.all([db.collection('examPublic').get(),db.collection('students').get(),db.collection('examScores').get()]),exams=sortExamsBySchedule(p[0].docs.map(function(d){return Object.assign({id:d.id},d.data());})),students=p[1].docs.map(function(d){return Object.assign({id:d.id},d.data());}),scores=p[2].docs.map(function(d){return Object.assign({id:d.id},d.data());}),opts='<option value="">Pilih ujian...</option>'+exams.map(function(x){return '<option value="'+esc(x.id)+'">'+esc(x.name||'Ujian')+' — '+esc(x.subject||'')+'</option>';}).join('');top('Kelola Nilai','<main class="wrap scores-admin"><div class="page-title-row"><div><h1>Kelola Nilai</h1><p class="muted">Ujian internal dikoreksi otomatis saat dipilih. Nilai eksternal dapat diinput atau diupload, lalu dipublikasikan.</p></div><button class="btn gray" id="scoreTemplate">Template Nilai</button></div><section class="card"><div class="form-grid-2"><div class="field"><label>Ujian</label><select id="scoreExam" class="input">'+opts+'</select></div><div class="field"><label>Kelas</label><select id="scoreClass" class="input"><option value="">Semua kelas target</option></select></div></div><div class="score-toolbar"><label class="btn outline file-btn">⇧ Upload Nilai<input id="scoreFile" type="file" accept=".xlsx,.xls,.csv" hidden></label><button class="btn green" id="publishScores">Publikasikan</button><button class="btn gray" id="unpublishScores">Jadikan Draft</button><button class="btn outline" id="exportScores">Export Rekap</button></div></section><section class="card"><div id="scoreTableArea" class="empty">Pilih ujian untuk menampilkan siswa.</div></section></main>',admin,'Dashboard');window._scoreCtx={exams:exams,students:students,scores:scores};el('scoreTemplate').onclick=downloadScoreTemplate;el('scoreExam').onchange=autoGradeSelectedInternal;el('scoreClass').onchange=autoGradeSelectedInternal;el('scoreFile').onchange=importScoreFile;el('publishScores').onclick=function(){bulkPublishScores(true);};el('unpublishScores').onclick=function(){bulkPublishScores(false);};el('exportScores').onclick=exportScores;}catch(e){pakkomAlert('Kelola Nilai gagal: '+(e.code||e.message));}}
async function autoGradeSelectedInternal(){
 var c=window._scoreCtx,eid=el('scoreExam').value,exam=c.exams.find(x=>x.id===eid);
 if(!exam||exam.examType!=='internal')return renderScoreEditor();
 var area=el('scoreTableArea'),select=el('scoreExam'),cls=el('scoreClass');
 select.disabled=true;cls.disabled=true;area.textContent='Menghitung nilai ujian internal…';
 try{
 if(!await isAdmin())throw Error('Akses admin diperlukan');
 var pair=await Promise.all([db.collection('internalExamQuestions').where('examId','==',eid).get({source:'server'}),db.collection('internalQuestionSecrets').where('examId','==',eid).get({source:'server'}),db.collection('studentIdentities').get({source:'server'})]);
 var keys=new Map(pair[1].docs.map(d=>[d.id,d.data()]));
 if(!pair[0].size||pair[0].size!==exam.questionCount||pair[0].docs.some(d=>!keys.has(d.id)))throw Error('Paket atau kunci soal tidak lengkap');
 var qs=pair[0].docs,targets=new Map(targetStudentsForScore().map(st=>[st.id,st])),pending=0,errors=0;
 var identities=pair[2].docs.filter(d=>targets.has(d.data().studentId));
 for(var offset=0;offset<identities.length;offset+=10){
 await Promise.all(identities.slice(offset,offset+10).map(async identity=>{
 var sid=identity.data().studentId,st=targets.get(sid);
 try{
 var at=await db.collection('internalExamSessions').doc(identity.id).collection('attempts').doc(eid).get({source:'server'});
 if(!at.exists)return;var data=at.data();if(data.status!=='completed'||data.studentId!==sid||data.examId!==eid||!data.answers)return;
 var rows=qs.map(q=>{var v=q.data(),k=keys.get(q.id);if(k.manualGrading||v.type==='essay')return {manual:true,max:Number(v.points),points:0};if((v.type==='multiple_choice'&&!Number.isInteger(k.correctIndex))||(['multi_select','matrix','matching'].includes(v.type)&&!Array.isArray(k.correctIndexes))||(v.type==='ordering'&&!Array.isArray(k.correctOrder))||(['true_false','numeric','short_answer'].includes(v.type)&&(k.answer===undefined||k.answer===null||String(k.answer).trim()==='')))throw Error('Kunci tidak valid');return gradeInternalQuestion(v,k,data.answers[q.id]);});
 if(rows.some(x=>x.manual)){pending++;return;}
 var max=rows.reduce((n,x)=>n+x.max,0),earned=rows.reduce((n,x)=>n+x.points,0),score=Math.round(10000*earned/max)/100;
 if(!Number.isFinite(score)||score<0||score>100)throw Error('Nilai tidak valid');
 var ref=db.collection('examScores').doc(scoreDocId(eid,sid));
 var saved=await db.runTransaction(async tx=>{var old=await tx.get(ref);if(old.exists)return old.data();var value={examId:eid,studentId:sid,nis:String(st.nis||''),studentName:String(st.name||''),classId:String(st.classId||''),examName:String(exam.name||''),subject:String(exam.subject||''),score:score,note:'Koreksi otomatis internal',published:false,source:'internal-auto',updatedAt:firebase.firestore.FieldValue.serverTimestamp()};tx.set(ref,value);return value;});
 c.scores=c.scores.filter(x=>!(x.examId===eid&&x.studentId===sid));c.scores.push(saved);
 }catch(e){errors++;console.warn('Internal grading failed',e);}
 }));
 }
 if(window._scoreCtx===c&&el('scoreTableArea')===area){renderScoreEditor();var msg=document.createElement('p');msg.className='muted';msg.textContent='Koreksi otomatis selesai. '+pending+' sesi perlu koreksi manual; '+errors+' sesi gagal dinilai. Nilai lama dipertahankan.';area.prepend(msg);}
 }catch(e){if(el('scoreTableArea')===area){renderScoreEditor();await pakkomAlert('Koreksi otomatis gagal: '+e.message);}}
 finally{select.disabled=false;cls.disabled=false;}
}
function targetStudentsForScore(){var c=window._scoreCtx||{},eid=el('scoreExam').value,exam=(c.exams||[]).find(function(x){return x.id===eid;});if(!exam)return [];var allowed=exam.allowedClasses||[],cls=el('scoreClass').value;return (c.students||[]).filter(function(s){var sc=String(s.classId||'').toUpperCase();return s.active===true&&s.approved===true&&(!allowed.length||allowed.indexOf(sc)>=0)&&(!cls||sc===cls);}).sort(function(a,b){return String(a.name||'').localeCompare(String(b.name||''));});}
function renderScoreEditor(){var c=window._scoreCtx||{},eid=el('scoreExam').value,exam=(c.exams||[]).find(function(x){return x.id===eid;});if(!exam){el('scoreTableArea').innerHTML='<div class="empty">Pilih ujian.</div>';return;}var allowed=exam.allowedClasses||[],classes=[...new Set((c.students||[]).map(function(s){return String(s.classId||'').toUpperCase();}).filter(function(x){return x&&(!allowed.length||allowed.indexOf(x)>=0);} ))].sort(),cur=el('scoreClass').value;el('scoreClass').innerHTML='<option value="">Semua kelas target</option>'+classes.map(function(x){return '<option '+(x===cur?'selected':'')+'>'+esc(x)+'</option>';}).join('');var list=targetStudentsForScore(),sm={};(c.scores||[]).filter(function(x){return x.examId===eid;}).forEach(function(x){sm[x.studentId]=x;});var rows=list.map(function(s){var x=sm[s.id]||{};return '<tr><td>'+esc(s.nis||'')+'</td><td><b>'+esc(s.name||'')+'</b></td><td>'+esc(s.classId||'')+'</td><td><input class="input score-input" type="number" min="0" step="0.01" data-student="'+esc(s.id)+'" value="'+esc(x.score==null?'':x.score)+'"></td><td><input class="input note-input" data-student="'+esc(s.id)+'" value="'+esc(x.note||'')+'" placeholder="Keterangan"></td><td><span class="pill '+(x.published?'green':'gray')+'">'+(x.published?'Publik':'Draft')+'</span></td><td><button class="btn small green save-score" data-student="'+esc(s.id)+'">Simpan</button></td></tr>';}).join('');var graded=list.map(st=>sm[st.id]).filter(v=>v&&v.score!=null&&Number.isFinite(Number(v.score))),avg=graded.length?graded.reduce((n,v)=>n+Number(v.score),0)/graded.length:null;el('scoreTableArea').classList.remove('empty');el('scoreTableArea').innerHTML='<div class="score-summary"><div><b>'+graded.length+'</b>Dinilai</div><div><b>'+(avg===null?'—':avg.toLocaleString('id-ID',{maximumFractionDigits:2}))+'</b>Rata-rata</div><div><b>'+graded.filter(v=>v.published===true).length+'</b>Terpublikasi</div></div><div class="section-head"><div><h2>'+esc(exam.name||'Ujian')+'</h2><p class="muted">'+esc(exam.subject||'')+' • '+list.length+' siswa</p></div></div><div class="table-wrap"><table><thead><tr><th>NIS</th><th>Nama</th><th>Kelas</th><th>Nilai</th><th>Keterangan</th><th>Status</th><th>Aksi</th></tr></thead><tbody>'+rows+'</tbody></table></div>';document.querySelectorAll('.save-score').forEach(function(b){b.onclick=function(){saveSingleScore(b.dataset.student);};});}
async function saveSingleScore(sid){var c=window._scoreCtx,eid=el('scoreExam').value,exam=c.exams.find(function(x){return x.id===eid;}),s=c.students.find(function(x){return x.id===sid;}),inp=document.querySelector('.score-input[data-student="'+sid+'"]'),note=document.querySelector('.note-input[data-student="'+sid+'"]'),raw=inp.value.trim();if(raw==='')return pakkomAlert('Masukkan nilai.');var score=Number(raw);if(!isFinite(score)||score<0)return pakkomAlert('Nilai tidak valid.');var old=(c.scores||[]).find(function(x){return x.examId===eid&&x.studentId===sid;});try{await db.collection('examScores').doc(scoreDocId(eid,sid)).set({examId:eid,studentId:sid,nis:String(s.nis||''),studentName:String(s.name||''),classId:String(s.classId||''),examName:String(exam.name||''),subject:String(exam.subject||''),score:score,note:note.value.trim(),published:old?old.published===true:false,updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});await pakkomAlert('Nilai berhasil disimpan.');scoresAdmin();}catch(e){pakkomAlert('Nilai gagal disimpan: '+(e.code||e.message));}}
function downloadScoreTemplate(){var rows=[],eid=el('scoreExam')&&el('scoreExam').value;if(eid)targetStudentsForScore().forEach(function(s){rows.push({'NIS':s.nis||'','Nama':s.name||'','Kelas':s.classId||'','Nilai':'','Keterangan':''});});if(!rows.length)rows=[{'NIS':'12345','Nama':'Contoh Siswa','Kelas':'7A','Nilai':85,'Keterangan':'Tuntas'}];workbookDownload('Template-Nilai-PakKom.xlsx','Nilai',rows);}
async function importScoreFile(ev){var eid=el('scoreExam').value;if(!eid){ev.target.value='';return pakkomAlert('Pilih ujian terlebih dahulu.');}var f=ev.target.files&&ev.target.files[0];if(!f)return;try{var wb=XLSX.read(await f.arrayBuffer(),{type:'array'}),rows=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{defval:''}),c=window._scoreCtx,exam=c.exams.find(function(x){return x.id===eid;}),targets=targetStudentsForScore(),by={};targets.forEach(function(s){by[String(s.nis||'').trim()]=s;});var valid=[],bad=[];rows.forEach(function(r,i){var nis=String(rowValue(r,['NIS','Nomor Induk'])).trim(),raw=rowValue(r,['Nilai','Score']),n=Number(raw),s=by[nis];if(!s||raw===''||!isFinite(n)||n<0){bad.push(i+2);return;}valid.push({s:s,score:n,note:String(rowValue(r,['Keterangan','Catatan'])).trim()});});if(!valid.length)return pakkomAlert('Tidak ada NIS/nilai yang cocok.');if(!confirm(valid.length+' nilai cocok'+(bad.length?' • '+bad.length+' baris dilewati':'')+'. Import sebagai Draft?'))return;for(var i=0;i<valid.length;i+=400){var b=db.batch();valid.slice(i,i+400).forEach(function(v){b.set(db.collection('examScores').doc(scoreDocId(eid,v.s.id)),{examId:eid,studentId:v.s.id,nis:String(v.s.nis||''),studentName:String(v.s.name||''),classId:String(v.s.classId||''),examName:String(exam.name||''),subject:String(exam.subject||''),score:v.score,note:v.note,published:false,updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});});await b.commit();}await pakkomAlert(valid.length+' nilai diimport sebagai Draft.');scoresAdmin();}catch(e){pakkomAlert('Import nilai gagal: '+(e.code||e.message));}finally{ev.target.value='';}}
async function bulkPublishScores(flag){var eid=el('scoreExam').value;if(!eid)return pakkomAlert('Pilih ujian.');var q=await db.collection('examScores').where('examId','==',eid).get();if(q.empty)return pakkomAlert('Belum ada nilai.');if(!confirm((flag?'Publikasikan ':'Jadikan Draft ')+q.size+' nilai?'))return;for(var i=0;i<q.docs.length;i+=400){var b=db.batch();q.docs.slice(i,i+400).forEach(function(d){b.update(d.ref,{published:flag,updatedAt:firebase.firestore.FieldValue.serverTimestamp()});});await b.commit();}scoresAdmin();}
function exportScores(){var c=window._scoreCtx||{},eid=el('scoreExam').value;if(!eid)return pakkomAlert('Pilih ujian.');var exam=c.exams.find(function(x){return x.id===eid;}),rows=(c.scores||[]).filter(function(x){return x.examId===eid;}).map(function(x){return {'NIS':x.nis,'Nama':x.studentName,'Kelas':x.classId,'Nilai':x.score,'Keterangan':x.note||'','Status':x.published?'Dipublikasikan':'Draft'};});if(!rows.length)return pakkomAlert('Belum ada nilai.');workbookDownload('Rekap-Nilai-'+String(exam.name||'Ujian').replace(/[^\w\-]+/g,'-')+'.xlsx','Nilai',rows);}
async function studentScores(){if(!state.student)return home();try{var q=await db.collection('examScores').where('studentId','==',state.student.id).get(),list=q.docs.map(function(d){return Object.assign({id:d.id},d.data());}).filter(function(x){return x.published===true;});var cards=list.map(function(x){return '<article class="student-score-card"><div><span class="eyebrow">'+esc(x.subject||'UJIAN')+'</span><h3>'+esc(x.examName||'Ujian')+'</h3><p>'+esc(x.note||'Nilai telah dipublikasikan')+'</p></div><div class="score-number">'+esc(x.score)+'</div></article>';}).join('')||'<div class="empty">Belum ada nilai yang dipublikasikan.</div>';top('Nilai Saya','<main class="wrap student-scores"><div class="page-title-row"><div><h1>Nilai Saya</h1><p class="muted">'+esc(state.student.name)+' • Kelas '+esc(state.classId)+'</p></div></div><section class="score-card-grid">'+cards+'</section></main>',studentDashboard,'Dashboard');}catch(e){pakkomAlert('Nilai gagal dimuat: '+(e.code||e.message));}}


/* ======================================================================
   V18 — Quiz Builder / Bank Soal + External Media Upload
   ====================================================================== */
var QUESTION_MEDIA_ENDPOINT_KEY='pakkomQuestionMediaEndpoint';

function getQuestionMediaEndpoint(){
 return String(localStorage.getItem(QUESTION_MEDIA_ENDPOINT_KEY)||'').trim();
}
function saveQuestionMediaEndpoint(){
 var v=el('questionMediaEndpoint').value.trim();
 if(v&&!https(v))return pakkomAlert('Endpoint Apps Script harus menggunakan HTTPS.');
 if(v)localStorage.setItem(QUESTION_MEDIA_ENDPOINT_KEY,v);else localStorage.removeItem(QUESTION_MEDIA_ENDPOINT_KEY);
 pakkomAlert('Pengaturan media tersimpan di perangkat admin ini.');
}
async function compressQuestionImage(file){
 return new Promise(function(resolve,reject){
  var img=new Image(),url=URL.createObjectURL(file);
  img.onload=function(){
   try{
    var max=1200,scale=Math.min(1,max/Math.max(img.width,img.height)),w=Math.max(1,Math.round(img.width*scale)),h=Math.max(1,Math.round(img.height*scale));
    var c=document.createElement('canvas');c.width=w;c.height=h;var ctx=c.getContext('2d');ctx.drawImage(img,0,0,w,h);
    c.toBlob(function(blob){URL.revokeObjectURL(url);if(!blob)return reject(new Error('Kompresi gambar gagal.'));resolve(blob);},'image/webp',0.78);
   }catch(e){URL.revokeObjectURL(url);reject(e);}
  };
  img.onerror=function(){URL.revokeObjectURL(url);reject(new Error('File gambar tidak dapat dibaca.'));};
  img.src=url;
 });
}
async function uploadQuestionImage(){
 var f=el('questionImageFile').files&&el('questionImageFile').files[0];if(!f)return pakkomAlert('Pilih gambar terlebih dahulu.');
 var endpoint=getQuestionMediaEndpoint();if(!endpoint)return pakkomAlert('Masukkan URL Web App Google Apps Script pada Pengaturan Media terlebih dahulu.');
 try{
  el('questionUploadMsg').innerHTML='<div class="notice">Mengompresi dan mengupload gambar...</div>';
  var blob=await compressQuestionImage(f),reader=new FileReader();
  var base64=await new Promise(function(resolve,reject){reader.onload=function(){resolve(String(reader.result).split(',')[1]);};reader.onerror=reject;reader.readAsDataURL(blob);});
  var payload={action:'uploadQuestionImage',filename:'question-'+Date.now()+'.webp',mimeType:'image/webp',base64:base64};
  var res=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify(payload)});
  var data=await res.json();if(!data.ok||!data.url)throw new Error(data.error||'URL gambar tidak diterima.');
  el('questionImageUrl').value=data.url;el('questionImagePreview').innerHTML='<img src="'+esc(data.url)+'" alt="Preview gambar soal">';
  el('questionUploadMsg').innerHTML='<div class="notice success">Gambar berhasil diupload. Firestore hanya menyimpan URL.</div>';
 }catch(e){el('questionUploadMsg').innerHTML='';pakkomAlert('Upload gambar gagal: '+(e.message||e));}
}
function previewQuestionImage(){
 var u=el('questionImageUrl').value.trim();el('questionImagePreview').innerHTML=u&&https(u)?'<img src="'+esc(u)+'" alt="Preview gambar soal">':'';
}
function questionTypeFields(type,data){
 data=data||{};var opts=data.options||['','','',''];
 if(type==='multiple_choice')return '<div class="field"><label>Pilihan Jawaban</label><div class="option-editor">'+opts.map(function(x,i){return '<label class="option-edit-row"><input type="radio" name="correctOption" value="'+i+'" '+(Number(data.correctIndex)===i?'checked':'')+'><span>'+String.fromCharCode(65+i)+'</span><input class="input q-option" value="'+esc(x)+'" placeholder="Pilihan '+String.fromCharCode(65+i)+'"></label>';}).join('')+'</div></div>';
 if(type==='true_false')return '<div class="field"><label>Kunci Jawaban</label><select id="qTrueFalse" class="input"><option value="true" '+(data.answer==='true'?'selected':'')+'>Benar</option><option value="false" '+(data.answer==='false'?'selected':'')+'>Salah</option></select></div>';
 if(type==='short_answer')return '<div class="field"><label>Kunci Jawaban Singkat</label><input id="qShortAnswer" class="input" value="'+esc(data.answer||'')+'" placeholder="Jawaban yang dianggap benar"></div>';
 return '<div class="notice">Soal uraian akan diperiksa manual oleh admin/guru.</div>';
}
async function questionBankAdmin(editId){
 if(!(await isAdmin()))return adminLogin();
 var q=await db.collection('questionBank').get(),list=q.docs.map(function(d){return Object.assign({id:d.id},d.data());}),edit=editId?list.find(function(x){return x.id===editId;}):null;
 var cards=list.sort(function(a,b){return String(a.subject||'').localeCompare(String(b.subject||''));}).map(function(x){
  return '<article class="question-card"><div class="question-card-main">'+(x.imageUrl?'<img src="'+esc(x.imageUrl)+'" alt="">':'')+'<div><span class="eyebrow">'+esc(x.subject||'Tanpa Mapel')+' • '+esc(x.classLevel||'')+'</span><h3>'+esc(x.question||'Soal')+'</h3><p>'+esc(questionTypeLabel(x.type))+' • Bobot '+esc(x.points||1)+'</p></div></div><div class="question-card-actions"><button class="btn small outline qedit" data-id="'+esc(x.id)+'">Edit</button><button class="btn small red qdelete" data-id="'+esc(x.id)+'">Hapus</button></div></article>';
 }).join('')||'<div class="empty">Bank soal masih kosong.</div>';
 var body='<main class="wrap question-bank"><div class="page-title-row"><div><h1>Bank Soal</h1><p class="muted">Soal disimpan di Firestore. Gambar disimpan di Google Drive melalui Apps Script.</p></div><button class="btn outline" id="toggleMediaSettings">⚙ Media</button></div>'+
 '<section id="mediaSettings" class="card media-settings hidden-panel"><div class="section-head"><div><h2>Pengaturan Media Soal</h2><p class="muted">Masukkan URL Web App Apps Script penyimpanan gambar.</p></div></div><div class="field"><label>Apps Script Web App URL</label><input id="questionMediaEndpoint" class="input" value="'+esc(getQuestionMediaEndpoint())+'" placeholder="https://script.google.com/macros/s/.../exec"></div><button class="btn green" id="saveMediaEndpoint">Simpan Pengaturan</button></section>'+
 '<div class="question-layout"><section class="card question-editor"><div class="section-head"><div><h2>'+(edit?'Edit Soal':'Buat Soal')+'</h2><p class="muted">Buat soal langsung di PakKom Exambro.</p></div></div><input type="hidden" id="questionEditId" value="'+esc(edit?edit.id:'')+'"><div class="form-grid-3"><div class="field"><label>Mata Pelajaran</label><input id="qSubject" class="input" value="'+esc(edit?edit.subject:'')+'" placeholder="Matematika"></div><div class="field"><label>Kelas</label><input id="qClass" class="input" value="'+esc(edit?edit.classLevel:'')+'" placeholder="7"></div><div class="field"><label>Bobot</label><input id="qPoints" class="input" type="number" min="0.1" step="0.1" value="'+esc(edit?edit.points||1:1)+'"></div></div><div class="field"><label>Jenis Soal</label><select id="qType" class="input"><option value="multiple_choice">Pilihan Ganda</option><option value="true_false">Benar / Salah</option><option value="short_answer">Isian Singkat</option><option value="essay">Uraian</option></select></div><div class="field"><label>Pertanyaan</label><textarea id="qText" class="input question-text" placeholder="Tuliskan soal...">'+esc(edit?edit.question:'')+'</textarea></div>'+
 '<div class="question-media-box"><div class="field"><label>Gambar Soal (opsional)</label><div class="media-actions"><input id="questionImageFile" class="input" type="file" accept="image/*"><button class="btn outline" id="uploadQuestionImageBtn">Upload ke Drive</button></div><div class="or-line">atau tempel URL gambar</div><input id="questionImageUrl" class="input" value="'+esc(edit?edit.imageUrl||'':'')+'" placeholder="https://..."></div><div id="questionImagePreview" class="question-image-preview">'+(edit&&edit.imageUrl?'<img src="'+esc(edit.imageUrl)+'" alt="Preview">':'')+'</div><div id="questionUploadMsg"></div></div>'+
 '<div id="questionAnswerFields"></div><div class="form-grid-2"><div class="field"><label>Topik/Bab</label><input id="qTopic" class="input" value="'+esc(edit?edit.topic||'':'')+'" placeholder="Bilangan"></div><div class="field"><label>Tingkat Kesulitan</label><select id="qDifficulty" class="input"><option>Mudah</option><option>Sedang</option><option>Sulit</option></select></div></div><button class="btn green block" id="saveQuestionBtn">'+(edit?'Simpan Perubahan':'Simpan ke Bank Soal')+'</button></section>'+
 '<section><div class="question-list-head"><div><h2>Daftar Soal</h2><p class="muted">'+list.length+' soal tersimpan</p></div></div><div class="question-list">'+cards+'</div></section></div></main>';
 top('Bank Soal',body,admin,'Dashboard');
 el('qType').value=edit?edit.type||'multiple_choice':'multiple_choice';el('qDifficulty').value=edit?edit.difficulty||'Sedang':'Sedang';
 function renderFields(){el('questionAnswerFields').innerHTML=questionTypeFields(el('qType').value,edit&&el('questionEditId').value?edit:{});}
 renderFields();el('qType').onchange=function(){edit=null;renderFields();};
 el('questionImageUrl').oninput=previewQuestionImage;el('uploadQuestionImageBtn').onclick=uploadQuestionImage;
 el('toggleMediaSettings').onclick=function(){el('mediaSettings').classList.toggle('hidden-panel');};el('saveMediaEndpoint').onclick=saveQuestionMediaEndpoint;
 el('saveQuestionBtn').onclick=saveQuestion;
 document.querySelectorAll('.qedit').forEach(function(b){b.onclick=function(){questionBankAdmin(b.dataset.id);};});
 document.querySelectorAll('.qdelete').forEach(function(b){b.onclick=function(){deleteQuestion(b.dataset.id);};});
}
function questionTypeLabel(t){return {multiple_choice:'Pilihan Ganda',true_false:'Benar / Salah',short_answer:'Isian Singkat',essay:'Uraian'}[t]||t;}
async function saveQuestion(){
 var id=el('questionEditId').value,type=el('qType').value,text=el('qText').value.trim(),subject=el('qSubject').value.trim();
 if(!text||!subject)return pakkomAlert('Mata pelajaran dan pertanyaan wajib diisi.');
 var data={subject:subject,classLevel:el('qClass').value.trim(),points:Number(el('qPoints').value)||1,type:type,question:text,imageUrl:el('questionImageUrl').value.trim(),topic:el('qTopic').value.trim(),difficulty:el('qDifficulty').value,updatedAt:firebase.firestore.FieldValue.serverTimestamp()};
 if(data.imageUrl&&!https(data.imageUrl))return pakkomAlert('URL gambar harus HTTPS.');
 if(type==='multiple_choice'){data.options=[].slice.call(document.querySelectorAll('.q-option')).map(function(x){return x.value.trim();});var c=document.querySelector('input[name="correctOption"]:checked');if(data.options.some(function(x){return !x;})||!c)return pakkomAlert('Lengkapi semua pilihan dan pilih kunci jawaban.');data.correctIndex=Number(c.value);}
 else if(type==='true_false')data.answer=el('qTrueFalse').value;
 else if(type==='short_answer'){data.answer=el('qShortAnswer').value.trim();if(!data.answer)return pakkomAlert('Masukkan kunci jawaban singkat.');}
 else data.manualGrading=true;
 try{if(id)await db.collection('questionBank').doc(id).set(data,{merge:true});else{data.createdAt=firebase.firestore.FieldValue.serverTimestamp();await db.collection('questionBank').add(data);}questionBankAdmin();}catch(e){pakkomAlert('Soal gagal disimpan: '+(e.code||e.message));}
}
async function deleteQuestion(id){if(!confirm('Hapus soal ini dari Bank Soal?'))return;try{await db.collection('questionBank').doc(id).delete();questionBankAdmin();}catch(e){pakkomAlert('Soal gagal dihapus: '+(e.code||e.message));}}


/* ======================================================================
   V19 — PakKom Exam Builder
   Editor ala Google Forms + Bank Soal + Internal Exam
   ====================================================================== */
var BUILDER_DRAFT_KEY='pakkom_v19_builder_draft';

function newBuilderQuestion(type){
 return {id:'q_'+Date.now()+'_'+Math.random().toString(36).slice(2,7),type:type||'multiple_choice',question:'',imageUrl:'',points:1,options:['','','',''],correctIndex:0,answer:'',required:true};
}
function builderDraft(){
 try{
  var x=JSON.parse(sessionStorage.getItem(BUILDER_DRAFT_KEY)||'null');
  if(x&&Array.isArray(x.questions))return x;
 }catch(e){}
 return {title:'',subject:'',classes:[],startAt:'',endAt:'',pin:'',shuffleQuestions:false,shuffleOptions:false,allowBack:true,showScore:false,questions:[newBuilderQuestion()]};
}
function saveBuilderDraft(d){sessionStorage.setItem(BUILDER_DRAFT_KEY,JSON.stringify(d));}
function clearBuilderDraft(){sessionStorage.removeItem(BUILDER_DRAFT_KEY);}
function builderReadForm(){
 var d=window.__builderData||builderDraft();
 d.title=el('ibTitle')?el('ibTitle').value.trim():d.title;
 d.subject=el('ibSubject')?el('ibSubject').value.trim():d.subject;
 d.startAt=el('ibStart')?el('ibStart').value:d.startAt;
 d.endAt=el('ibEnd')?el('ibEnd').value:d.endAt;
 d.pin=el('ibPin')?el('ibPin').value.trim():d.pin;
 d.shuffleQuestions=!!(el('ibShuffleQ')&&el('ibShuffleQ').checked);
 d.shuffleOptions=!!(el('ibShuffleO')&&el('ibShuffleO').checked);
 d.allowBack=!!(el('ibAllowBack')&&el('ibAllowBack').checked);
 d.showScore=!!(el('ibShowScore')&&el('ibShowScore').checked);
 d.classes=[].slice.call(document.querySelectorAll('.ib-class:checked')).map(function(x){return x.value;});
 document.querySelectorAll('.builder-question').forEach(function(card){
  var q=d.questions.find(function(x){return x.id===card.dataset.qid;});if(!q)return;
  q.question=card.querySelector('.bq-text').value.trim();
  q.imageUrl=card.querySelector('.bq-image').value.trim();
  q.points=Number(card.querySelector('.bq-points').value)||1;
  q.required=card.querySelector('.bq-required').checked;
  if(q.type==='multiple_choice'||q.type==='multi_select'){
   q.options=[].slice.call(card.querySelectorAll('.bq-option')).map(function(x){return x.value.trim();});
   var checked=[].slice.call(card.querySelectorAll('.bq-correct:checked')).map(function(x){return Number(x.value);});
   if(q.type==='multiple_choice')q.correctIndex=checked.length?checked[0]:0;else q.correctIndexes=checked;
  }else if(q.type==='true_false'){var a=card.querySelector('.bq-tf');q.answer=a?a.value:'true';}
  else if(q.type==='short_answer'){var sa=card.querySelector('.bq-answer');q.answer=sa?sa.value.trim():'';}
 });
 saveBuilderDraft(d);return d;
}
function builderAnswerEditor(q){
 if(q.type==='multiple_choice'||q.type==='multi_select'){
  var inputType=q.type==='multiple_choice'?'radio':'checkbox',name='correct_'+q.id;
  return '<div class="builder-options">'+(q.options||['','','','']).map(function(o,i){
   var checked=q.type==='multiple_choice'?Number(q.correctIndex)===i:(q.correctIndexes||[]).indexOf(i)>=0;
   return '<div class="builder-option"><input class="bq-correct" type="'+inputType+'" name="'+name+'" value="'+i+'" '+(checked?'checked':'')+'><span>'+String.fromCharCode(65+i)+'</span><input class="input bq-option" value="'+esc(o)+'" placeholder="Pilihan '+String.fromCharCode(65+i)+'"></div>';
  }).join('')+'<button class="link-btn bq-add-option" type="button">+ Tambah pilihan</button></div>';
 }
 if(q.type==='true_false')return '<div class="field"><label>Kunci jawaban</label><select class="input bq-tf"><option value="true" '+(q.answer==='true'?'selected':'')+'>Benar</option><option value="false" '+(q.answer==='false'?'selected':'')+'>Salah</option></select></div>';
 if(q.type==='short_answer')return '<div class="field"><label>Kunci jawaban</label><input class="input bq-answer" value="'+esc(q.answer||'')+'" placeholder="Jawaban singkat"></div>';
 return '<div class="notice">Uraian akan masuk ke daftar koreksi manual.</div>';
}
function builderQuestionCard(q,i){
 return '<article class="card builder-question" data-qid="'+esc(q.id)+'"><div class="builder-q-head"><span class="q-number">Soal '+(i+1)+'</span><select class="input bq-type"><option value="multiple_choice">Pilihan Ganda</option><option value="multi_select">Multi Jawaban</option><option value="true_false">Benar / Salah</option><option value="short_answer">Isian Singkat</option><option value="essay">Uraian</option></select></div>'+
 '<textarea class="input bq-text" placeholder="Tuliskan pertanyaan...">'+esc(q.question||'')+'</textarea>'+
 '<div class="builder-media-row"><input class="input bq-image" value="'+esc(q.imageUrl||'')+'" placeholder="URL gambar soal (opsional)"><button class="btn outline small bq-media" type="button">🖼 Media</button></div>'+
 (q.imageUrl?'<div class="builder-image"><img src="'+esc(q.imageUrl)+'" alt=""></div>':'')+
 '<div class="bq-answer-area">'+builderAnswerEditor(q)+'</div>'+
 '<div class="builder-q-footer"><label>Bobot <input class="input bq-points" type="number" min="0.1" step="0.1" value="'+esc(q.points||1)+'"></label><label class="checkline"><input class="bq-required" type="checkbox" '+(q.required!==false?'checked':'')+'> Wajib</label><div class="grow"></div><button class="icon-btn bq-duplicate" title="Duplikat">⧉</button><button class="icon-btn bq-up" title="Naik">↑</button><button class="icon-btn bq-down" title="Turun">↓</button><button class="icon-btn danger bq-delete" title="Hapus">🗑</button></div></article>';
}
async function internalExamBuilder(){
 if(!(await isAdmin()))return adminLogin();
 var classes=(await db.collection('classes').get()).docs.map(function(d){return Object.assign({id:d.id},d.data());}).filter(function(x){return x.active!==false;});
 var d=builderDraft();window.__builderData=d;
 var body='<main class="wrap exam-builder"><div class="page-title-row"><div><h1>Buat Ujian Internal</h1><p class="muted">Susun soal seperti formulir, lalu terbitkan langsung ke PakKom Exambro.</p></div><button class="btn outline" id="ibPreview">Preview</button></div>'+
 '<section class="card builder-header"><div class="form-grid-2"><div class="field"><label>Nama Ujian</label><input id="ibTitle" class="input" value="'+esc(d.title)+'" placeholder="Penilaian Harian Matematika"></div><div class="field"><label>Mata Pelajaran</label><input id="ibSubject" class="input" value="'+esc(d.subject)+'" placeholder="Matematika"></div></div><div class="field"><label>Kelas Peserta</label><div class="class-chip-grid">'+classes.map(function(c){return '<label class="class-chip"><input class="ib-class" type="checkbox" value="'+esc(c.id)+'" '+(d.classes.indexOf(c.id)>=0?'checked':'')+'><span>'+esc(c.name||c.id)+'</span></label>';}).join('')+'</div></div><div class="form-grid-3"><div class="field"><label>Mulai</label><input id="ibStart" class="input" type="datetime-local" value="'+esc(d.startAt)+'"></div><div class="field"><label>Selesai</label><input id="ibEnd" class="input" type="datetime-local" value="'+esc(d.endAt)+'"></div><div class="field"><label>PIN</label><input id="ibPin" class="input" value="'+esc(d.pin)+'" placeholder="Opsional"></div></div><div class="builder-settings"><label><input id="ibShuffleQ" type="checkbox" '+(d.shuffleQuestions?'checked':'')+'> Acak soal</label><label><input id="ibShuffleO" type="checkbox" '+(d.shuffleOptions?'checked':'')+'> Acak pilihan</label><label><input id="ibAllowBack" type="checkbox" '+(d.allowBack?'checked':'')+'> Boleh kembali</label><label><input id="ibShowScore" type="checkbox" '+(d.showScore?'checked':'')+'> Tampilkan nilai setelah selesai</label></div></section>'+
 '<div id="builderQuestions">'+d.questions.map(builderQuestionCard).join('')+'</div>'+
 '<div class="builder-addbar"><button class="btn outline" id="ibAddQuestion">+ Buat Soal Baru</button><button class="btn outline" id="ibFromBank">📚 Ambil dari Bank Soal</button><button class="btn green" id="ibPublish">Terbitkan Ujian</button></div></main>';
 top('Buat Ujian Internal',body,admin,'Dashboard');
 bindBuilder();
}
function bindBuilder(){
 var d=window.__builderData;
 document.querySelectorAll('.builder-question').forEach(function(card){
  var id=card.dataset.qid,q=d.questions.find(function(x){return x.id===id;});
  card.querySelector('.bq-type').value=q.type;
  card.querySelector('.bq-type').onchange=function(){builderReadForm();q.type=this.value;if(q.type==='multiple_choice'||q.type==='multi_select')q.options=q.options&&q.options.length?q.options:['','','',''];saveBuilderDraft(d);internalExamBuilder();};
  var add=card.querySelector('.bq-add-option');if(add)add.onclick=function(){builderReadForm();q.options.push('');saveBuilderDraft(d);internalExamBuilder();};
  card.querySelector('.bq-delete').onclick=function(){builderReadForm();if(d.questions.length<=1)return pakkomAlert('Ujian minimal memiliki satu soal.');d.questions=d.questions.filter(function(x){return x.id!==id;});saveBuilderDraft(d);internalExamBuilder();};
  card.querySelector('.bq-duplicate').onclick=function(){builderReadForm();var copy=JSON.parse(JSON.stringify(q));copy.id='q_'+Date.now()+'_'+Math.random().toString(36).slice(2,6);var at=d.questions.findIndex(function(x){return x.id===id;});d.questions.splice(at+1,0,copy);saveBuilderDraft(d);internalExamBuilder();};
  card.querySelector('.bq-up').onclick=function(){builderReadForm();var at=d.questions.findIndex(function(x){return x.id===id;});if(at>0){var t=d.questions[at-1];d.questions[at-1]=d.questions[at];d.questions[at]=t;}saveBuilderDraft(d);internalExamBuilder();};
  card.querySelector('.bq-down').onclick=function(){builderReadForm();var at=d.questions.findIndex(function(x){return x.id===id;});if(at<d.questions.length-1){var t=d.questions[at+1];d.questions[at+1]=d.questions[at];d.questions[at]=t;}saveBuilderDraft(d);internalExamBuilder();};
  card.querySelector('.bq-media').onclick=function(){builderReadForm();questionBankAdmin();};
 });
 el('ibAddQuestion').onclick=function(){builderReadForm();d.questions.push(newBuilderQuestion());saveBuilderDraft(d);internalExamBuilder();};
 el('ibFromBank').onclick=builderPickFromBank;
 el('ibPreview').onclick=function(){builderReadForm();builderPreview(d);};
 el('ibPublish').onclick=publishInternalExam;
 document.querySelectorAll('#ibTitle,#ibSubject,#ibStart,#ibEnd,#ibPin,.ib-class,#ibShuffleQ,#ibShuffleO,#ibAllowBack,#ibShowScore').forEach(function(x){x.onchange=function(){builderReadForm();};});
}
async function builderPickFromBank(){
 builderReadForm();var d=window.__builderData,q=(await db.collection('questionBank').get()).docs.map(function(x){return Object.assign({bankId:x.id},x.data());});
 var items=q.map(function(x,i){return '<label class="bank-pick"><input type="checkbox" value="'+i+'"><span><b>'+esc(x.question||'Soal')+'</b><small>'+esc(x.subject||'')+' • '+esc(questionTypeLabel(x.type))+'</small></span></label>';}).join('')||'<div class="empty">Bank soal masih kosong.</div>';
 app.innerHTML='<main class="wrap"><div class="page-title-row"><div><h1>Ambil dari Bank Soal</h1><p class="muted">Pilih satu atau beberapa soal.</p></div><button class="btn outline" id="bankBack">Kembali</button></div><section class="card"><div class="bank-pick-list">'+items+'</div><button class="btn green block" id="bankAdd">Tambahkan ke Ujian</button></section></main>';
 el('bankBack').onclick=internalExamBuilder;el('bankAdd').onclick=function(){[].slice.call(document.querySelectorAll('.bank-pick input:checked')).forEach(function(c){var b=q[Number(c.value)],n=newBuilderQuestion(b.type);Object.assign(n,{question:b.question||'',imageUrl:b.imageUrl||'',points:Number(b.points)||1,options:(b.options||['','','','']).slice(),correctIndex:Number(b.correctIndex)||0,correctIndexes:(b.correctIndexes||[]).slice(),answer:b.answer||'',sourceBankId:b.bankId});d.questions.push(n);});saveBuilderDraft(d);internalExamBuilder();};
}
function builderPreview(d){
 var html=d.questions.map(function(q,i){return '<article class="card preview-q"><b>Soal '+(i+1)+' • '+esc(q.points||1)+' poin</b><h3>'+esc(q.question||'(Belum diisi)')+'</h3>'+(q.imageUrl?'<img src="'+esc(q.imageUrl)+'" alt="">':'')+'<div>'+builderPreviewOptions(q)+'</div></article>';}).join('');
 app.innerHTML='<main class="wrap exam-preview"><div class="page-title-row"><div><h1>'+esc(d.title||'Preview Ujian')+'</h1><p class="muted">'+esc(d.subject||'')+' • '+d.questions.length+' soal</p></div><button class="btn outline" id="previewBack">Kembali Edit</button></div>'+html+'</main>';el('previewBack').onclick=internalExamBuilder;
}
function builderPreviewOptions(q){
 if(q.type==='multiple_choice'||q.type==='multi_select')return (q.options||[]).map(function(o){return '<div class="preview-option">○ '+esc(o||'Pilihan')+'</div>';}).join('');
 if(q.type==='true_false')return '<div class="preview-option">○ Benar</div><div class="preview-option">○ Salah</div>';
 return '<div class="preview-answer">'+(q.type==='essay'?'Jawaban uraian...':'Jawaban singkat...')+'</div>';
}
async function publishInternalExam(){
 var d=builderReadForm();
 if(!d.title||!d.subject)return pakkomAlert('Nama ujian dan mata pelajaran wajib diisi.');
 if(!d.classes.length)return pakkomAlert('Pilih minimal satu kelas.');
 if(!d.startAt||!d.endAt||new Date(d.endAt)<=new Date(d.startAt))return pakkomAlert('Jadwal ujian belum benar.');
 if(!d.questions.length)return pakkomAlert('Tambahkan soal.');
 for(var i=0;i<d.questions.length;i++){var q=d.questions[i];if(!q.question)return pakkomAlert('Soal '+(i+1)+' belum memiliki pertanyaan.');if((q.type==='multiple_choice'||q.type==='multi_select')&&q.options.some(function(x){return !x;}))return pakkomAlert('Pilihan jawaban soal '+(i+1)+' belum lengkap.');}
 try{
  var examRef=db.collection('examPublic').doc(),examId=examRef.id,batch=db.batch();
  batch.set(examRef,{name:d.title,subject:d.subject,allowedClasses:d.classes,startAt:firebase.firestore.Timestamp.fromDate(new Date(d.startAt)),endAt:firebase.firestore.Timestamp.fromDate(new Date(d.endAt)),active:true,archived:false,examType:'internal',questionCount:d.questions.length,shuffleQuestions:d.shuffleQuestions,shuffleOptions:d.shuffleOptions,allowBack:d.allowBack,showScore:d.showScore,createdAt:firebase.firestore.FieldValue.serverTimestamp(),updatedAt:firebase.firestore.FieldValue.serverTimestamp()});
  if(d.pin)batch.set(db.collection('examSecrets').doc(examId),{pinHash:await sha256(d.pin),updatedAt:firebase.firestore.FieldValue.serverTimestamp()});
  d.questions.forEach(function(q,index){
   var publicRef=db.collection('internalExamQuestions').doc(examId+'__'+String(index+1).padStart(3,'0'));
   var secretRef=db.collection('internalQuestionSecrets').doc(publicRef.id);
   batch.set(publicRef,{examId:examId,order:index+1,type:q.type,question:q.question,imageUrl:q.imageUrl||'',points:Number(q.points)||1,required:q.required!==false,options:(q.type==='multiple_choice'||q.type==='multi_select')?(q.options||[]):[],sourceBankId:q.sourceBankId||null});
   var sec={examId:examId,type:q.type};
   if(q.type==='multiple_choice')sec.correctIndex=Number(q.correctIndex)||0;
   else if(q.type==='multi_select')sec.correctIndexes=q.correctIndexes||[];
   else if(q.type==='true_false'||q.type==='short_answer')sec.answer=q.answer||'';
   else sec.manualGrading=true;
   batch.set(secretRef,sec);
  });
  await batch.commit();clearBuilderDraft();window.__builderData=null;await pakkomAlert('Ujian internal berhasil diterbitkan.');examsAdmin();
 }catch(e){pakkomAlert('Ujian gagal diterbitkan: '+(e.code||e.message));}
}

// V22 Teacher Workspace, injected inside app closure.
const twCol=()=>db.collection('teacherBooks');
function twPage(title,html,back){top(title,`<main class="wrap tw">${html}</main>`,back,'Kembali');}
function twError(e){pakkomAlert('Workspace: '+(e.message||e));}
function twBind(id,fn){el(id).onclick=async()=>{const b=el(id);b.disabled=true;try{await fn()}catch(e){twError(e)}finally{b.disabled=false}}}
const twDate=()=>new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);
async function twHome(){try{if(!await isAdmin())return adminLogin();const books=(await twCol().get()).docs.sort((a,b)=>String(a.data().title||'').localeCompare(String(b.data().title||''),'id'));twPage('Teacher Workspace',`<h1>Buku guru</h1><p class="muted">${books.length} buku · Kehadiran, jurnal dan penilaian</p><button class="btn" id="twNew">+ Buku baru</button><input class="input" id="twSearch" placeholder="Cari buku guru" aria-label="Cari buku guru"><div class="v21-links">${books.map((d,i)=>`<button class="v21-link" data-book="${i}"><span>${esc(d.data().title)} · ${esc(d.data().period)}</span> ›</button>`).join('')}</div>`,()=>v21Hub('grade'));twBind('twNew',twCreate);el('twSearch').oninput=function(){var q=this.value.toLowerCase().trim();app.querySelectorAll('[data-book]').forEach(b=>b.hidden=!b.textContent.toLowerCase().includes(q))};app.querySelectorAll('[data-book]').forEach(b=>b.onclick=()=>twBook(books[+b.dataset.book].id));}catch(e){twError(e)}}
async function twCreate(){const classes=(await db.collection('classes').get()).docs;twPage('Buku baru',`<section class="card"><label>Nama buku / mapel</label><input class="input" id="twTitle"><label>Semester / tahun</label><input class="input" id="twPeriod" placeholder="Semester 1 · 2026/2027"><h3>Kelas</h3>${classes.map((c,i)=>`<label class="tw-check"><input type="checkbox" data-class="${i}"> ${esc(c.id)}</label>`).join('')}<button class="btn" id="twSave">Simpan</button></section>`,twHome);twBind('twSave',async()=>{const title=el('twTitle').value.trim(),period=el('twPeriod').value.trim(),classIds=[...app.querySelectorAll('[data-class]:checked')].map(x=>classes[+x.dataset.class].id);if(!title||!period||!classIds.length)throw Error('Lengkapi nama, semester dan kelas.');const ref=await twCol().add({title,period,classIds});await twBook(ref.id)});}
async function twBook(id){try{const ref=twCol().doc(id),snap=await ref.get();if(!snap.exists)return twHome();const book=snap.data();twPage(book.title,`<h2>${esc(book.title)}</h2><p>${esc(book.period)}</p><div class="v21-links">${book.classIds.map((c,i)=>`<button class="v21-link" data-twc="${i}">Kelas ${esc(c)} ›</button>`).join('')}</div>`,twHome);app.querySelectorAll('[data-twc]').forEach(b=>b.onclick=()=>twClass(id,book.classIds[+b.dataset.twc]));}catch(e){twError(e)}}
function twRecords(id,c){return twCol().doc(id).collection('records').where('classId','==',c)}
async function twClass(id,c){try{const docs=(await twRecords(id,c).get()).docs.map(d=>({id:d.id,...d.data()}));docs.sort((a,b)=>String(a.date).localeCompare(String(b.date)));twPage('Kelas '+c,`<div class="tw-actions"><button class="btn" id="twMeeting">+ Pertemuan</button><button class="btn" id="twGrade">+ Penilaian</button><button class="btn gray" id="twExport">Excel</button></div>${['meeting','grade'].map(k=>`<h3>${k==='meeting'?'Daftar hadir & jurnal':'Penilaian'}</h3><div class="v21-links">${docs.filter(d=>d.kind===k).map(d=>`<button class="v21-link" data-rec="${docs.indexOf(d)}"><span>${esc(d.title)}<small class="muted"> · ${esc(d.date)} ${d.group?' · '+esc(d.group):''}</small></span> ›</button>`).join('')||'<p class="muted">Belum ada data.</p>'}</div>`).join('')}`,()=>twBook(id));twBind('twMeeting',()=>twSetup(id,c,'meeting'));twBind('twGrade',()=>twSetup(id,c,'grade'));twBind('twExport',async()=>{const latest=(await twRecords(id,c).get({source:'server'})).docs.map(d=>({id:d.id,...d.data()}));latest.sort((a,b)=>String(a.date).localeCompare(String(b.date)));twExport(c,latest);});app.querySelectorAll('[data-rec]').forEach(b=>b.onclick=()=>twEntry(id,c,docs[+b.dataset.rec]));}catch(e){twError(e)}}
async function twSetup(id,c,kind){const meeting=kind==='meeting';twPage(meeting?'Pertemuan baru':'Penilaian baru',`<section class="card"><label>${meeting?'Materi / nama pertemuan':'Nama penilaian'}</label><input class="input" id="twTitle"><label>Tanggal</label><input class="input" type="date" id="twDate" value="${twDate()}">${meeting?'<label>Catatan mengajar</label><textarea class="input" id="twNote"></textarea>':'<label>Jenis (bebas)</label><input class="input" id="twGroup" list="twGroups" value="Tugas"><datalist id="twGroups"><option>Tugas</option><option>Catatan</option><option>Ulangan Harian</option><option>Praktik</option></datalist><label>Metode</label><select class="input" id="twType"><option value="number">Angka 0–100</option><option value="category">Kategori L/S/K</option></select><label>Konversi L / S / K</label><div class="tw-actions">'+[100,85,75].map((v,i)=>`<input aria-label="${'LSK'[i]}" class="input" type="number" min="0" max="100" id="twV${i}" value="${v}">`).join('')+'</div>'}<button class="btn" id="twSave">Buat</button></section>`,()=>twClass(id,c));twBind('twSave',async()=>{const title=el('twTitle').value.trim(),date=el('twDate').value;if(!title||!date)throw Error('Nama dan tanggal wajib.');const students=(await db.collection('students').where('classId','==',c).get()).docs.map(d=>({id:d.id,...d.data()})).filter(s=>s.active===true&&s.approved===true).sort((a,b)=>String(a.name).localeCompare(String(b.name),'id'));if(!students.length)throw Error('Tidak ada siswa aktif.');const r={kind,classId:c,title,date,rows:students.map(s=>({id:s.id,nis:String(s.nis||''),name:String(s.name||''),value:null}))};if(meeting)r.note=el('twNote').value;else{r.group=el('twGroup').value.trim();r.type=el('twType').value;r.values=[0,1,2].map(i=>Number(el('twV'+i).value));if(!r.group||r.values.some((v,i)=>el('twV'+i).value===''||!Number.isFinite(v)||v<0||v>100))throw Error('Periksa jenis dan konversi.');}const ref=twCol().doc(id).collection('records').doc();await ref.set(r);await twEntry(id,c,{...r,id:ref.id});});}
async function twEntry(id,c,r){const recordRef=twCol().doc(id).collection('records').doc(r.id);const fresh=await recordRef.get();if(!fresh.exists)return twClass(id,c);r={...fresh.data(),id:r.id};let baseline=JSON.stringify(r.rows);const meeting=r.kind==='meeting',cat=r.type==='category',codes=meeting?['H','S','I','A']:['L','S','K'];let dirty=false;twPage(r.title,`<h2>${esc(r.title)}</h2><p>${esc(c)} · ${esc(r.date)}</p>${meeting?`<p>${esc(r.note||'')}</p>`:''}<p id="twCount"></p>${meeting?'<button class="btn outline" id="twAllPresent">Semua hadir</button>':''}<div class="tw-rows">${r.rows.map((s,i)=>`<div class="tw-row"><span>${i+1}. ${esc(s.name)}</span>${meeting||cat?`<div class="tw-codes">${codes.map(v=>`<button data-i="${i}" data-v="${v}" class="tw-code ${s.value===v?'selected':''}">${v}</button>`).join('')}${cat?`<button data-i="${i}" data-v="" class="tw-code">–</button>`:''}</div>`:`<input class="input tw-number" aria-label="Nilai ${esc(s.name)}" data-num="${i}" type="number" inputmode="decimal" min="0" max="100" value="${s.value??''}" placeholder="–">`}</div>`).join('')}</div><div class="tw-footer"><button class="btn" id="twSave">Simpan</button><span id="twStatus"></span></div>`,async()=>{if(!dirty||await pakkomConfirm('Keluar tanpa menyimpan?'))twClass(id,c)});function count(){el('twCount').textContent=meeting?codes.map(v=>v+': '+r.rows.filter(s=>s.value===v).length).join(' · '):r.rows.filter(s=>s.value!==null).length+'/'+r.rows.length+' dinilai';}count();if(meeting)el('twAllPresent').onclick=()=>{r.rows.forEach(s=>s.value='H');app.querySelectorAll('[data-i]').forEach(b=>b.classList.toggle('selected',b.dataset.v==='H'));dirty=true;count();};app.querySelectorAll('[data-i]').forEach(b=>b.onclick=()=>{const i=+b.dataset.i;r.rows[i].value=b.dataset.v||null;b.parentNode.querySelectorAll('button').forEach(x=>x.classList.toggle('selected',x===b));dirty=true;count()});app.querySelectorAll('[data-num]').forEach(b=>b.oninput=()=>{dirty=true;r.rows[+b.dataset.num].value=b.value===''?null:Number(b.value);count()});twBind('twSave',async()=>{if(!meeting&&!cat&&r.rows.some(s=>s.value!==null&&(!Number.isFinite(s.value)||s.value<0||s.value>100)))throw Error('Nilai harus 0–100.');if(meeting&&r.rows.some(s=>!codes.includes(s.value)))throw Error('Lengkapi kehadiran seluruh siswa sebelum menyimpan.');const submitted=JSON.parse(JSON.stringify(r.rows));await db.runTransaction(async tx=>{const latest=await tx.get(recordRef);if(!latest.exists)throw Error('Data telah dihapus.');if(JSON.stringify(latest.data().rows)!==baseline)throw Error('Data berubah di perangkat lain. Catat perubahan Anda, lalu buka ulang penilaian sebelum menyimpan.');tx.update(recordRef,{rows:submitted});});baseline=JSON.stringify(submitted);dirty=JSON.stringify(r.rows)!==baseline;if(el('twStatus'))el('twStatus').textContent=dirty?'Ada perubahan baru belum disimpan':'Tersimpan';});}
function twExport(c,docs){const wb=XLSX.utils.book_new();for(const kind of ['meeting','grade']){const records=docs.filter(d=>d.kind===kind),students=new Map();records.forEach(d=>d.rows.forEach(s=>students.set(s.id,s)));const rows=[['NIS','Nama',...records.map(d=>d.title+' · '+d.date),...(kind==='meeting'?['H','S','I','A','Hadir %']:['Rata-rata'])]];for(const s of students.values()){const vals=records.map(d=>d.rows.find(x=>x.id===s.id)?.value??null);const valid=vals.filter(v=>kind==='meeting'?['H','S','I','A'].includes(v):v!==null);const nums=vals.map((v,i)=>v===null?null:records[i].type==='category'?(records[i].values||[100,85,75])['LSK'.indexOf(v)]:v).filter(v=>typeof v==='number'&&Number.isFinite(v));rows.push([s.nis,s.name,...vals,...(kind==='meeting'?[...['H','S','I','A'].map(v=>valid.filter(x=>x===v).length),valid.length?100*valid.filter(v=>v==='H').length/valid.length:'']: [nums.length?nums.reduce((a,b)=>a+b,0)/nums.length:''])]);}XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(rows),kind==='meeting'?'Kehadiran':'Nilai');}XLSX.writeFile(wb,'Workspace-'+c+'.xlsx');}


/* V22.0.1 Workspace management */
const twBookOriginal=twBook, twEntryOriginal=twEntry;
twBook=async function(id){
 await twBookOriginal(id);
 const host=app.querySelector('main.tw'); if(!host||!host.querySelector('.v21-links'))return;
 const btn=document.createElement('button');btn.className='btn outline';btn.textContent='Edit buku & kelas';host.insertBefore(btn,host.querySelector('.v21-links'));
 btn.onclick=async()=>{try{
 const ref=twCol().doc(id), snap=await ref.get(), book=snap.data(), classes=(await db.collection('classes').get()).docs;
 twPage('Edit buku nilai', '<section class="card"><label>Nama buku / mapel</label><input class="input" id="twEditTitle" value="'+esc(book.title)+'"><label>Semester / tahun</label><input class="input" id="twEditPeriod" value="'+esc(book.period)+'"><h3>Kelas</h3><p class="muted">Kelas lama dipertahankan untuk melindungi data.</p>'+classes.map((d,i)=>'<label class="tw-check"><input type="checkbox" data-addclass="'+i+'" '+(book.classIds.includes(d.id)?'checked disabled':'')+'> '+esc(d.data().name||d.id)+'</label>').join('')+'<button class="btn" id="twEditSave">Simpan perubahan</button></section>',()=>twBook(id));
 twBind('twEditSave',async()=>{const title=el('twEditTitle').value.trim(),period=el('twEditPeriod').value.trim();if(!title||!period)throw Error('Nama dan periode wajib.');const added=[...app.querySelectorAll('[data-addclass]:checked')].map(x=>classes[+x.dataset.addclass].id);await ref.update({title,period,classIds:firebase.firestore.FieldValue.arrayUnion(...new Set([...book.classIds,...added]))});await twBook(id);});
 }catch(e){twError(e)}};
};
twEntry=async function(id,c,r){
 await twEntryOriginal(id,c,r);
 const host=app.querySelector('main.tw');if(!host||!el('twSave'))return;
 const actions=document.createElement('div');actions.className='tw-actions';
 const edit=document.createElement('button');edit.className='btn outline';edit.textContent='Edit pengaturan';
 const del=document.createElement('button');del.className='btn outline';del.textContent='Hapus';
 actions.append(edit,del);host.insertBefore(actions,host.querySelector('#twCount')||host.firstChild);
 const ref=twCol().doc(id).collection('records').doc(r.id);
 async function confirmDiscard(){return await pakkomConfirm('Lanjut? Perubahan nilai yang belum disimpan akan dibuang.');}
 edit.onclick=async()=>{try{if(!await confirmDiscard())return;const snap=await ref.get();if(!snap.exists)return twClass(id,c);const old=snap.data(),meeting=old.kind==='meeting',cat=old.type==='category';
 twPage('Edit pengaturan','<section class="card"><label>Nama</label><input class="input" id="twEditTitle" value="'+esc(old.title)+'"><label>Tanggal</label><input class="input" type="date" id="twEditDate" value="'+esc(old.date)+'">'+(meeting?'<label>Catatan mengajar</label><textarea class="input" id="twEditNote">'+esc(old.note||'')+'</textarea>':'<label>Jenis penilaian</label><input class="input" id="twEditGroup" value="'+esc(old.group||'Tugas')+'"><p class="muted">Metode nilai tetap: '+(cat?'Kategori L/S/K':'Angka')+'</p>'+(cat?'<label>Konversi L / S / K</label><div class="tw-actions">'+(old.values||[100,85,75]).map((v,i)=>'<input class="input" type="number" min="0" max="100" id="twEditV'+i+'" value="'+esc(v)+'">').join('')+'</div>':''))+'<button class="btn" id="twEditSave">Simpan perubahan</button></section>',()=>twEntry(id,c,{...old,id:r.id}));
 twBind('twEditSave',async()=>{const title=el('twEditTitle').value.trim(),date=el('twEditDate').value;if(!title||!date)throw Error('Nama dan tanggal wajib.');const data={title,date};if(meeting)data.note=el('twEditNote').value;else{data.group=el('twEditGroup').value.trim();if(!data.group)throw Error('Jenis wajib.');if(cat){data.values=[0,1,2].map(i=>{const v=el('twEditV'+i).value;if(v===''||!Number.isFinite(Number(v))||Number(v)<0||Number(v)>100)throw Error('Konversi harus 0–100.');return Number(v);});}}await ref.update(data);const fresh=await ref.get();await twEntry(id,c,{...fresh.data(),id:r.id});});
 }catch(e){twError(e)}};
 del.onclick=async()=>{try{if(!await pakkomConfirm('Hapus '+r.title+' beserta seluruh nilai atau kehadirannya? Tindakan tidak dapat dibatalkan.'))return;del.disabled=true;await ref.delete();await twClass(id,c);}catch(e){del.disabled=false;twError(e)}};
};
// V26.3.1: reusable internal question renderer (not activated in student portal).
function internalQuestionMarkup(q,a){
 var h='<h3>'+esc(q.question)+'</h3>';
 if(q.imageUrl&&https(q.imageUrl))h+='<img alt="Gambar soal" style="max-width:100%;height:auto" src="'+esc(q.imageUrl)+'">';
 var opts=q.options||[], selected=Array.isArray(a)?a:[a];
 function choice(v,i,m){return '<label class="card" style="display:flex;gap:12px;align-items:center"><input name="internalChoice" type="'+(m?'checkbox':'radio')+'" value="'+i+'" '+(selected.includes(i)?'checked':'')+'> '+esc(v)+'</label>'}
 function select(values,value){return '<select class="input internalPart"><option value="">Pilih jawaban</option>'+values.map((v,i)=>'<option value="'+i+'" '+(value===i?'selected':'')+'>'+esc(v)+'</option>').join('')+'</select>'}
 switch(q.type){
 case 'multiple_choice':case 'multi_select':return h+opts.map((v,i)=>choice(v,i,q.type==='multi_select')).join('');
 case 'true_false':return h+['Benar','Salah'].map((v,i)=>choice(v,i,false)).join('');
 case 'matrix':return h+(q.rows||[]).map((v,i)=>'<p>'+esc(v)+'</p>'+select(q.columns||[],selected[i])).join('');
 case 'matching':return h+(q.left||[]).map((v,i)=>'<p>'+esc(v)+'</p>'+select(q.right||[],selected[i])).join('');
 case 'ordering':return h+(q.items||[]).map((v,i)=>'<p>Urutan '+(i+1)+'</p>'+select(q.items||[],selected[i])).join('');
 case 'numeric':return h+'<input class="input internalText" type="number" step="any" value="'+esc(a==null?'':a)+'">';
 case 'short_answer':return h+'<input class="input internalText" value="'+esc(a==null?'':a)+'">';
 case 'essay':return h+'<textarea class="input internalText" rows="6">'+esc(a==null?'':a)+'</textarea>';
 default:throw Error('Jenis soal tidak didukung');
 }
}
function readInternalAnswer(root,q){
 if(q.type==='multiple_choice'||q.type==='true_false'){var c=root.querySelector('input:checked');return c?Number(c.value):null}
 if(q.type==='multi_select')return Array.from(root.querySelectorAll('input:checked'),c=>Number(c.value));
 if(['matrix','matching','ordering'].includes(q.type))return Array.from(root.querySelectorAll('.internalPart'),c=>c.value===''?null:Number(c.value));
 var t=root.querySelector('.internalText');return t?t.value:null;
}


// V26.3.2 — draft persistence for internal runner; not enabled until rules are deployed.
function internalDraftRef(x){return db.collection('examAttempts').doc(attemptId(x.id))}
async function loadInternalServerDraft(x){var d=await internalDraftRef(x).get({source:'server'});if(!d.exists||d.data().status!=='in_progress'||d.data().createdByAuthUid!==auth.currentUser.uid)throw Error('Sesi ujian tidak valid');return d.data().internalAnswers||{}}
async function saveInternalAnswer(x,qid,value){if(!/^[A-Za-z0-9_-]+$/.test(qid))throw Error('ID soal tidak valid');if(JSON.stringify(value).length>12000)throw Error('Jawaban terlalu panjang');var ref=internalDraftRef(x);await db.runTransaction(async tx=>{var d=await tx.get(ref);if(!d.exists||d.data().status!=='in_progress'||d.data().createdByAuthUid!==auth.currentUser.uid)throw Error('Sesi ujian terkunci');if(toDate(x.endAt)&&nowMs()>=toDate(x.endAt).getTime())throw Error('Waktu habis');tx.update(ref,{['internalAnswers.'+qid]:value,updatedAt:firebase.firestore.FieldValue.serverTimestamp()})})}

 // V26.3.2: local recovery journal, scoped to authenticated session and attempt.
 function internalDraftKey(examId){if(!auth.currentUser||!state.student)throw Error('Sesi siswa tidak tersedia');return 'pakkom_internal_v1:'+auth.currentUser.uid+':'+attemptId(examId)}
 function loadInternalLocalDraft(examId){var raw=localStorage.getItem(internalDraftKey(examId));if(!raw)return {answers:{},index:0};var d=JSON.parse(raw);if(!d||!d.answers||typeof d.answers!=='object'||Array.isArray(d.answers))throw Error('Draft lokal rusak');return d}
 function saveInternalDraft(examId,answers,index){var d={answers:answers,index:index,updatedAt:Date.now()};localStorage.setItem(internalDraftKey(examId),JSON.stringify(d));return d}
 function clearInternalDraft(examId){localStorage.removeItem(internalDraftKey(examId))}

async function renderInternalRunner(x){
 var session=state.student,uid=auth.currentUser.uid;
 try{
 var snap=await db.collection('internalExamQuestions').where('examId','==',x.id).get({source:'server'});
 if(state.currentExam!==x||state.student!==session||auth.currentUser?.uid!==uid)return;
 var qs=snap.docs.map(d=>Object.assign({},d.data(),{id:d.id})).sort((a,b)=>a.order-b.order);
 if(!qs.length||qs.length!==x.questionCount)throw Error('Paket soal tidak lengkap');
 var d=loadInternalLocalDraft(x.id),answers=d.answers,i=Math.max(0,Math.min(qs.length-1,Number(d.index)||0));
 function draw(){
 if(state.currentExam!==x||examLockBusy)return;
 var q=qs[i];
 app.innerHTML='<div class="exam-page"><div class="exam-topbar"><b>'+esc(x.name)+'</b><div class="exam-timer"><span>Sisa waktu</span><b id="examCountdown"></b></div></div><div class="wrap"><div class="card"><p>Soal '+(i+1)+' / '+qs.length+'</p><div id="internalQuestion">'+internalQuestionMarkup(q,answers[q.id])+'</div><p id="internalSaveStatus" role="status">Draft lokal</p><div class="row"><button class="btn gray" id="internalPrev" '+(i===0||x.allowBack===false?'disabled':'')+'>Sebelumnya</button><button class="btn" id="internalNext" '+(i===qs.length-1?'disabled':'')+'>Berikutnya</button></div><button class="btn block" id="finishExam">Kirim Jawaban</button></div></div></div>';
 var root=el('internalQuestion');
 function persist(){try{answers[q.id]=readInternalAnswer(root,q);saveInternalDraft(x.id,answers,i);el('internalSaveStatus').textContent='Draft tersimpan di perangkat';return true}catch(e){el('internalSaveStatus').textContent='Gagal menyimpan draft: '+e.message;return false}}
 root.oninput=persist;root.onchange=persist;
 el('internalPrev').onclick=()=>{if(i>0&&x.allowBack!==false&&persist()){i--;saveInternalDraft(x.id,answers,i);draw()}};
 el('internalNext').onclick=()=>{if(i<qs.length-1&&persist()){i++;saveInternalDraft(x.id,answers,i);draw()}};
 el('finishExam').onclick=()=>{if(persist())finishCurrentExam()};startExamTimer(x);
 }
 draw();if(state.currentExam===x&&el('internalQuestion')){startExamSessionHeartbeat();enableExamGuard()}
 }catch(e){if(state.currentExam!==x)return;app.innerHTML='<div class="login card"><h2>Soal belum dapat dimuat</h2><p>'+esc(e.message)+'</p><button class="btn block" id="internalRetry">Coba lagi</button></div>';el('internalRetry').onclick=()=>renderInternalRunner(x)}
}

function internalSubmission(x){if(x.examType!=='internal')return {};var d=loadInternalLocalDraft(x.id),p={internalAnswers:d.answers,internalAnswerVersion:1};if(new TextEncoder().encode(JSON.stringify(p)).length>600000)throw Error('Jawaban terlalu besar');return p}

 // V26.3.5: admin-side grading core; no answer keys sent to student runner.
 function gradeInternalQuestion(q,k,a){
 var max=Number(q.points);if(!Number.isFinite(max)||max<=0)throw Error('Bobot tidak valid');
 if(q.type==='essay')return {points:null,max:max,manual:true};
 function sameArray(a,b,unordered){if(!Array.isArray(a)||!Array.isArray(b)||a.length!==b.length)return false;return JSON.stringify(unordered?a.slice().sort((x,y)=>x-y):a)===JSON.stringify(unordered?b.slice().sort((x,y)=>x-y):b)}
 var ok=false;
 if(a!==null&&a!==undefined&&a!==''){
 switch(q.type){
 case 'multiple_choice':ok=Number.isInteger(a)&&a===k.correctIndex;break;
 case 'multi_select':ok=sameArray(a,k.correctIndexes,true);break;
 case 'true_false':ok=(a===0&&String(k.answer)==='true')||(a===1&&String(k.answer)==='false');break;
 case 'matrix':case 'matching':ok=sameArray(a,k.correctIndexes,false);break;
 case 'ordering':ok=sameArray(a,k.correctOrder,false);break;
 case 'numeric':ok=typeof a==='string'&&a.trim()!==''&&Number.isFinite(Number(a))&&Math.abs(Number(a)-Number(k.answer))<=Number(k.tolerance||0);break;
 case 'short_answer':ok=typeof a==='string'&&a.trim().toLowerCase()===String(k.answer).trim().toLowerCase();break;
 default:throw Error('Jenis soal tidak didukung');
 }}
 return {points:ok?max:0,max:max,manual:false};
 }
 async function assessInternalAttempt(examId,id){
 if(!(await isAdmin()))throw Error('Akses admin diperlukan');
 var at=await db.collection('examAttempts').doc(id).get({source:'server'});
 if(!at.exists||at.data().examId!==examId||at.data().status!=='completed')throw Error('Sesi belum selesai atau tidak cocok');
 var a=at.data();if(a.internalAnswerVersion!==1||!a.internalAnswers)throw Error('Jawaban internal tidak tersedia');
 var snap=await db.collection('internalExamQuestions').where('examId','==',examId).get({source:'server'});
 var exam=await db.collection('examPublic').doc(examId).get({source:'server'});
 if(!exam.exists||!snap.size||snap.size!==exam.data().questionCount)throw Error('Paket soal tidak lengkap');
 var rows=await Promise.all(snap.docs.map(async d=>{var k=await db.collection('internalQuestionSecrets').doc(d.id).get({source:'server'});if(!k.exists||k.data().examId!==examId)throw Error('Kunci soal tidak lengkap');var q=d.data();return Object.assign({id:d.id,order:q.order,type:q.type,answer:a.internalAnswers[d.id]??null},gradeInternalQuestion(q,k.data(),a.internalAnswers[d.id]))}));
 rows.sort((a,b)=>a.order-b.order);
 var max=rows.reduce((n,r)=>n+r.max,0),earned=rows.reduce((n,r)=>n+(r.points||0),0),pending=rows.filter(r=>r.manual).length;
 return {rows:rows,max:max,earned:earned,pending:pending,score:pending?null:100*earned/max};
 }

async function studentIdentityManager(){
 top('Identitas ujian siswa','<main class="wrap"><div class="card">Memuat akun siswa…</div></main>',()=>v21Hub('more'),'Kembali');
 try{
 if(!(await isAdmin()))throw Error('Akses admin tidak terverifikasi');
 var pair=await Promise.all([db.collection('students').get(),db.collection('studentIdentities').get()]);
 var students=pair[0].docs, identities=pair[1].docs;
 top('Identitas ujian siswa','<main class="wrap"><div class="card"><h2>Pengaitan akun Firebase</h2><p class="muted">Gunakan UID akun individual yang telah diverifikasi di Firebase Authentication. Jangan gunakan UID anonim dari browser siswa.</p><label>Siswa</label><select class="input" id="identityStudent">'+students.map(d=>'<option value="'+esc(d.id)+'">'+esc(d.data().nis+' — '+d.data().name+' — '+d.data().classId)+'</option>').join('')+'</select><label>Firebase UID</label><input class="input" id="identityUid" autocomplete="off"><button class="btn block" id="identitySave">Kaitkan akun</button><hr><h3>Aktivasi akun ujian</h3><label>Password awal (minimal 8 karakter)</label><input type="password" class="input" id="identityPassword" autocomplete="new-password"><button class="btn block" id="identityCreate">Buat akun siswa terpilih</button><p class="muted">Akun Firebase dibuat tanpa mengganti sesi admin. Sampaikan password secara pribadi kepada siswa.</p><p id="identityMsg"></p></div><div class="card"><h3>Pembersihan arsip lama</h3><button class="btn red block" id="purgeLegacyBank">Hapus seluruh data Bank Soal Lama</button><p class="muted">My Library dan soal ujian tidak ikut dihapus.</p></div><div class="card"><h2>Akun terhubung</h2>'+identities.map((d,i)=>{var st=students.find(s=>s.id===d.data().studentId);return '<div class="row"><div><b>'+esc(st?st.data().name:'Siswa tidak ditemukan')+'</b><p>'+esc(d.id)+'</p><span>'+ (d.data().active?'Aktif':'Nonaktif')+'</span></div><button class="btn gray identityToggle" data-i="'+i+'">'+(d.data().active?'Nonaktifkan':'Aktifkan')+'</button></div>'}).join('')+'</div></main>',()=>v21Hub('more'),'Kembali');
 el('purgeLegacyBank').onclick=async()=>{if(!await pakkomConfirm('Hapus permanen seluruh dokumen questionBank lama? My Library tidak dihapus.'))return;var b=el('purgeLegacyBank');b.disabled=true;var n=0;try{while(true){var q=await db.collection('questionBank').limit(200).get({source:'server'});if(q.empty)break;var batch=db.batch();q.docs.forEach(d=>batch.delete(d.ref));await batch.commit();n+=q.size;}await pakkomAlert(n+' dokumen Bank Soal Lama dihapus.');}catch(e){await pakkomAlert(n+' dokumen terhapus sebelum gagal: '+e.message)}finally{b.disabled=false}};
 el('identitySave').onclick=async()=>{var uid=el('identityUid').value.trim(),studentId=el('identityStudent').value;if(!uid||uid.length>128||uid.includes('/')||!studentId)return;var b=el('identitySave');b.disabled=true;try{if(!await pakkomConfirm('Pastikan UID telah diverifikasi sebagai akun siswa yang dipilih. Lanjutkan?'))return;await db.runTransaction(async tx=>{var ref=db.collection('studentIdentities').doc(uid),old=await tx.get(ref);if(old.exists&&old.data().studentId!==studentId)throw Error('UID sudah terkait siswa lain');tx.set(ref,{studentId:studentId,active:true})});await studentIdentityManager()}catch(e){if(el('identityMsg'))el('identityMsg').textContent=e.message}finally{b.disabled=false}};
 el('identityCreate').onclick=async()=>{var b=el('identityCreate'),studentId=el('identityStudent').value,p=el('identityPassword').value,st=students.find(d=>d.id===studentId),secondary=null,created=null;
 if(!st||p.length<8)return pakkomAlert('Pilih siswa dan password minimal 8 karakter.');
 if(st.data().approved!==true||st.data().active!==true)return pakkomAlert('Siswa belum aktif.');
 if(identities.some(d=>d.data().studentId===studentId))return pakkomAlert('Siswa sudah memiliki pengaitan akun.');
 if(!await pakkomConfirm('Buat akun ujian untuk '+st.data().name+'?'))return;
 b.disabled=true;try{var nis=String(st.data().nis),email='student-'+Array.from(new TextEncoder().encode(nis)).map(b=>b.toString(16).padStart(2,'0')).join('')+'@students.pakkom.invalid';
 secondary=firebase.initializeApp(window.FIREBASE_CONFIG,'provision-'+Date.now());var sa=secondary.auth();await sa.setPersistence(firebase.auth.Auth.Persistence.NONE);created=(await sa.createUserWithEmailAndPassword(email,p)).user;
 await db.collection('studentIdentities').doc(created.uid).set({studentId:studentId,active:true});
 await pakkomAlert('Akun ujian aktif. Siswa masuk menggunakan NIS dan password awal.');await studentIdentityManager();
 }catch(e){if(created){await pakkomAlert('Akun Firebase dibuat tetapi pengaitan belum terkonfirmasi. Periksa UID '+created.uid+' sebelum mencoba ulang. '+e.message)}else await pakkomAlert(e.message)}
 finally{if(secondary){try{await secondary.auth().signOut();await secondary.delete()}catch(e){console.warn(e)}}b.disabled=false}};
 document.querySelectorAll('.identityToggle').forEach(b=>b.onclick=async()=>{b.disabled=true;try{var d=identities[Number(b.dataset.i)];await d.ref.update({active:!d.data().active});await studentIdentityManager()}catch(e){await pakkomAlert(e.message);b.disabled=false}});
 }catch(e){top('Identitas ujian siswa','<div class="wrap card">'+esc(e.message)+'<p>Periksa Firestore Rules dan koneksi.</p></div>',()=>v21Hub('more'),'Kembali')}
}

function answersMatch(a,b){const norm=v=>Array.isArray(v)?v.map(norm):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,norm(v[k])])):v;return JSON.stringify(norm(a||{}))===JSON.stringify(norm(b||{}));}
async function openVerifiedInternalExam(x){
 var u=auth.currentUser,student=state.student;
 if(!u||u.isAnonymous||!student)return pakkomAlert('Gunakan akun ujian terverifikasi dari admin.');
 try{
 var identity=await db.collection('studentIdentities').doc(u.uid).get({source:'server'});
 if(!identity.exists||!identity.data().active||identity.data().studentId!==student.id)throw Error('Identitas ujian belum aktif');
 var fresh=await db.collection('examPublic').doc(x.id).get({source:'server'});
 if(!fresh.exists||fresh.data().examType!=='internal')throw Error('Ujian internal tidak ditemukan');
 var expected=Number(fresh.data().questionCount);
 var ref=db.collection('internalExamSessions').doc(u.uid).collection('attempts').doc(x.id);
 var existing=await ref.get({source:'server'});
 var qs=[];
 if(!existing.exists||existing.data().status!=='completed'){
 var questionSnap=await db.collection('internalExamQuestions').where('examId','==',x.id).get({source:'server'});
 qs=questionSnap.docs.map(d=>Object.assign({},d.data(),{id:d.id})).sort((a,b)=>Number(a.order)-Number(b.order));
 if(!Number.isSafeInteger(expected)||expected<1||qs.length!==expected||qs.some((q,i)=>Number(q.order)!==i+1))throw Error('Paket soal tidak lengkap: '+qs.length+' soal diterima, '+(Number.isSafeInteger(expected)?expected:'jumlah tidak valid')+' tercatat. Hubungi admin untuk pemeriksaan paket.');
 }
 if(auth.currentUser?.uid!==u.uid||state.student!==student)return;
 var stamp=()=>firebase.firestore.FieldValue.serverTimestamp();
 await db.runTransaction(async tx=>{var d=await tx.get(ref);if(d.exists){if(!['in_progress','completed'].includes(d.data().status))throw Error('Status sesi tidak valid');return}tx.set(ref,{studentId:student.id,examId:x.id,status:'in_progress',answers:{},startedAt:stamp(),updatedAt:stamp()})});
 var sessionDoc=await ref.get({source:'server'}), sessionData=sessionDoc.data();
 if(sessionData.studentId!==student.id||sessionData.examId!==x.id)throw Error('Identitas sesi berubah');
 var store=globalThis.PakKomDraftStore, started=sessionData.startedAt;
 if(!store||!started||typeof started.toMillis!=='function')throw Error('Penyimpanan sesi belum tersedia');
 var draftId=store.key(u.uid,x.id,String(started.toMillis()));
 var saved=await store.read(draftId);
 if(auth.currentUser?.uid!==u.uid||state.student!==student)return;
 if(saved&&saved.studentId!==student.id)throw Error('Identitas draft tidak sesuai');
 if(sessionData.status==='completed'){
   var verified=!!(saved&&saved.locked&&saved.studentId===student.id&&answersMatch(saved.answers,sessionData.answers));
   await pakkomAlert(verified?'Jawaban diterima server. Ujian selesai.':'Server mencatat ujian sudah selesai. Draft lokal tetap dipertahankan untuk pemeriksaan.');
   return studentDashboard();
 }
 var pair=[sessionDoc];
 if(!qs.length)throw Error('Status sesi berubah. Buka kembali ujian.');
 if(auth.currentUser?.uid!==u.uid||state.student!==student)return;

 var answers=pair[0].data().answers||{},dirty={},i=0,busy=false,ended=false,locked=false,last=Date.now(),localOK=true,syncDelay=120000+Math.floor(Math.random()*30001),retryDelay=0,permanentFailure=false;
 var key='pakkom-draft-282:'+u.uid+':'+x.id;
 // Legacy drafts lack a verified session ID. Preserve them without automatic replay.
 var legacyPending=false;try{legacyPending=localStorage.getItem(key)!==null}catch(e){}
 var serverAnswers=JSON.parse(JSON.stringify(answers));
 var inFlight=null,revision=0,serverRevision=0,submissionId=null,queue=Promise.resolve(),storageFailed=false,pending=0;
 if(saved){
   revision=saved.revision;
   submissionId=saved.submissionId||null;
   dirty=saved.dirty||{};
   locked=saved.locked===true;
   if(!saved.serverAnswers&&Object.keys(dirty).length)throw Error('Draft lama perlu pemeriksaan pengawas');
   if(saved.serverAnswers&&!answersMatch(saved.serverAnswers,answers)){
     // A crash can occur after Firestore commits A, while a newer B is already on disk.
     // Only rebase on the exact pending write. Preserve edits made during that write.
     if(saved.inFlight && answersMatch(Object.assign({},saved.serverAnswers,saved.inFlight),answers)){
       for(const k of Object.keys(saved.inFlight)){
         if(JSON.stringify(dirty[k])===JSON.stringify(saved.inFlight[k]))delete dirty[k];
       }
     }else{
       var accepted=Object.keys(dirty).every(key=>JSON.stringify(dirty[key])===JSON.stringify(answers[key]));
       if(!accepted)throw Error('Konflik revision server; draft dipertahankan untuk pengawas');
       dirty={};
     }
   }
   if(locked&&!answersMatch(saved.answers,Object.assign({},answers,dirty)))throw Error('Konflik snapshot akhir; draft dipertahankan untuk pengawas');
   answers=locked?saved.answers:Object.assign({},answers,dirty);
   i=Math.min(qs.length-1,Math.max(0,Number(saved.i)||0));
 }
 state.currentExam=x;
 function active(){return !ended&&state.currentExam===x&&auth.currentUser?.uid===u.uid}
 function status(t){if(active()&&el('v27Status'))el('v27Status').textContent=storageFailed?'Penyimpanan lokal gagal • jangan tutup halaman':t}
 function persist(){
 var snapshot=JSON.parse(JSON.stringify({studentId:student.id,uid:u.uid,examId:x.id,sessionId:String(started.toMillis()),answers:answers,dirty:dirty,i:i,locked:locked,serverRevision:serverRevision,serverAnswers:serverAnswers,inFlight:inFlight,submissionId:submissionId,deadline:toDate(x.endAt).getTime()}));
 pending++;localOK=false;
 queue=queue.then(async()=>{if(storageFailed)throw Error('Draft conflict or storage failure');var result=await store.write(draftId,revision,snapshot);revision=result.revision;}).catch(e=>{storageFailed=true;status('Penyimpanan lokal gagal • jangan tutup halaman');}).finally(()=>{pending--;localOK=!storageFailed&&!pending;if(localOK)status(Object.keys(dirty).length||locked?'Tersimpan di perangkat • menunggu server':'Jawaban tersimpan di perangkat');});
 return queue;
 }
 await persist();
 if(storageFailed)throw Error('IndexedDB tidak dapat menyimpan draft');
 function capture(){if(locked||nowMs()>=toDate(x.endAt).getTime())return;var root=el('v27Question');if(!root)return;var q=qs[i],v=readInternalAnswer(root,q);if(v===undefined||JSON.stringify(v)===JSON.stringify(answers[q.id]))return;var next=Object.assign({},answers,{[q.id]:v});if(new TextEncoder().encode(JSON.stringify(next)).length>600000){status('Jawaban terlalu besar');return}answers=next;dirty[q.id]=v;status('Menyimpan ke perangkat…');persist()}
 async function backup(){if(!locked)return;await queue;var data={format:'pakkom-emergency-v1',uid:u.uid,studentId:student.id,examId:x.id,sessionId:String(started.toMillis()),submissionId:submissionId,serverRevision:serverRevision,localRevision:revision,deadline:toDate(x.endAt).getTime(),answers:answers,unsynced:dirty,exportedAt:new Date().toISOString()};var url=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));var link=document.createElement('a');link.href=url;link.download='Cadangan_Ujian_'+String(student.nis||student.id).replace(/[^a-z0-9_-]/gi,'_')+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 function lock(){if(!locked||!submissionId){locked=true;submissionId=submissionId||crypto.randomUUID();persist();}var root=el('v27Question');if(root)root.querySelectorAll('input,textarea,select,button').forEach(c=>c.disabled=true);['v27Prev','v27Next'].forEach(k=>{if(el(k))el(k).disabled=true});if(el('v27Finish'))el('v27Finish').textContent='Coba kirim ulang';document.querySelectorAll('[data-v285-nav]').forEach(b=>b.disabled=true);if(el('v28Backup'))el('v28Backup').hidden=false}
 var emergencyBusy=false,emergencyReceived=false;
 async function emergency(reason){
   if(!locked||!submissionId||emergencyBusy||emergencyReceived||!active()||storageFailed||
      !['resource-exhausted','unavailable'].includes(reason)||!globalThis.PakKomEmergencyBackup)return;
   emergencyBusy=true;
   try{
     emergencyReceived=await globalThis.PakKomEmergencyBackup.send(globalThis.PakKomEmergencyConfig,u,{
       submission_id:submissionId,firebase_uid:u.uid,student_id:student.id,exam_id:x.id,
       session_id:String(started.toMillis()),server_revision:serverRevision,answers:answers
     },reason);
     if(emergencyReceived)status('Cadangan darurat diterima • belum dikonfirmasi Firestore');
   }catch{status('Cadangan darurat belum dikonfirmasi • pertahankan draft perangkat')}
   finally{emergencyBusy=false}
 }
 async function sync(finish){if(!active()||busy||permanentFailure||(!finish&&!Object.keys(dirty).length))return;if(finish)lock();busy=true;await queue;if(storageFailed||!active()||navigator.onLine===false){busy=false;last=Date.now();if(!storageFailed)status('Tersimpan di perangkat • menunggu koneksi');return}last=Date.now();var snap=JSON.parse(JSON.stringify(dirty)),finalSnapshot=finish?JSON.parse(JSON.stringify(answers)):null;inFlight=snap;status('Menyinkronkan jawaban…');
 try{var acknowledgedRevision=await db.runTransaction(async tx=>{var d=await tx.get(ref);if(!d.exists)throw Error('Sesi tidak ditemukan');var old=d.data();if(old.studentId!==student.id||old.examId!==x.id||!old.startedAt||old.startedAt.toMillis()!==started.toMillis())throw Error('Identitas sesi berubah');if(old.status==='completed'){if(finish&&answersMatch(finalSnapshot,old.answers))return old.answers||{};throw Error('Sesi terkunci');}if(!answersMatch(old.answers||{},serverAnswers))throw Error('Konflik revision server');var patch={answers:Object.assign({},old.answers,snap),updatedAt:stamp()};if(finish){if(!answersMatch(finalSnapshot,patch.answers))throw Error('Konflik snapshot akhir');patch.status='completed';patch.completedAt=stamp()}tx.update(ref,patch);return patch.answers});
 inFlight=null;serverAnswers=acknowledgedRevision;Object.keys(snap).forEach(k=>{if(JSON.stringify(dirty[k])===JSON.stringify(snap[k]))delete dirty[k]});
 if(finish){await persist();ended=true;clearInterval(timer);window.removeEventListener('online',reconnect);state.currentExam=null;await pakkomAlert('Jawaban diterima server. Ujian selesai.');return studentDashboard()}retryDelay=0;syncDelay=120000+Math.floor(Math.random()*30001);await persist();if(!storageFailed)status(Object.keys(dirty).length?'Tersimpan di perangkat • belum sinkron':'Jawaban tersimpan di server');
 }catch(e){if(finish)void emergency(e.code);permanentFailure=['permission-denied','unauthenticated','invalid-argument'].includes(e.code)||/Identitas sesi berubah|Sesi terkunci|Konflik snapshot akhir|Konflik revision server|Sesi tidak ditemukan/.test(e.message);retryDelay=Math.min(300000,Math.max(30000,retryDelay*2)+Math.floor(Math.random()*5000));status('Belum tersinkron: '+e.message+(localOK?' • draft tersimpan di perangkat':' • jangan tutup halaman'))}finally{
   busy=false;
   // A submit or deadline during autosave must not wait for the next retry window.
   if(!finish&&locked&&!retryDelay&&!permanentFailure&&!storageFailed&&active())sync(true);
 }}
 function timeLabel(ms){var n=Math.max(0,Math.ceil(ms/1000));return [Math.floor(n/3600),Math.floor(n/60)%60,n%60].map(v=>String(v).padStart(2,'0')).join(':')}
 function answered(q){var v=answers[q.id];return v!==undefined&&v!==null&&(typeof v!=='string'||v.trim()!=='')&&(!Array.isArray(v)||v.length>0);}
 function progress(){var n=qs.filter(answered).length;if(el('v285Progress'))el('v285Progress').textContent=n+' / '+qs.length+' terjawab';if(el('v285Bar'))el('v285Bar').value=n;document.querySelectorAll('[data-v285-nav]').forEach(b=>b.classList.toggle('answered',answered(qs[Number(b.dataset.v285Nav)])));}
 function draw(){if(!active())return;var q=qs[i];app.innerHTML='<div class="wrap v285-exam"><div class="card"><header class="v285-head"><h2>'+esc(x.name)+'</h2><p id="v27Time">'+timeLabel(toDate(x.endAt).getTime()-nowMs())+'</p></header><div class="v285-progress"><b>Soal '+(i+1)+' / '+qs.length+'</b><span id="v285Progress"></span></div><progress id="v285Bar" max="'+qs.length+'" value="0"></progress><div id="v27Question">'+internalQuestionMarkup(q,answers[q.id])+'</div><p id="v27Status"></p><div class="row"><button class="btn gray" id="v27Prev" '+(i===0||x.allowBack===false?'disabled':'')+'>Sebelumnya</button><button class="btn" id="v27Next" '+(i===qs.length-1?'disabled':'')+'>Berikutnya</button></div><details class="v285-nav" '+(x.allowBack===false?'hidden':'')+'><summary>Navigasi soal</summary><div class="v285-grid">'+qs.map((q,j)=>'<button type="button" data-v285-nav="'+j+'" class="'+(j===i?'current':'')+'" '+(locked||x.allowBack===false?'disabled':'')+'>'+(j+1)+'</button>').join('')+'</div></details><button class="btn outline block" id="v27Finish">Kirim jawaban</button><button class="btn outline block" id="v28Backup" hidden>Unduh cadangan untuk pengawas</button></div></div>';
 status(locked?'Snapshot akhir tersimpan di perangkat • menunggu konfirmasi server':legacyPending?'Draft lama tersedia untuk pemeriksaan pengawas':Object.keys(dirty).length?(localOK?'Tersimpan di perangkat • belum sinkron':'Draft belum tersimpan'):'Jawaban tersimpan di server');var root=el('v27Question');root.addEventListener('input',capture);root.addEventListener('change',capture);root.addEventListener('input',progress);root.addEventListener('change',progress);progress();document.querySelectorAll('[data-v285-nav]').forEach(b=>b.onclick=()=>{if(x.allowBack!==false)move(Number(b.dataset.v285Nav)-i)});
 function move(delta){if(locked||nowMs()>=toDate(x.endAt).getTime())return;capture();i=Math.max(0,Math.min(qs.length-1,i+delta));persist();draw()}
 el('v27Prev').onclick=()=>move(-1);el('v27Next').onclick=()=>move(1);el('v27Finish').onclick=async()=>{if(!locked){capture();if(!await pakkomConfirm('Terjawab '+qs.filter(answered).length+' dari '+qs.length+' soal. Kirim dan kunci jawaban?'))return;lock()}sync(true)};el('v28Backup').onclick=backup;if(locked)lock();}
 var timer=setInterval(()=>{if(!active()){clearInterval(timer);window.removeEventListener('online',reconnect);return}var left=toDate(x.endAt).getTime()-nowMs();if(el('v27Time'))el('v27Time').textContent=timeLabel(left);if(left<=0&&!locked){lock();status('Waktu habis • menunggu konfirmasi server');if(!busy)sync(true)}else if(!busy&&Date.now()-last>=Math.max(locked?30000:syncDelay,retryDelay))sync(locked)},1000);
 function reconnect(){if(!active()){window.removeEventListener('online',reconnect);return}sync(locked)}
 window.addEventListener('online',reconnect);
 draw();if(locked)sync(true);

 }catch(e){await pakkomAlert('Ujian belum dapat dibuka: '+e.message)}
}


async function apkCodesAdmin(){
 if(!(await isAdmin()))return adminLogin();
 top('Kode Akses APK', `<main class="wrap">
 <section class="card"><h2>Buat kode akses</h2>
 <form id="apkForm">
 <label>Nama ujian<input id="apkTitle" class="input" required maxlength="120"></label>
 <label>Link HTTPS<input id="apkUrl" class="input" required type="url" maxlength="2048" placeholder="https://"></label>
 <div class="grid">
 <label>Mulai<input id="apkStart" class="input" required type="datetime-local"></label>
 <label>Selesai<input id="apkEnd" class="input" required type="datetime-local"></label>
 </div><p class="muted">Zona waktu perangkat • Jadwal akses diperiksa oleh server.</p>
 <button id="apkCreate" class="btn">Buat kode baru</button></form>
 <p id="apkMessage" role="status"></p></section>
 <section class="card"><h2>Riwayat kode</h2>
 <button id="apkRefresh" class="btn">Perbarui status</button>
 <div id="apkList" aria-live="polite"></div>
 <button id="apkMore" class="btn" hidden>Muat lainnya</button></section>
 </main>`,()=>v21Hub('exam'),'Ujian');
 const col=db.collection('apkAccessCodes'), list=el('apkList'), message=el('apkMessage');
 const button=el('apkCreate'), more=el('apkMore'), reload=el('apkRefresh');
 const records=new Map(), api=PakKomApkAccess;
 let cursor, generation=0;
 function render(){
  const now=nowMs();
  list.replaceChildren();
  for(const state of ['Aktif','Terjadwal','Kedaluwarsa','Nonaktif']){
   const section=document.createElement('section'), heading=document.createElement('h3');
   section.append(heading);
   let count=0;
   for(const doc of records.values()){
    const d=doc.data();
    if(api.statusAt(d,now)!==state)continue;
    count++;
    const row=document.createElement('article'), label=document.createElement('strong'), dates=document.createElement('p');
    row.className='card';
    row.style.overflowWrap='anywhere';
    label.textContent=doc.id+' • '+d.title;
    dates.textContent=[d.startAt,d.endAt].map(t=>new Date(t).toLocaleString('id-ID')).join(' – ');
    const copy=document.createElement('button'), toggle=document.createElement('button');
    copy.className=toggle.className='btn';
    copy.textContent='Salin kode';
    copy.onclick=async()=>{
     try{await navigator.clipboard.writeText(doc.id);copy.textContent='Tersalin';}
     catch{window.prompt('Salin kode berikut',doc.id);}
    };
    toggle.textContent=d.active?'Nonaktifkan':'Aktifkan';
    toggle.disabled=!d.active && now>=d.endAt;
    toggle.onclick=async()=>{
     toggle.disabled=true;
     try{
      await db.runTransaction(async tx=>{
       const latest=await tx.get(doc.ref);
       if(!latest.exists || latest.data().active!==d.active)throw Error('Status berubah. Perbarui daftar.');
       tx.update(doc.ref,{active:!d.active});
      });
      await refresh();
     }catch(e){toggle.textContent='Gagal. Perbarui daftar';toggle.disabled=false;}
    };
    row.append(label,dates,copy,toggle);
    section.append(row);
   }
   heading.textContent=state+' ('+count+')';
   list.append(section);
  }
 }
 async function refresh(append=false){
  const current=++generation;
  more.disabled=reload.disabled=true;
  if(!append){records.clear();more.hidden=true;list.textContent='Memuat…';}
  try{
   let query=col.orderBy('endAt','desc').limit(50);
   if(append)query=query.startAfter(cursor);
   const snap=await query.get({source:'server'});
   if(current!==generation)return;
   snap.forEach(doc=>{records.set(doc.id,doc);cursor=doc;});
   more.hidden=snap.size<50;
   render();
  }catch(e){if(current===generation)list.textContent='Kode belum dapat dimuat. Periksa akses dan koneksi.';}
  finally{if(current===generation)more.disabled=reload.disabled=false;}
 }
 more.onclick=()=>refresh(true);
 reload.onclick=()=>refresh();
 el('apkForm').onsubmit=async event=>{
  event.preventDefault();
  if(button.disabled)return;
  button.disabled=true;
  message.textContent='Membuat kode…';
  try{
   const draft=await api.reserve(db,{title:el('apkTitle').value,url:el('apkUrl').value,
    startAt:new Date(el('apkStart').value).getTime(),endAt:new Date(el('apkEnd').value).getTime(),active:true});
   message.textContent='Kode berhasil dibuat: '+draft.code;
   await refresh();
  }catch(e){message.textContent='Gagal: '+e.message;}
  finally{button.disabled=false;}
 };
 await refresh();
}
})();

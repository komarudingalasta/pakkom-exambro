import { firebaseServices } from "../supabase/functions/_shared/firebase.ts";
import { handleReset } from "../supabase/functions/reset-student-password/handler.ts";
Deno.test("admin reset changes actual emulator login and rejects unauthorized requests",async()=>{
 if(Deno.env.get("FIREBASE_AUTH_EMULATOR_HOST")!=="127.0.0.1:9099"||Deno.env.get("FIRESTORE_EMULATOR_HOST")!=="127.0.0.1:8180")throw Error("isolated emulators required");
 Deno.env.set("EXAMBRO_FIREBASE_PROJECT_ID","demo-pakkom-v285");
 Deno.env.set("EXAMBRO_RESET_ENABLED","true");
 Deno.env.set("EXAMBRO_ALLOWED_ORIGIN","https://qa.example");
 const {auth,db}=firebaseServices();
 const suffix=crypto.randomUUID(), adminEmail="admin-"+suffix+"@example.test", studentEmail="student-"+suffix+"@students.pakkom.invalid";
 const admin=await auth.createUser({email:adminEmail,password:"OldPass123!"});
 const student=await auth.createUser({email:studentEmail,password:"OldPass123!"});
 const id="qa-"+suffix;
 await db.collection("admins").doc(admin.uid).set({role:"admin",active:true});
 await db.collection("students").doc(id).set({active:true,approved:true});
 await db.collection("studentIdentities").doc(student.uid).set({studentId:id,active:true});
 const login=async(email:string,password:string)=>{const res=await fetch("http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({email,password,returnSecureToken:true})});return {ok:res.ok,body:await res.json()};};
 const token=(await login(adminEmail,"OldPass123!")).body.idToken;
 const studentToken=(await login(studentEmail,"OldPass123!")).body.idToken;
 const call=(t:string,password="NewPass456!",origin="https://qa.example",operationId=crypto.randomUUID())=>handleReset(new Request("http://localhost/reset",{method:"POST",headers:{authorization:"Bearer "+t,origin,"content-type":"application/json"},body:JSON.stringify({studentId:id,password,operationId})}));
 const check=(condition:boolean,label:string)=>{if(!condition)throw Error(label);};
 check(!(await call(studentToken)).ok,"student denied");
 check(!(await call("fake")).ok,"fake token denied");
 check(!(await call(token,"short")).ok,"short password denied");
 check((await call(token,"NewPass456!","https://wrong.example")).status===403,"origin denied");
 const operationId=crypto.randomUUID();
 const results=await Promise.all([
   call(token,"NewPass456!","https://qa.example",operationId),
   call(token,"NewPass456!","https://qa.example",operationId),
 ]);
 const result=results.find(response=>response.status===200);
 if(!result)throw Error("one reset must complete");
 check(results.every(response=>[200,409].includes(response.status)),"concurrent reset deduplicated");
 const replay=await call(token,"OtherPass456!","https://qa.example",operationId);
 check(replay.status===200,"completed operation acknowledged");
 const duplicate=await call(token,"OtherPass456!");
 check(duplicate.status===409,"separate operation cannot reset again immediately");
 check((await duplicate.json()).code==="RESET_RECENT","recent reset reported");
 check(!(await login(studentEmail,"OtherPass456!")).ok,"duplicates did not change password");
 check((await result.json()).ok===true,"acknowledgment");
 check(!(await login(studentEmail,"OldPass123!")).ok,"old password rejected");
 check((await login(studentEmail,"NewPass456!")).ok,"new password accepted");
 const audit=await db.collection("backendResetAudit").where("studentId","==",id).get();
 check(audit.size===1,"audit recorded");
 check(!("password" in audit.docs[0].data()),"audit contains no password");
 const anonymous=await fetch("http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({returnSecureToken:true})});
 const anon=await anonymous.json();
 await db.collection("admins").doc(anon.localId).set({role:"admin",active:true});
 check(!(await call(anon.idToken)).ok,"anonymous denied even with admin document");
 await db.collection("backendResetRate").doc(admin.uid).set({windowStart:Date.now(),count:5});
 check((await call(token)).status===429,"persistent rate limit");
 await db.collection("backendResetRate").doc(admin.uid).delete();
 await db.collection("studentIdentities").doc(student.uid).update({active:false});
 check((await call(token)).status===409,"inactive mapping denied");
 await db.collection("studentIdentities").doc(student.uid).update({active:true});
 await db.collection("admins").doc(student.uid).set({role:"admin",active:true});
 check((await call(token)).status===409,"admin target denied");
 await db.collection("admins").doc(student.uid).delete();
 await db.collection("backendResetRate").doc(admin.uid).delete();
 await db.collection("backendResetLocks").doc(student.uid).update({retryAfter:0});
 const originalFetch=globalThis.fetch;
 let passwordWrites=0;
 globalThis.fetch=async (input,init)=>{
   if(String(input).endsWith("/accounts:update")){
     passwordWrites++;
     const response=await originalFetch(input,init);
     check(response.ok,"emulator applied reset before the response was lost");
     await response.body?.cancel();
     throw Error("synthetic lost response");
   }
   return originalFetch(input,init);
 };
 try {
   const uncertain=await call(token,"LostReply123!");
   check(uncertain.status===503,"unknown reset outcome reported");
   check((await uncertain.json()).code==="RESET_NOT_CONFIRMED","unknown reset status");
   const blocked=await call(token,"OtherPass456!");
   check(blocked.status===409,"pending operation holds target lock");
   check(passwordWrites===1,"password write was attempted once");
 } finally {
   globalThis.fetch=originalFetch;
 }
 check((await login(studentEmail,"LostReply123!")).ok,"reset with lost response was actually applied");
 await db.collection("admins").doc(admin.uid).update({active:false});
 check(!(await call(token)).ok,"inactive admin denied");
});
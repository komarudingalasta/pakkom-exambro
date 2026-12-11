import { firebaseServices, requireAdmin } from "../_shared/firebase.ts";
import { FieldValue } from "npm:firebase-admin@13.4.0/firestore";
export async function handleReset(req:Request){
 const origin=req.headers.get("origin");
 const allowed=Deno.env.get("EXAMBRO_ALLOWED_ORIGIN");
 const headers:Record<string,string>={"content-type":"application/json","cache-control":"no-store","vary":"Origin"};
 if(origin&&allowed&&origin===allowed){headers["access-control-allow-origin"]=origin;headers["access-control-allow-headers"]="authorization, content-type";headers["access-control-allow-methods"]="POST, OPTIONS";}
 const reply=(status:number,body:object)=>new Response(JSON.stringify(body),{status,headers});
 if(origin&&origin!==allowed)return reply(403,{ok:false});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply(405,{ok:false});
 if(Deno.env.get("EXAMBRO_RESET_ENABLED")!=="true")return reply(503,{ok:false,code:"DISABLED"});
 try{
 const services=firebaseServices();
 const actor=await requireAdmin(req,services);
 const raw=await req.text();
 if(raw.length>4096)return reply(413,{ok:false});
 const {studentId,password}=JSON.parse(raw);
 if(typeof studentId!=="string"||!studentId||studentId.length>256||studentId.includes("/")||typeof password!=="string"||password.length<6||password.length>128)return reply(400,{ok:false});
 const {db,auth}=services;
 const rate=db.collection("backendResetRate").doc(actor);
 await db.runTransaction(async tx=>{
 const d=await tx.get(rate),now=Date.now(),last=d.data()?.windowStart||0,count=now-last<60000?(d.data()?.count||0):0;
 if(count>=5)throw Error("RATE_LIMIT");
 tx.set(rate,{windowStart:count?last:now,count:count+1});
 });
 const student=await db.collection("students").doc(studentId).get();
 const mappings=await db.collection("studentIdentities").where("studentId","==",studentId).limit(2).get();
 if(!student.exists||student.data()?.active!==true||student.data()?.approved!==true||mappings.size!==1||mappings.docs[0].data().active!==true)return reply(409,{ok:false,code:"IDENTITY"});
 const uid=mappings.docs[0].id;
 const target=await auth.getUser(uid);
 if(target.disabled||!target.email||!target.email.endsWith("@students.pakkom.invalid")||(await db.collection("admins").doc(uid).get()).exists)return reply(409,{ok:false,code:"IDENTITY"});
 await auth.updateUser(uid,{password});
 await auth.revokeRefreshTokens(uid);
 await db.collection("studentCredentials").doc(studentId).set({password:FieldValue.delete(),passwordUpdatedAt:FieldValue.serverTimestamp()},{merge:true});
 await db.collection("backendResetAudit").add({actor,studentId,uid,at:FieldValue.serverTimestamp(),result:"reset"});
 return reply(200,{ok:true});
 }catch(e){return reply(e instanceof Error&&e.message==="RATE_LIMIT"?429:400,{ok:false,code:"RESET_NOT_CONFIRMED"});}
}
if(import.meta.main)Deno.serve(handleReset);
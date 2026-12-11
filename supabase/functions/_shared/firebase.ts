// Development candidate. No deployment until isolated integration tests pass.
import { initializeApp, cert, getApps } from "npm:firebase-admin@13.4.0/app";
import { getAuth } from "npm:firebase-admin@13.4.0/auth";
import { getFirestore } from "npm:firebase-admin@13.4.0/firestore";
export function firebaseServices() {
 const projectId=Deno.env.get("EXAMBRO_FIREBASE_PROJECT_ID");
 const raw=Deno.env.get("EXAMBRO_FIREBASE_SERVICE_ACCOUNT");
 if(projectId==="demo-pakkom-v285" && Deno.env.get("FIREBASE_AUTH_EMULATOR_HOST")==="127.0.0.1:9099" && Deno.env.get("FIRESTORE_EMULATOR_HOST")==="127.0.0.1:8080"){const app=getApps().find(a=>a.name==="exambro-test")??initializeApp({projectId},"exambro-test");return {auth:getAuth(app),db:getFirestore(app)};}
 if(!projectId||!raw) throw new Error("BACKEND_NOT_CONFIGURED");
 const credentials=JSON.parse(raw);
 if(credentials.project_id!==projectId) throw new Error("PROJECT_MISMATCH");
 const app=getApps().find(a=>a.name==='exambro-backend') ?? initializeApp({credential:cert(credentials),projectId},'exambro-backend');
 if(app.options.projectId!==projectId) throw new Error('PROJECT_MISMATCH');
 return {auth:getAuth(app),db:getFirestore(app)};
}
export async function requireAdmin(req:Request, services:ReturnType<typeof firebaseServices>) {
 const match=/^Bearer ([^\s]+)$/.exec(req.headers.get("authorization")||"");
 if(!match) throw new Error("UNAUTHORIZED");
 const token=await services.auth.verifyIdToken(match[1],true);
 if(token.firebase.sign_in_provider==="anonymous")throw new Error("FORBIDDEN");
 const admin=await services.db.collection("admins").doc(token.uid).get();
 if(admin.data()?.role!=="admin"||admin.data()?.active!==true) throw new Error("FORBIDDEN");
 return token.uid;
}

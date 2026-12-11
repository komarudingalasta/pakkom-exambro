import { cert, getApps, initializeApp } from "npm:firebase-admin@13.4.0/app";
import { getAuth } from "npm:firebase-admin@13.4.0/auth";
import { initializeFirestore } from "npm:firebase-admin@13.4.0/firestore";

export function firebaseServices() {
  const projectId = Deno.env.get("EXAMBRO_FIREBASE_PROJECT_ID");
  const emulator = Deno.env.get("FIREBASE_AUTH_EMULATOR_HOST");
  const firestoreEmulator = Deno.env.get("FIRESTORE_EMULATOR_HOST");
  const isolated = projectId === "demo-pakkom-v285" &&
    emulator === "127.0.0.1:9099" && firestoreEmulator === "127.0.0.1:8180";

  const name = isolated ? "exambro-test" : "exambro-backend";
  let app = getApps().find((candidate) => candidate.name === name);
  if (isolated) {
    app ??= initializeApp({ projectId }, name);
  } else {
    const raw = Deno.env.get("EXAMBRO_FIREBASE_SERVICE_ACCOUNT");
    if (!projectId || !raw) throw new Error("BACKEND_NOT_CONFIGURED");
    if (emulator || firestoreEmulator) {
      throw new Error("INVALID_EMULATOR_CONFIG");
    }
    const credentials = JSON.parse(raw);
    if (credentials.project_id !== projectId) {
      throw new Error("PROJECT_MISMATCH");
    }
    app ??= initializeApp({ credential: cert(credentials), projectId }, name);
  }
  if (!projectId || app.options.projectId !== projectId) {
    throw new Error("PROJECT_MISMATCH");
  }
  const targetProject = projectId;
  const credential = app.options.credential;
  const authBase = isolated
    ? "http://127.0.0.1:9099/identitytoolkit.googleapis.com"
    : "https://identitytoolkit.googleapis.com";
  async function updatePasswordOnce(uid: string, password: string) {
    const accessToken = isolated
      ? "owner"
      : (await credential?.getAccessToken())?.access_token;
    if (!accessToken) throw new Error("BACKEND_NOT_CONFIGURED");
    // Firebase Admin's default HTTP client retries ambiguous write failures.
    const response = await fetch(
      `${authBase}/v1/projects/${
        encodeURIComponent(targetProject)
      }/accounts:update`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${accessToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ localId: uid, password }),
        redirect: "error",
        signal: AbortSignal.timeout(12000),
      },
    );
    if (!response.ok) throw new Error("PASSWORD_UPDATE_NOT_CONFIRMED");
    const result = await response.json();
    if (result.localId !== uid) {
      throw new Error("PASSWORD_UPDATE_NOT_CONFIRMED");
    }
  }
  return {
    auth: getAuth(app),
    db: initializeFirestore(app, { preferRest: !isolated }),
    updatePasswordOnce,
  };
}

export async function requireAdmin(
  req: Request,
  services: ReturnType<typeof firebaseServices>,
) {
  const match = /^Bearer ([^\s]+)$/.exec(
    req.headers.get("authorization") || "",
  );
  if (!match) throw new Error("UNAUTHORIZED");
  const token = await services.auth.verifyIdToken(match[1], true);
  if (token.firebase.sign_in_provider === "anonymous") {
    throw new Error("FORBIDDEN");
  }
  const admin = await services.db.collection("admins").doc(token.uid).get();
  if (admin.data()?.role !== "admin" || admin.data()?.active !== true) {
    throw new Error("FORBIDDEN");
  }
  return token.uid;
}

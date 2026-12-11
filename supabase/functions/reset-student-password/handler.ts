import { firebaseServices, requireAdmin } from "../_shared/firebase.ts";
import { FieldValue } from "npm:firebase-admin@13.4.0/firestore";
export async function handleReset(req: Request) {
  const origin = req.headers.get("origin");
  const allowed = Deno.env.get("EXAMBRO_ALLOWED_ORIGIN");
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "cache-control": "no-store",
    "vary": "Origin",
  };
  if (origin && allowed && origin === allowed) {
    headers["access-control-allow-origin"] = origin;
    headers["access-control-allow-headers"] = "authorization, content-type";
    headers["access-control-allow-methods"] = "POST, OPTIONS";
  }
  const reply = (status: number, body: object) =>
    new Response(JSON.stringify(body), { status, headers });
  if (origin && origin !== allowed) return reply(403, { ok: false });
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers });
  }
  if (req.method !== "POST") return reply(405, { ok: false });
  if (Deno.env.get("EXAMBRO_RESET_ENABLED") !== "true") {
    return reply(503, { ok: false, code: "DISABLED" });
  }
  let phase: "validation" | "reserved" | "changed" = "validation";
  try {
    const services = firebaseServices();
    const actor = await requireAdmin(req, services);
    const raw = await req.text();
    if (raw.length > 4096) return reply(413, { ok: false });
    const { studentId, password, operationId } = JSON.parse(raw);
    if (
      typeof operationId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
        .test(operationId)
    ) return reply(400, { ok: false, code: "INVALID_OPERATION" });
    if (
      typeof studentId !== "string" || !studentId || studentId.length > 256 ||
      studentId.includes("/") || typeof password !== "string" ||
      password.length < 6 || password.length > 128
    ) return reply(400, { ok: false });
    const { db, auth } = services;
    const rate = db.collection("backendResetRate").doc(actor);
    await db.runTransaction(async (tx) => {
      const d = await tx.get(rate),
        now = Date.now(),
        last = d.data()?.windowStart || 0,
        count = now - last < 60000 ? (d.data()?.count || 0) : 0;
      if (count >= 5) throw Error("RATE_LIMIT");
      tx.set(rate, { windowStart: count ? last : now, count: count + 1 });
    });
    const student = await db.collection("students").doc(studentId).get();
    const mappings = await db.collection("studentIdentities").where(
      "studentId",
      "==",
      studentId,
    ).limit(2).get();
    if (
      !student.exists || student.data()?.active !== true ||
      student.data()?.approved !== true || mappings.size !== 1 ||
      mappings.docs[0].data().active !== true
    ) return reply(409, { ok: false, code: "IDENTITY" });
    const uid = mappings.docs[0].id;
    const target = await auth.getUser(uid);
    if (
      target.disabled || !target.email ||
      !target.email.endsWith("@students.pakkom.invalid") ||
      (await db.collection("admins").doc(uid).get()).exists
    ) return reply(409, { ok: false, code: "IDENTITY" });
    const lock = db.collection("backendResetLocks").doc(uid);
    const audit = db.collection("backendResetAudit").doc(operationId);
    const reservation = await db.runTransaction(async (tx) => {
      const [current, previous] = await tx.getAll(lock, audit);
      if (previous.exists) {
        const entry = previous.data();
        if (
          entry?.actor !== actor || entry.studentId !== studentId ||
          entry.uid !== uid
        ) return "conflict";
        return entry.result;
      }
      if (current.exists) {
        const retryAfter = current.data()?.retryAfter;
        if (typeof retryAfter !== "number") return "pending";
        if (retryAfter > Date.now()) return "cooldown";
      }
      tx.set(lock, {
        operationId,
        actor,
        studentId,
        at: FieldValue.serverTimestamp(),
      });
      tx.create(audit, {
        actor,
        studentId,
        uid,
        at: FieldValue.serverTimestamp(),
        result: "pending",
      });
      return "reserved";
    });
    if (reservation === "reset") return reply(200, { ok: true });
    if (reservation === "cooldown") {
      return reply(409, { ok: false, code: "RESET_RECENT" });
    }
    if (reservation !== "reserved") {
      return reply(409, {
        ok: false,
        code: reservation === "changed" ? "PASSWORD_CHANGED" : "RESET_PENDING",
      });
    }

    phase = "reserved";
    await services.updatePasswordOnce(uid, password);
    phase = "changed";
    await audit.update({
      result: "changed",
      changedAt: FieldValue.serverTimestamp(),
    });
    await auth.revokeRefreshTokens(uid);
    const completion = db.batch();
    completion.set(db.collection("studentCredentials").doc(studentId), {
      password: FieldValue.delete(),
      passwordUpdatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    completion.update(audit, {
      result: "reset",
      completedAt: FieldValue.serverTimestamp(),
    });
    completion.update(lock, { retryAfter: Date.now() + 30000 });
    await completion.commit();
    return reply(200, { ok: true });
  } catch (e) {
    if (phase === "changed") {
      return reply(202, { ok: false, code: "PASSWORD_CHANGED" });
    }
    if (phase === "reserved") {
      return reply(503, { ok: false, code: "RESET_NOT_CONFIRMED" });
    }
    const code = e instanceof Error ? e.message : "";
    if (code === "RATE_LIMIT") return reply(429, { ok: false, code });
    if (code === "FORBIDDEN") return reply(403, { ok: false, code });
    return reply(400, { ok: false, code: "RESET_NOT_STARTED" });
  }
}

const { before, after, test } = require("node:test");
const fs = require("node:fs");
const {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
} = require("@firebase/rules-unit-testing");
const {
  doc,
  getDocFromServer,
  setDoc,
  serverTimestamp,
  deleteDoc,
} = require("firebase/firestore");
let env;
before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-pakkom-apk",
    firestore: { rules: fs.readFileSync("tests/apk-rate-gate.rules", "utf8") },
  });
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    for (const code of ["MTK926", "ABC123"])
      await setDoc(doc(db, "apkAccessCodes", code), {
        active: true,
        startAt: Math.trunc(Date.now() - 60000),
        endAt: Math.trunc(Date.now() + 3600000),
      });
  });
});
after(async () => {
  if (env) await env.cleanup();
});
test("gate binds lookup to one code and prevents immediate retries", async () => {
  const db = env.authenticatedContext("student").firestore(),
    attempt = doc(db, "apkCodeAttempts", "student"),
    a = doc(db, "apkAccessCodes", "MTK926"),
    b = doc(db, "apkAccessCodes", "ABC123");
  await assertFails(getDocFromServer(a));
  await assertFails(
    setDoc(doc(db, "apkCodeAttempts", "other"), {
      code: "MTK926",
      at: serverTimestamp(),
    }),
  );
  await assertFails(setDoc(attempt, { code: "MTK926", at: new Date(0) }));
  await assertFails(
    setDoc(attempt, { code: "MTK926", at: serverTimestamp(), extra: true }),
  );
  await assertSucceeds(
    setDoc(attempt, { code: "MTK926", at: serverTimestamp() }),
  );
  await assertSucceeds(getDocFromServer(a));
  await assertFails(getDocFromServer(b));
  await assertFails(setDoc(attempt, { code: "ABC123", at: serverTimestamp() }));
  await assertFails(deleteDoc(attempt));
  await new Promise((r) => setTimeout(r, 6100));
  await assertSucceeds(
    setDoc(attempt, { code: "ABC123", at: serverTimestamp() }),
  );
  await assertSucceeds(getDocFromServer(b));
  await assertFails(getDocFromServer(a));
});

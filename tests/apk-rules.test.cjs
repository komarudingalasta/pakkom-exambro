const { before, after, test } = require("node:test");
const fs = require("node:fs");
const {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
} = require("@firebase/rules-unit-testing");
const {
  doc,
  getDoc,
  getDocs,
  collection,
  setDoc,
  updateDoc,
  serverTimestamp,
} = require("firebase/firestore");
let env;
const now = Date.now();
const record = (code, extra = {}) => ({
  code,
  title: "Test exam",
  url: "https://example.com/exam",
  startAt: now - 3600000,
  endAt: now + 3600000,
  active: true,
  ...extra,
});
before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-pakkom-apk",
    firestore: {
      rules: fs.readFileSync("tests/apk-rules-fixture.rules", "utf8"),
    },
  });
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    for (const [code, extra] of [
      ["MTK926", {}],
      ["EXP123", { startAt: now - 7200000, endAt: now - 3600000 }],
      ["OFF123", { active: false }],
      ["FUT123", { startAt: now + 3600000, endAt: now + 7200000 }],
    ])
      await setDoc(doc(db, "apkAccessCodes", code), record(code, extra));
  });
});
after(async () => {
  if (env) await env.cleanup();
});
test("authenticated student can get active code only", async () => {
  const db = env.authenticatedContext("student").firestore();
  await assertSucceeds(
    setDoc(doc(db, "apkCodeAttempts", "student"), {
      code: "MTK926",
      at: serverTimestamp(),
    }),
  );
  await assertSucceeds(getDoc(doc(db, "apkAccessCodes", "MTK926")));
  for (const code of ["EXP123", "OFF123", "FUT123", "BAD123"]) {
    const other = env.authenticatedContext("student" + code).firestore();
    await assertSucceeds(
      setDoc(doc(other, "apkCodeAttempts", "student" + code), {
        code,
        at: serverTimestamp(),
      }),
    );
    await assertFails(getDoc(doc(other, "apkAccessCodes", code)));
  }
  await assertFails(getDocs(collection(db, "apkAccessCodes")));
  await assertFails(
    setDoc(doc(db, "apkAccessCodes", "NEW123"), record("NEW123")),
  );
});
test("unauthenticated access denied", async () => {
  await assertFails(
    getDoc(
      doc(env.unauthenticatedContext().firestore(), "apkAccessCodes", "MTK926"),
    ),
  );
});
test("admin can create and revoke but not change destination", async () => {
  const db = env.authenticatedContext("admin", { admin: true }).firestore();
  const ref = doc(db, "apkAccessCodes", "ADM123");
  await assertSucceeds(setDoc(ref, record("ADM123")));
  await assertSucceeds(getDocs(collection(db, "apkAccessCodes")));
  await assertFails(updateDoc(ref, { url: "https://example.org" }));
  await assertSucceeds(updateDoc(ref, { active: false }));
  await assertSucceeds(updateDoc(ref, { active: true }));
});

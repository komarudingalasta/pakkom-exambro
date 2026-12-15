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
  setDoc,
  getDocs,
  collection,
  serverTimestamp,
} = require("firebase/firestore");
let env;
const now = Date.now(),
  record = {
    code: "MTK926",
    title: "Test",
    url: "https://example.com",
    startAt: now - 3600000,
    endAt: now + 3600000,
    active: true,
  };
before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-pakkom-apk",
    firestore: {
      rules: fs.readFileSync("tests/firestore.apk-integrated.rules", "utf8"),
    },
  });
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    await setDoc(doc(db, "admins", "teacher"), { role: "admin", active: true });
    await setDoc(doc(db, "studentIdentities", "student"), {
      studentId: "S1",
      active: true,
    });
    await setDoc(doc(db, "apkAccessCodes", "MTK926"), record);
  });
});
after(async () => {
  if (env) await env.cleanup();
});
test("real identity gates code lookup", async () => {
  const ref = (c) => doc(c.firestore(), "apkAccessCodes", "MTK926");
  await assertFails(
    getDoc(
      ref(
        env.authenticatedContext("anon", {
          firebase: { sign_in_provider: "anonymous" },
        }),
      ),
    ),
  );
  await assertFails(
    getDoc(
      ref(
        env.authenticatedContext("unknown", {
          firebase: { sign_in_provider: "password" },
        }),
      ),
    ),
  );
  const db = env
    .authenticatedContext("student", {
      firebase: { sign_in_provider: "password" },
    })
    .firestore();
  const link = doc(db, "apkAccessCodes", "MTK926");
  await assertFails(getDoc(link));
  await assertSucceeds(
    setDoc(doc(db, "apkCodeAttempts", "student"), {
      code: "MTK926",
      at: serverTimestamp(),
    }),
  );
  await assertSucceeds(getDoc(link));
  await assertFails(getDocs(collection(db, "apkAccessCodes")));
  const admin = env.authenticatedContext("teacher").firestore();
  await assertSucceeds(getDocs(collection(admin, "apkAccessCodes")));
});
test("anonymous access is denied throughout the candidate", async () => {
  const db = env
    .authenticatedContext("anon", {
      firebase: { sign_in_provider: "anonymous" },
    })
    .firestore();
  for (const name of [
    "admins",
    "studentIdentities",
    "students",
    "studentCredentials",
    "classes",
    "classCredentials",
    "examPublic",
    "examSecrets",
    "settings",
    "timeSync",
    "examAttempts",
    "examScores",
    "questionBank",
    "questionPackages",
    "taskRecaps",
    "internalExamSessions/anon/attempts",
    "internalExamQuestions",
    "internalQuestionSecrets",
    "teacherBooks",
    "teacherBooks/anon/records",
    "apkCodeAttempts",
    "apkAccessCodes",
  ]) {
    await assertFails(getDoc(doc(db, name, "anon")));
    await assertFails(getDocs(collection(db, name)));
  }
  await assertFails(
    setDoc(doc(db, "apkCodeAttempts", "anon"), {
      code: "MTK926",
      at: serverTimestamp(),
    }),
  );
  await assertFails(
    setDoc(doc(db, "students", "anon"), {
      approved: false,
      active: false,
      registrationSource: "self",
    }),
  );
});
test("old attempt cannot authorize a lookup", async () => {
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    await setDoc(doc(db, "studentIdentities", "late"), {
      studentId: "S2",
      active: true,
    });
    await setDoc(doc(db, "apkCodeAttempts", "late"), {
      code: "MTK926",
      at: new Date(Date.now() - 60000),
    });
  });
  const db = env
    .authenticatedContext("late", {
      firebase: { sign_in_provider: "password" },
    })
    .firestore();
  await assertFails(getDoc(doc(db, "apkAccessCodes", "MTK926")));
});

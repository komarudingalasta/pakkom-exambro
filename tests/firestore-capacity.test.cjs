const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {test} = require('node:test');
const {initializeTestEnvironment} = require('@firebase/rules-unit-testing');
const {doc, getDocFromServer, runTransaction, serverTimestamp, setDoc, Timestamp, writeBatch} = require('firebase/firestore');

test('isolated verified exam capacity', {timeout: 180000}, async () => {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  assert.equal(host, '127.0.0.1:8180', 'isolated emulator required');
  const env = await initializeTestEnvironment({
    projectId: 'demo-pakkom-v285',
    firestore: {rules: readFileSync('firestore.v285.candidate.rules', 'utf8')},
  });
  try {
    for (const count of [1, 10, 36, 100]) {
      const examId = 'load-' + count;
      const uids = Array.from({length: count}, (_, index) => examId + '-student-' + index);
      await env.withSecurityRulesDisabled(async context => {
        const db = context.firestore();
        const batch = writeBatch(db);
        batch.set(doc(db, 'examPublic', examId), {
          examType: 'internal', active: true, archived: false, allowedClasses: ['qa'],
          startAt: Timestamp.fromMillis(Date.now() - 60000),
          endAt: Timestamp.fromMillis(Date.now() + 300000),
        });
        for (const uid of uids) {
          batch.set(doc(db, 'studentIdentities', uid), {studentId: uid, active: true});
          batch.set(doc(db, 'students', uid), {classId: 'qa', active: true, approved: true});
        }
        await batch.commit();
      });
      let transactionAttempts = 0;
      const start = performance.now();
      const times = await Promise.all(uids.map(async (uid, index) => {
        const studentStart = performance.now();
        const db = env.authenticatedContext(uid, {firebase: {sign_in_provider: 'password'}}).firestore();
        const ref = doc(db, 'internalExamSessions', uid, 'attempts', examId);
        const answers = {question: index};
        const submissionId = crypto.randomUUID();
        await setDoc(ref, {studentId: uid, examId, status: 'in_progress', answers: {},
          startedAt: serverTimestamp(), updatedAt: serverTimestamp()});
        await runTransaction(db, async tx => {
          transactionAttempts++;
          assert.equal((await tx.get(ref)).data().status, 'in_progress');
          tx.update(ref, {answers, revision: 1, updatedAt: serverTimestamp()});
        });
        const submit = () => runTransaction(db, async tx => {
          transactionAttempts++;
          const session = (await tx.get(ref)).data();
          if (session.status === 'completed') {
            assert.equal(session.submissionId, submissionId);
            assert.deepEqual(session.answers, answers);
            return;
          }
          assert.equal(session.revision, 1);
          tx.update(ref, {status: 'completed', revision: 2, submissionId,
            completedAt: serverTimestamp(), updatedAt: serverTimestamp()});
        });
        await submit();
        await submit();
        const final = (await getDocFromServer(ref)).data();
        assert.deepEqual(final.answers, answers);
        assert.equal(final.submissionId, submissionId);
        assert.equal(final.revision, 2);
        return performance.now() - studentStart;
      }));
      times.sort((a, b) => a - b);
      console.log(JSON.stringify({students: count, verified: times.length,
        writes: count * 3, explicitReads: count * 4, transactionAttempts,
        elapsedMs: Math.round(performance.now() - start),
        p95Ms: Math.round(times[Math.ceil(times.length * 0.95) - 1])}));
    }
  } finally {
    await env.cleanup();
  }
});

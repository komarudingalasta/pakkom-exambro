const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {createServer} = require('node:http');
const {once} = require('node:events');
const {test} = require('node:test');
const {chromium, webkit, devices} = require('playwright');
const {initializeTestEnvironment} = require('@firebase/rules-unit-testing');
const {doc, getDoc, setDoc, Timestamp} = require('firebase/firestore');

const project = 'demo-pakkom-v285';
const origin = 'http://127.0.0.1:3035';
const password = 'IsolatedQA123!';
const authOrigin = 'http://127.0.0.1:9099';
const root = join(__dirname, '..');

async function createUser(email) {
  const response = await fetch(authOrigin + '/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo', {
    method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({email, password}),
  });
  assert.equal(response.ok, true);
  return (await response.json()).localId;
}

async function startFixture() {
  const config = `
    window.FIREBASE_CONFIG = { projectId: '${project}', apiKey: 'demo', authDomain: 'localhost' };
    firebase.initializeApp(window.FIREBASE_CONFIG);
    firebase.auth().useEmulator('${authOrigin}', {disableWarnings: true});
    // This isolated fixture exercises password auth without loading Google's OAuth iframe.
    const resolver = firebase.auth()._delegate._popupRedirectResolver;
    if (resolver) Object.defineProperty(resolver, '_shouldInitProactively', {value: false});
    firebase.firestore().settings({experimentalForceLongPolling: true});
    firebase.firestore().useEmulator('127.0.0.1', 8180);
  `;
  const html = readFileSync(join(root, 'index.html'), 'utf8')
    .replaceAll('https://www.gstatic.com/firebasejs/10.14.1/', '/');
  const sdk = join(require.resolve('firebase-compat-sdk/package.json'), '..');
  const server = createServer((req, res) => {
    const name = new URL(req.url, origin).pathname.slice(1);
    if (!name) return res.writeHead(200, {'content-type': 'text/html'}).end(html);
    if (name === 'config.js') return res.writeHead(200, {'content-type': 'application/javascript'}).end(config);
    if (/^firebase-(app|auth|firestore)-compat\.js$/.test(name)) {
      return res.writeHead(200, {'content-type': 'application/javascript'}).end(readFileSync(join(sdk, name)));
    }
    if (['app.js', 'style.css', 'offline-draft-store.js'].includes(name)) {
      const type = name.endsWith('.css') ? 'text/css' : 'application/javascript';
      return res.writeHead(200, {'content-type': type}).end(readFileSync(join(root, name)));
    }
    res.writeHead(404).end();
  });
  server.listen(3035, '127.0.0.1');
  await once(server, 'listening');
  return server;
}

async function restrictNetwork(context) {
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    return ['127.0.0.1:3035', '127.0.0.1:9099', '127.0.0.1:8180'].includes(url.host)
      ? route.continue() : route.abort();
  });
}

test('browser login, offline local answer, reload online and final submit', {timeout: 160000}, async t => {
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8180');
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099');
  const env = await initializeTestEnvironment({
    projectId: project, firestore: {rules: readFileSync(join(root, 'docs/firestore.production-baseline.rules'), 'utf8')},
  });
  const server = await startFixture();
  try {
    for (const [engine, browserType] of [['Chromium', chromium], ['WebKit', webkit]]) {
      for (const format of ['desktop', 'mobile']) {
        await t.test(engine + ' ' + format, {timeout: 35000}, async () => {
          const nid = String(Math.floor(Math.random() * 1000000000000));
          const email = 'student-' + Buffer.from(nid).toString('hex') + '@students.pakkom.invalid';
          const adminEmail = 'qa-admin-' + nid + '@example.test';
          const [uid, adminUid] = await Promise.all([createUser(email), createUser(adminEmail)]);
          const exam = 'exam-' + nid;
          const question = 'question-' + nid;
          const classId = 'qa-' + nid;
          await env.withSecurityRulesDisabled(async c => {
            const db = c.firestore();
            await Promise.all([
              setDoc(doc(db, 'admins', adminUid), {active: true, role: 'admin'}),
              setDoc(doc(db, 'classes', classId), {active: true}),
              setDoc(doc(db, 'students', uid), {nis: nid, classId, name: 'QA Siswa', active: true, approved: true}),
              setDoc(doc(db, 'studentIdentities', uid), {studentId: uid, active: true}),
              setDoc(doc(db, 'examPublic', exam), {name: 'QA Ujian', examType: 'internal', active: true,
                archived: false, allowedClasses: [classId], questionCount: 1,
                startAt: Timestamp.fromMillis(Date.now() - 60000), endAt: Timestamp.fromMillis(Date.now() + 300000)}),
              setDoc(doc(db, 'internalExamQuestions', question), {examId: exam, order: 1,
                type: 'multiple_choice', question: 'Pilih jawaban', options: ['A', 'B']}),
            ]);
          });
          const options = engine === 'Chromium' ? {channel: 'chromium'} :
            {executablePath: process.env.EXAMBRO_WEBKIT_EXECUTABLE};
          const browser = await browserType.launch(options);
          try {
            const device = format === 'mobile' ? devices[engine === 'WebKit' ? 'iPhone 13' : 'Pixel 7'] : {};
            const context = await browser.newContext(device);
            await restrictNetwork(context);
            const page = await context.newPage();
            page.setDefaultTimeout(10000);
            if (process.env.EXAMBRO_BROWSER_DEBUG) {
              page.on('console', message => console.log(message.type(), message.text()));
              page.on('pageerror', error => console.log(error.message));
              page.on('response', response => {
                if (/127.0.0.1:(9099|8180)/.test(response.url())) {
                  console.log(response.status(), new URL(response.url()).pathname);
                }
              });
              page.on('requestfailed', request => console.log(request.url(), request.failure()));
            }
            const login = async account => {
              await page.goto(origin);
              await page.locator('#unifiedAccount').fill(account).catch(async error => {
                console.log('BOOT', await page.locator('body').innerText());
                throw error;
              });
              await page.locator('#unifiedPass').fill(password);
              await page.locator('#unifiedLogin').click();
            };
            await login(adminEmail);
            await page.locator('.v21-dashboard h1').waitFor().catch(async error => {
              error.message += '\n' + await page.locator('body').innerText();
              throw error;
            });
            await context.clearCookies();
            await page.evaluate(async () => {
              await firebase.auth().signOut();
              localStorage.clear();
            });
            await login(nid);
            await page.locator('.exam-start').click();
            await page.locator('#beginExam').click();
            const choice = page.locator('#v27Question input[value="1"]');
            await choice.waitFor();
            await context.setOffline(true);
            await choice.check();
            await page.getByText('Tersimpan di perangkat', {exact: false}).waitFor();
            await context.setOffline(false);
            await page.reload();
            await page.locator('.exam-resume').click();
            assert.equal(await choice.isChecked(), true);
            let committed;
            if (format === 'mobile') {
              committed = new Promise((resolve, reject) => {
                void page.route('**/documents:commit', async route => {
                  if (!route.request().postData()?.includes('completedAt')) return route.fallback();
                  try {
                    const response = await route.fetch();
                    assert.equal(response.status(), 200);
                    await route.abort('failed');
                    resolve();
                  } catch (error) {
                    reject(error);
                  }
                });
              });
            }
            await page.locator('#v27Finish').click();
            await page.locator('#pakkomModalOk').click();
            if (committed) {
              await committed;
            } else {
              await page.getByText('Jawaban diterima server. Ujian selesai.').waitFor();
              await page.locator('#pakkomModalOk').click();
            }
            await page.reload();
            await page.getByText('Jawaban diterima server.', {exact: true}).waitFor();
            await page.locator('#topBack').click();
            await login(adminEmail);
            await page.getByRole('navigation', {name: 'Navigasi admin'}).getByRole('button', {name: 'Ujian', exact: true}).click();
            await page.getByRole('button', {name: 'Hasil pengerjaan', exact: false}).click();
            await page.locator('#resultTable').locator('tr, .result-student-card').filter({hasText: nid})
              .getByText('Sudah Ujian', {exact: true}).filter({visible: true}).waitFor();
            await env.withSecurityRulesDisabled(async c => {
              const final = (await getDoc(doc(c.firestore(), 'internalExamSessions', uid, 'attempts', exam))).data();
              assert.equal(final.status, 'completed');
              assert.deepEqual(final.answers, {[question]: 1});
              assert.ok(final.completedAt);
              assert.equal(final.submissionId, undefined);
            });
          } finally {
            await browser.close();
          }
        });
      }
    }
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await env.cleanup();
  }
});

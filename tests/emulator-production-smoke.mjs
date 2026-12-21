// Run against the isolated demo project with `node tests/emulator-production-smoke.mjs`.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { initializeApp as initializeAdminApp, deleteApp as deleteAdminApp } from 'firebase-admin/app';
import { getFirestore as getAdminFirestore } from 'firebase-admin/firestore';
import { initializeApp, deleteApp } from 'firebase/app';
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth } from 'firebase/auth';
import { connectFirestoreEmulator, doc, getDocFromServer, getFirestore, terminate, updateDoc } from 'firebase/firestore';
import { jsPDF } from 'jspdf';

const projectId = 'demo-thenijobs-audit';
const apiKey = 'demo-thenijobs-audit-api-key';
const origin = new URL(process.env.AUDIT_WEB_URL || 'http://127.0.0.1:15311');
assert.equal(origin.protocol, 'http:');
assert.equal(origin.hostname, '127.0.0.1');
assert.equal(process.env.FIREBASE_PROJECT_ID, projectId);
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:18080');
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:19099');
assert.equal(process.env.FIREBASE_STORAGE_EMULATOR_HOST, '127.0.0.1:19199');
const authOrigin = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`;
const suffix = randomUUID().slice(0, 8);
const adminApp = initializeAdminApp({ projectId });
const db = getAdminFirestore(adminApp);
const clients = [];

async function request(path, { token, body, method = 'GET', headers, form, redirect = 'error' } = {}) {
  const response = await fetch(new URL(path, origin), {
    method, redirect, signal: AbortSignal.timeout(90_000),
    headers: {
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
      ...headers,
    },
    body: body === undefined ? form : JSON.stringify(body),
  });
  const data = response.headers.get('content-type')?.includes('application/json') ? await response.json() : null;
  return { response, data, status: response.status };
}

async function actor(role) {
  const app = initializeApp({ projectId, apiKey }, `${role}-${randomUUID()}`);
  const auth = getAuth(app);
  connectAuthEmulator(auth, authOrigin, { disableWarnings: true });
  const firestore = getFirestore(app);
  connectFirestoreEmulator(firestore, '127.0.0.1', 18080);
  clients.push({ app, firestore });
  const { user } = await createUserWithEmailAndPassword(auth, `${app.name}@example.test`, randomUUID());
  await db.doc(`users/${user.uid}`).set({ role, status: 'active', displayName: role, email: user.email });
  return { actorUid: user.uid, token: await user.getIdToken(), firestore };
}

const expectStatus = (result, status) => assert.equal(result.status, status, result.data?.error);
const post = (path, token, body, headers) => request(path, { method: 'POST', token, body, headers });

try {
  const rules = await readFile(new URL('../firestore.rules', import.meta.url), 'utf8');
  const ruleResponse = await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/${projectId}:securityRules`, {
    method: 'PUT',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content: rules }] } }),
  });
  assert.ok(ruleResponse.ok, `Firestore emulator rules update: ${ruleResponse.status}`);

  const idToolkit = async (method, body) => fetch(`${authOrigin}/identitytoolkit.googleapis.com/v1/accounts:${method}?key=${apiKey}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const phoneNumber = `+91999${String(parseInt(suffix, 16) % 10_000_000).padStart(7, '0')}`;
  const sent = await idToolkit('sendVerificationCode', { phoneNumber });
  assert.equal(sent.status, 200);
  const { sessionInfo } = await sent.json();
  const codes = await fetch(`${authOrigin}/emulator/v1/projects/${projectId}/verificationCodes`);
  const code = (await codes.json()).verificationCodes.find((entry) => entry.sessionInfo === sessionInfo)?.code;
  assert.ok(code, 'Auth emulator supplied a verification code for this session');
  expectStatus(await post('/api/otp/verify', undefined, {}), 410);
  const rejected = await idToolkit('signInWithPhoneNumber', { sessionInfo, code: code === '111111' ? '222222' : '111111' });
  assert.equal(rejected.status, 400);
  const confirmed = await idToolkit('signInWithPhoneNumber', { sessionInfo, code });
  assert.equal(confirmed.status, 200);
  const seeker = await confirmed.json();
  const profileResponse = await post('/api/auth/select-role', seeker.idToken, { role: 'job_seeker' });
  expectStatus(profileResponse, 200);
  const seekerRef = db.doc(`seekerProfiles/${seeker.localId}`);
  assert.equal((await seekerRef.get()).data().phone, phoneNumber);
  assert.equal((await db.doc(`users/${seeker.localId}`).get()).data().isVerified, true);
  expectStatus(await request(`/api/profile/public/${seeker.localId}`), 404);
  console.log('PASS: emulator OTP rejects a wrong code and provisions a private, verified seeker after confirmation.');

  const owner = await actor('business_owner');
  const outsider = await actor('business_owner');
  const admin = await actor('admin');
  const companyName = `Audit Business ${suffix}`;
  const profile = {
    name: companyName, phone: '+919990000123', district: 'Theni',
    proofType: 'Registration', proofNumber: 'DEMO-PROOF',
    products: [{ id: 'audit-tool-kit', name: 'Audit tool kit', price: 100, description: 'Isolated marketplace fixture' }],
  };
  const company = await post('/api/companies/onboarding', owner.token, { profile });
  expectStatus(company, 200);
  const { companyId, slug } = company.data;
  const companyRef = db.doc(`companies/${companyId}`);
  const pendingCompany = (await companyRef.get()).data();
  assert.equal(pendingCompany.verificationStatus, 'pending');
  assert.equal(pendingCompany.proofNumber, undefined);
  assert.equal((await db.doc(`companyVerification/${companyId}`).get()).data().proofNumber, 'DEMO-PROOF');
  const productPath = `/marketplace/product/${slug}/audit-tool-kit`;
  const pendingProduct = await request(productPath, { headers: { 'User-Agent': 'Twitterbot/1.0' } });
  assert.ok([200, 404].includes(pendingProduct.status), `Pending product status: ${pendingProduct.status}`);
  const pendingProductHtml = await pendingProduct.response.text();
  assert.match(pendingProductHtml, /name="robots" content="noindex(?:, [^"]+)?"/);
  assert.doesNotMatch(pendingProductHtml, /"@type":"Product"/);
  const retriedCompany = await post('/api/companies/onboarding', owner.token, { profile });
  assert.equal(retriedCompany.data.companyId, companyId);
  assert.equal((await db.doc(`companySlugs/${slug}`).get()).data().companyId, companyId);
  const otherCompany = await post('/api/companies/onboarding', outsider.token, { profile });
  expectStatus(otherCompany, 200);
  assert.notEqual(otherCompany.data.slug, slug);
  assert.notEqual(otherCompany.data.companyId, companyId);
  await assert.rejects(getDocFromServer(doc(outsider.firestore, 'companyVerification', companyId)), { code: 'permission-denied' });

  const title = `Audit Technician ${suffix}`;
  const jobInput = { companyId, title, description: 'Perform equipment inspections and record results.', district: 'Theni' };
  expectStatus(await post('/api/jobs/create', owner.token, jobInput), 403);
  expectStatus(await post('/api/admin/business-approval', owner.token, { companyId }), 403);
  expectStatus(await post('/api/admin/business-approval', admin.token, { companyId }), 200);
  const trialRef = db.doc(`subscriptions/trial_${owner.actorUid}`);
  const trial = (await trialRef.get()).data();
  assert.equal(trial.companyId, companyId);
  assert.equal(trial.endDate.toMillis() - trial.startDate.toMillis(), 15 * 86_400_000);
  expectStatus(await post('/api/admin/business-approval', admin.token, { companyId }), 200);
  assert.equal((await trialRef.get()).data().endDate.toMillis(), trial.endDate.toMillis());
  expectStatus(await post('/api/subscription/request-trial', owner.token, { companyId }), 200);
  assert.equal((await trialRef.get()).data().endDate.toMillis(), trial.endDate.toMillis());
  expectStatus(await post('/api/jobs/create', outsider.token, jobInput), 403);
  const key = randomUUID();
  const posted = await post('/api/jobs/create', owner.token, jobInput, { 'x-idempotency-key': key });
  assert.ok(posted.response.ok, posted.data?.error);
  const jobId = posted.data.jobId;
  const retry = await post('/api/jobs/create', owner.token, jobInput, { 'x-idempotency-key': key });
  assert.equal(retry.data.jobId, jobId);
  const jobRef = db.doc(`jobs/${jobId}`);
  assert.equal((await jobRef.get()).data().status, 'pending');
  expectStatus(await post('/api/applications', seeker.idToken, { jobId }), 409);
  await updateDoc(doc(admin.firestore, 'jobs', jobId), { status: 'active', isActive: true, approvalStatus: 'approved', approval_status: 'approved' });
  console.log('PASS: company retry, slug collision, private proofs, admin approval, 15-day trial and idempotent job submission.');

  const sample = new jsPDF();
  sample.text('Isolated resume verification', 10, 10);
  const pdf = Buffer.from(sample.output('arraybuffer'));
  const upload = await request('/api/resumes', {
    token: seeker.idToken, method: 'POST', form: pdf,
    headers: { 'Content-Type': 'application/pdf', 'x-resume-name': 'Audit.pdf' },
  });
  expectStatus(upload, 201);
  const resumeUrl = `/api/resumes/${seeker.localId}/${upload.data.id}`;
  expectStatus(await request(resumeUrl), 401);
  expectStatus(await request(resumeUrl, { token: owner.token }), 404);
  const seekerDownload = await request(resumeUrl, { token: seeker.idToken });
  expectStatus(seekerDownload, 200);
  assert.deepEqual(Buffer.from(await seekerDownload.response.arrayBuffer()), pdf);
  const applications = await Promise.all([1, 2].map(() => post('/api/applications', seeker.idToken, { jobId })));
  assert.deepEqual(applications.map(({ status }) => status).sort(), [200, 201]);
  const applicationId = applications[0].data.applicationId;
  assert.equal(applications[1].data.applicationId, applicationId);
  const application = (await db.doc(`applications/${applicationId}`).get()).data();
  assert.equal(application.resumeUrl, resumeUrl);
  assert.equal((await jobRef.get()).data().applicationsCount, 1);
  assert.equal((await db.doc(`conversations/${application.chatId}`).get()).data().applicationId, applicationId);
  const alertPath = `notifications/application_${applicationId}`;
  assert.equal((await db.doc(alertPath).get()).data().userId, owner.actorUid);
  await updateDoc(doc(owner.firestore, alertPath), { read: true });
  assert.equal((await db.doc(alertPath).get()).data().read, true);
  const attachment = `${resumeUrl}?applicationId=${encodeURIComponent(applicationId)}`;
  const employerDownload = await request(attachment, { token: owner.token });
  expectStatus(employerDownload, 200);
  assert.deepEqual(Buffer.from(await employerDownload.response.arrayBuffer()), pdf);
  expectStatus(await request(attachment, { token: outsider.token }), 404);
  const patch = (token) => request('/api/applications', { token, method: 'PATCH', body: { applicationId, status: 'shortlisted' } });
  expectStatus(await patch(outsider.token), 403);
  expectStatus(await patch(owner.token), 200);
  expectStatus(await patch(owner.token), 200);
  const messages = await db.collection('notifications').where('userId', '==', seeker.localId).where('applicationId', '==', applicationId).get();
  assert.equal(messages.size, 1);
  assert.equal((await db.doc(`applications/${applicationId}`).get()).data().status, 'shortlisted');
  const deleted = await request(resumeUrl, { method: 'DELETE', token: seeker.idToken });
  expectStatus(deleted, 200);
  expectStatus(await request(attachment, { token: owner.token }), 404);
  console.log('PASS: PDFs round-trip; application, chat, notifications and unique applicant count are committed together.');

  expectStatus(await request(`/api/talent?companyId=${companyId}`, { token: outsider.token }), 403);
  const talent = await request(`/api/talent?companyId=${companyId}`, { token: owner.token });
  expectStatus(talent, 200);
  assert.equal(talent.data.showContact, false);
  const candidate = talent.data.candidates.find(({ id }) => id === seeker.localId);
  assert.ok(candidate);
  assert.equal(candidate.phone, '');
  assert.equal(candidate.email, '');
  assert.equal(candidate.resumeUrl, undefined);
  await seekerRef.update({ 'privacySettings.profileVisibility': 'private' });
  const privateTalent = await request(`/api/talent?companyId=${companyId}`, { token: owner.token });
  expectStatus(privateTalent, 200);
  assert.ok(!privateTalent.data.candidates.some(({ id }) => id === seeker.localId));
  const productPage = await request(productPath);
  expectStatus(productPage, 200);
  assert.match(await productPage.response.text(), /"@type":"Product"/);
  console.log('PASS: talent summaries hide contact and private candidates; approved marketplace items render Product metadata.');

  const pending = await db.collection('orders').count().get();
  const payments = await db.collection('payments').count().get();
  expectStatus(await post('/api/payment/create-order', undefined, { planSlug: 'standard', companyId }), 401);
  expectStatus(await post('/api/payment/create-order', owner.token, { planSlug: 'standard', companyId, amount: 1 }), 409);
  expectStatus(await post('/api/payment/create-order', owner.token, { planSlug: 'standard', companyId }), 503);
  expectStatus(await post('/api/payment/seeker-public-profile/create-order', owner.token, {}), 403);
  expectStatus(await post('/api/payment/seeker-public-profile/create-order', seeker.idToken, {}), 503);
  assert.equal((await seekerRef.get()).data().isPortfolioPublic, false);
  assert.equal((await db.collection('orders').count().get()).data().count, pending.data().count);
  assert.equal((await db.collection('payments').count().get()).data().count, payments.data().count);
  expectStatus(await request('/api/admin/database-cleanup', { token: admin.token }), 200);
  expectStatus(await post('/api/admin/database-cleanup', admin.token, {}), 410);
  console.log('PASS: billing fails closed without gateway configuration; retired bulk cleanup cannot modify data.');

  const archived = await post('/api/jobs/create', owner.token, { ...jobInput, title: `Audit Closed Job ${suffix}` });
  assert.ok(archived.response.ok, archived.data?.error);
  await db.doc(`jobs/${archived.data.jobId}`).update({ status: 'expired' });
  const jobPage = await request(`/jobs/${posted.data.slug}`);
  const jobHtml = await jobPage.response.text();
  assert.match(jobHtml, /"@type":"JobPosting"/);
  const detail = await request(`/jobs/${jobId}`, { redirect: 'manual', headers: { 'User-Agent': 'Twitterbot/1.0' } });
  expectStatus(detail, 308);
  assert.equal(new URL(detail.response.headers.get('location'), origin).pathname, `/jobs/${posted.data.slug}`);
  const expired = await request(`/jobs/${archived.data.slug}`);
  const expiredHtml = await expired.response.text();
  assert.match(expiredHtml, /name="robots" content="noindex, follow"/);
  assert.doesNotMatch(expiredHtml, /"@type":"JobPosting"/);
  const sitemap = await request('/sitemap.xml');
  expectStatus(sitemap, 200);
  const xml = await sitemap.response.text();
  assert.ok(xml.includes(`/jobs/${posted.data.slug}</loc>`));
  assert.ok(!xml.includes(`/jobs/${archived.data.slug}</loc>`));
  assert.ok(xml.includes(`/company/${slug}</loc>`));
  assert.ok(xml.includes(`${productPath}</loc>`));
  console.log('PASS: job ID redirects and expiry metadata; approved jobs, businesses and products enter the sitemap.');
} finally {
  await Promise.all(clients.map(async ({ firestore, app }) => { await terminate(firestore); await deleteApp(app); }));
  await db.terminate();
  await deleteAdminApp(adminApp);
}

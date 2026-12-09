// Dev only: drives the PRD §5/§6 flows through the real API, Keycloak and object storage.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const API = process.env.API ?? 'http://localhost:4000/api/v1';
// The API's log file, read for dev OTP codes (MAIL/SMS log adapters).
const LOG = process.env.API_LOG ?? 'api.log';
const KC_LOGIN = new URL('./kc-login.mjs', import.meta.url).pathname;
const token = (user, pass) => execFileSync('node', [KC_LOGIN, user, pass], { encoding: 'utf8' });
let failures = 0;

async function call(tok, method, path, body, expect) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { ...(tok ? { authorization: `Bearer ${tok}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'manual',
  });
  const text = await res.text();
  const json = text && res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text;
  const ok = expect === undefined ? res.ok : res.status === expect;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${method} ${path} -> ${res.status}${json?.code ? ` (${json.code})` : ''}`);
  if (!ok) { failures++; console.log('   ', typeof json === 'string' ? json.slice(0, 300) : JSON.stringify(json).slice(0, 600)); }
  return { status: res.status, json, headers: res.headers };
}

async function upload(tok, purpose, contentType, bytes, fileName) {
  const ticket = (await call(tok, 'POST', '/files/uploads', { purpose, contentType, sizeBytes: bytes.length, fileName })).json;
  const put = await fetch(ticket.uploadUrl, { method: 'PUT', headers: ticket.headers, body: bytes });
  console.log(`${put.ok ? 'PASS' : 'FAIL'} PUT presigned ${fileName} -> ${put.status}`);
  if (!put.ok) { failures++; console.log(await put.text()); }
  const done = (await call(tok, 'POST', `/files/${ticket.fileId}/complete`)).json;
  return done.id;
}

function lastOtp() {
  const matches = [...readFileSync(LOG, "utf8").matchAll(/(?:code|کوڈ): (\d{6})/g)];
  return matches.at(-1)?.[1];
}

/** Sign-up order is email, then phone, then profile (PRD §5): verify the phone first. */
async function verifyPhone(tok, phone) {
  await call(tok, 'POST', '/me/phone/verification', { phone }, 202);
  await new Promise((r) => setTimeout(r, 300)); // let the log adapter write the code
  return (await call(tok, 'POST', '/me/phone/verification/confirm', { code: lastOtp() })).json;
}

const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 1)]);
const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 2)]);
const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(300, 3)]);

const admin = token('superadmin@quranclass.local', 'Admin@12345');
const ustad = token('ustad.test@quranclass.local', 'Test@12345');
const student = token('student.test@quranclass.local', 'Test@12345');
const parent = token('parent.test@quranclass.local', 'Test@12345');
const minor = token('minor.test@quranclass.local', 'Test@12345');

console.log('\n== Super admin bootstrap and RBAC');
const adminMe = (await call(admin, 'GET', '/me')).json;
console.log('    roles', adminMe.roles, 'permissions', adminMe.permissions.length, 'onboarded', adminMe.onboarded);
await call(ustad, 'GET', '/admin/teacher-applications', undefined, 403);

console.log('\n== Phone OTP (before onboarding)');
await call(ustad, 'POST', '/me/phone/verification', { phone: '+92 300 1234567' }, 202);
await call(ustad, 'POST', '/me/phone/verification', { phone: '+923001234567' }, 429);
await call(ustad, 'POST', '/me/phone/verification/confirm', { code: '000000' === lastOtp() ? '111111' : '000000' }, 400);
const phoneMe = (await call(ustad, 'POST', '/me/phone/verification/confirm', { code: lastOtp() })).json;
console.log('    phone', phoneMe.phone, 'verified', phoneMe.phoneVerified);

console.log('\n== Onboarding');
const common = { country: 'PK', preferredLanguage: 'ur', timezone: 'Asia/Karachi', acceptTerms: true, acceptPrivacy: true, acceptMonitoring: true };
// Without a verified phone, sign-up stops at the phone step.
await call(minor, 'POST', '/me/onboarding', { ...common, accountType: 'STUDENT', dateOfBirth: '2012-03-01', learner: { learningObjective: 'QAIDA', currentLevel: 'BEGINNER' }, guardian: { fullName: 'Ali Raza', email: 'ali@example.com', phone: '+923001112233', relation: 'FATHER' } }, 409);
await verifyPhone(minor, '+923001110003');
await verifyPhone(student, '+923001110001');
await verifyPhone(parent, '+923001110002');
// Under the minimum self-registration age (students.minSelfRegistrationAge, 13 by default).
await call(minor, 'POST', '/me/onboarding', { ...common, accountType: 'STUDENT', dateOfBirth: '2020-03-01', learner: { learningObjective: 'QAIDA', currentLevel: 'BEGINNER' }, guardian: { fullName: 'Ali Raza', email: 'ali@example.com', phone: '+923001112233', relation: 'FATHER' } }, 400);
await call(minor, 'POST', '/me/onboarding', { ...common, accountType: 'STUDENT', dateOfBirth: '2012-03-01', learner: { learningObjective: 'QAIDA', currentLevel: 'BEGINNER' } }, 400);
await call(minor, 'POST', '/me/onboarding', { ...common, accountType: 'STUDENT', dateOfBirth: '2012-03-01', learner: { learningObjective: 'QAIDA', currentLevel: 'BEGINNER' }, guardian: { fullName: 'Ali Raza', email: 'ali@example.com', phone: '+923001112233', relation: 'FATHER' } });
const studentMe = (await call(student, 'POST', '/me/onboarding', { ...common, accountType: 'STUDENT', dateOfBirth: '1995-05-10', learner: { learningObjective: 'TAJWEED', currentLevel: 'INTERMEDIATE' } })).json;
console.log('    student roles', studentMe.roles, 'onboarded', studentMe.onboarded);
await call(student, 'POST', '/me/onboarding', { ...common, accountType: 'PARENT', dateOfBirth: '1995-05-10' }, 409);
await call(parent, 'POST', '/me/onboarding', { ...common, accountType: 'PARENT', dateOfBirth: '1985-01-20', gender: 'FEMALE' });
const child = (await call(parent, 'POST', '/me/children', { fullName: 'Zainab Malik', dateOfBirth: '2016-09-09', gender: 'FEMALE', relation: 'MOTHER', learningObjective: 'NAZRA', currentLevel: 'BEGINNER', acceptMonitoring: true }, 201)).json;
console.log('    child', child.fullName, child.id);
await call(student, 'GET', '/me/children', undefined, 403);
await call(ustad, 'POST', '/me/onboarding', { ...common, accountType: 'USTAD_APPLICANT', dateOfBirth: '1988-07-15', city: 'Lahore', gender: 'MALE' });

console.log('\n== Guardian confirmation for a minor (PRD §5, §28)');
let guardianView = (await call(minor, 'GET', '/me/guardian')).json;
console.log('    status', guardianView.status, 'request', guardianView.request?.state, 'email', guardianView.guardian?.emailHint);
await call(minor, 'POST', '/me/guardian/resend', undefined, 429);
await call(minor, 'PUT', '/me/guardian', { fullName: 'Ayesha Malik', email: 'minor.test@quranclass.local', phone: '+923001112244', relation: 'MOTHER' }, 400);
guardianView = (await call(minor, 'PUT', '/me/guardian', { fullName: 'Ayesha Malik', email: 'parent.test@quranclass.local', phone: '+923001112244', relation: 'MOTHER' })).json;
console.log('    new guardian', guardianView.guardian?.fullName, guardianView.request?.state);
const pending = (await call(parent, 'GET', '/me/guardian-requests')).json;
console.log('    parent sees', pending.length, 'request(s)');
await call(student, 'GET', '/me/guardian-requests').then((r) => console.log('    student sees', r.json.length));
const guardianRequest = pending.at(-1);
if (guardianRequest) {
  await call(student, 'POST', `/me/guardian-requests/${guardianRequest.id}/confirm`, undefined, 404);
  const decided = (await call(parent, 'POST', `/me/guardian-requests/${guardianRequest.id}/confirm`)).json;
  console.log('    decided', decided.state);
}
const minorMe = (await call(minor, 'GET', '/me')).json;
console.log('    minor guardianConsent', minorMe.guardianConsent);
const parentChildren = (await call(parent, 'GET', '/me/children')).json;
console.log('    parent children', parentChildren.map((c) => `${c.fullName}${c.hasLogin ? ' (own login)' : ''}`));
await call(null, 'GET', '/guardian-consents/not-a-token', undefined, 404);
await call(null, 'GET', '/guardian-consents/00000000-0000-7000-8000-000000000000.' + '0'.repeat(64), undefined, 404);

console.log('\n== Ustad application');
const app = (await call(ustad, 'POST', '/teacher-applications', { displayName: 'Ustad Ahmad Raza', gender: 'MALE' }, 201)).json;
await call(ustad, 'POST', '/teacher-applications', { displayName: 'Again', gender: 'MALE' }, 409);
await call(ustad, 'POST', `/teacher-applications/${app.id}/submit`, { acceptAgreement: true, acceptCodeOfConduct: true }, 400);
await call(ustad, 'PATCH', `/teacher-applications/${app.id}`, {
  cnic: '35202-1234567-1', institute: 'Jamia Ashrafia', yearsExperience: 8, experienceSummary: 'Teaching Nazra and Hifz since 2017.',
  specializations: ['NAZRA', 'TAJWEED', 'HIFZ'], languages: ['ur', 'en', 'ar'], ageGroups: ['CHILDREN', 'ADULTS'],
  expectedHourlyFeeMinor: 50000, expectedMonthlyFeeMinor: 600000, headline: 'Hafiz and Qari with Ijazah',
  bio: 'I teach Quran with Tajweed to children and adults.', references: [{ name: 'Mufti Usman', relation: 'Teacher', phone: '+923211234567' }],
});
const photo = await upload(ustad, 'TEACHER_DOCUMENT', 'image/png', png, 'photo.png');
const front = await upload(ustad, 'TEACHER_DOCUMENT', 'image/jpeg', jpg, 'cnic-front.jpg');
const back = await upload(ustad, 'TEACHER_DOCUMENT', 'image/jpeg', jpg, 'cnic-back.jpg');
const cert = await upload(ustad, 'TEACHER_DOCUMENT', 'application/pdf', pdf, 'ijazah.pdf');
// Wrong type: a PDF declared as PNG must be refused at completion.
const fake = await call(ustad, 'POST', '/files/uploads', { purpose: 'TEACHER_DOCUMENT', contentType: 'image/png', sizeBytes: pdf.length });
await fetch(fake.json.uploadUrl, { method: 'PUT', headers: fake.json.headers, body: pdf });
await call(ustad, 'POST', `/files/${fake.json.fileId}/complete`, undefined, 400);
await call(student, 'POST', `/teacher-applications/${app.id}/documents`, { type: 'PHOTO', fileId: photo }, 404);
await call(ustad, 'POST', `/teacher-applications/${app.id}/documents`, { type: 'PHOTO', fileId: photo }, 201);
await call(ustad, 'POST', `/teacher-applications/${app.id}/documents`, { type: 'CNIC_FRONT', fileId: front }, 201);
await call(ustad, 'POST', `/teacher-applications/${app.id}/documents`, { type: 'CNIC_BACK', fileId: back }, 201);
const withCert = (await call(ustad, 'POST', `/teacher-applications/${app.id}/documents`, { type: 'CERTIFICATE', fileId: cert }, 201)).json;
const certDoc = withCert.documents.find((d) => d.type === 'CERTIFICATE');
await call(ustad, 'POST', `/teacher-applications/${app.id}/qualifications`, { type: 'IJAZAH', title: 'Ijazah in Hafs', institution: 'Jamia Ashrafia', year: 2012, documentId: certDoc.id }, 201);
await call(ustad, 'POST', `/teacher-applications/${app.id}/qualifications`, { type: 'HAFIZ', title: 'Hifz ul Quran', year: 2005 }, 201);
await call(ustad, 'PUT', `/teacher-applications/${app.id}/payout-account`, { method: 'JAZZCASH', accountTitle: 'Ahmad Raza', accountNumber: '0300-1234567' });
const submitted = (await call(ustad, 'POST', `/teacher-applications/${app.id}/submit`, { acceptAgreement: true, acceptCodeOfConduct: true })).json;
console.log('    status', submitted.status, 'cnicLast4', submitted.cnicLast4, 'payout', submitted.payoutAccount?.accountLast4);
await call(ustad, 'PATCH', `/teacher-applications/${app.id}`, { bio: 'changed' }, 409);

console.log('\n== Staff review');
const list = (await call(admin, 'GET', '/admin/teacher-applications?status=SUBMITTED')).json;
console.log('    submitted count', list.items.length);
await call(admin, 'POST', `/admin/teachers/${app.teacherId}/approve`, { hourlyRateMinor: 50000 }, 409);
await call(admin, 'POST', `/admin/teacher-applications/${app.id}/start-review`);
const cnic = (await call(admin, 'GET', `/admin/teacher-applications/${app.id}/cnic`)).json;
console.log('    revealed cnic', cnic.cnic);
const docUrl = (await call(admin, 'GET', `/admin/teacher-applications/${app.id}/documents/${certDoc.id}/download`)).json;
const dl = await fetch(docUrl.url);
console.log(`${dl.ok ? 'PASS' : 'FAIL'} download document -> ${dl.status} ${(await dl.arrayBuffer()).byteLength} bytes`);
for (const d of submitted.documents) {
  await call(admin, 'POST', `/admin/teacher-applications/${app.id}/documents/${d.id}/review`, { status: 'ACCEPTED' });
}
for (const type of ['IDENTITY', 'DOCUMENTS', 'QUALIFICATIONS', 'REFERENCES', 'SAFEGUARDING']) {
  await call(admin, 'PUT', `/admin/teacher-applications/${app.id}/checks/${type}`, { result: 'PASSED' });
}
const interview = (await call(admin, 'POST', '/admin/interviews', {
  applicationId: app.id, interviewerId: adminMe.id, scheduledAt: new Date(Date.now() + 86_400_000).toISOString(), mode: 'IN_PLATFORM',
}, 201)).json;
const applicantView = (await call(ustad, 'GET', '/teacher-applications/me')).json;
console.log('    applicant sees interview', applicantView.interview?.status, 'status', applicantView.status);
const assessed = (await call(admin, 'POST', `/admin/interviews/${interview.id}/assessment`, {
  recitation: 90, tajweed: 85, teaching: 80, communication: 75, experience: 70, professionalism: 90, technical: 60,
  safeguardingPassed: true, recommendation: 'APPROVE', notes: 'Strong recitation.',
})).json;
console.log('    score', assessed.assessment.score, 'rank', assessed.assessment.rank);
await call(admin, 'POST', `/admin/teachers/${app.teacherId}/approve`, { rank: 'EXPERT', hourlyRateMinor: 50000 }, 400);
const approved = (await call(admin, 'POST', `/admin/teachers/${app.teacherId}/approve`, { hourlyRateMinor: 50000, monthlyRateMinor: 600000 })).json;
console.log('    teacher', approved.status, approved.rank);

console.log('\n== Agreement and publication');
let ustadMe = (await call(ustad, 'GET', '/me')).json;
console.log('    ustad roles', ustadMe.roles);
let pub = (await call(null, 'GET', '/teachers')).json;
console.log('    catalog before agreement', pub.items.length);
const own = (await call(ustad, 'POST', '/me/teacher-profile/agreement', { acceptAgreement: true })).json;
console.log('    own profile', own.status);
pub = (await call(null, 'GET', '/teachers?specialization=HIFZ&language=ur&trial=true')).json;
console.log('    catalog card', JSON.stringify(pub.items[0]));
const profile = (await call(null, 'GET', `/teachers/${app.teacherId}`)).json;
console.log('    qualifications', profile.qualifications.map((q) => q.type));
const photoRes = await call(null, 'GET', `/teachers/${app.teacherId}/photo`, undefined, 302);
const photoGet = await fetch(photoRes.headers.get('location'));
console.log(`${photoGet.ok ? 'PASS' : 'FAIL'} follow photo redirect -> ${photoGet.status}`);
await call(null, 'GET', '/teachers/00000000-0000-7000-8000-000000000000', undefined, 404);
await call(ustad, 'PATCH', '/me/teacher-profile', { acceptingBookings: false });
await call(admin, 'POST', `/admin/teachers/${app.teacherId}/suspend`, { reason: 'Quality review pending' });
pub = (await call(null, 'GET', '/teachers')).json;
console.log('    catalog while suspended', pub.items.length);
await call(admin, 'POST', `/admin/teachers/${app.teacherId}/reinstate`);

console.log('\n== Settings');
await call(admin, 'PUT', '/admin/settings/teachers.interviewScoring', { value: { weights: { recitation: 50, tajweed: 50, teaching: 0, communication: 0, experience: 0, professionalism: 0, technical: 1 }, thresholds: { certified: 60, advanced: 75, expert: 90 } } }, 400);
await call(admin, 'PUT', '/admin/settings/trial.enabled', { value: false });
pub = (await call(null, 'GET', '/teachers?trial=true')).json;
console.log('    trial filter with trials off', pub.items.length);
await call(admin, 'PUT', '/admin/settings/trial.enabled', { value: true });

console.log(`\n${failures === 0 ? 'ALL PASSED' : `${failures} FAILURE(S)`}`);

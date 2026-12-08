// Dev only: drives booking → payment → class → assessment → earnings → payout,
// plus cancellation/refund, support, notifications, reviews, reports and staff,
// through the real API, Keycloak, PostgreSQL, object storage and LiveKit webhooks.
// The class is simulated with signed webhooks, not real participants, so run the API
// with ATTENDANCE_RECONCILE=false or the LiveKit cross-check closes the fake joins.
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { AccessToken } from 'livekit-server-sdk';

const API = process.env.API ?? 'http://localhost:4000/api/v1';
const KC_LOGIN = new URL('./kc-login.mjs', import.meta.url).pathname;
const token = (user, pass) => execFileSync('node', [KC_LOGIN, user, pass], { encoding: 'utf8' });
const PG_CONTAINER = process.env.PG_CONTAINER ?? 'quranclass-postgres-1';
const PG_DB = process.env.PG_DB ?? 'quranclass_dev';
const sql = (q) => execFileSync('docker', ['exec', PG_CONTAINER, 'psql', '-U', 'quranclass', '-d', PG_DB, '-At', '-c', q], { encoding: 'utf8' }).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (ok, label, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${extra ? ` ${extra}` : ''}`); if (!ok) failures++; };

async function call(tok, method, path, body, expect, headers = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { ...(tok ? { authorization: `Bearer ${tok}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'manual',
  });
  const text = await res.text();
  const json = text && res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text;
  const ok = expect === undefined ? res.ok : res.status === expect;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${method} ${path} -> ${res.status}${json?.code ? ` (${json.code})` : ''}`);
  if (!ok) { failures++; console.log('   ', typeof json === 'string' ? json.slice(0, 300) : JSON.stringify(json).slice(0, 700)); }
  return { status: res.status, json, headers: res.headers };
}
const idem = () => ({ 'idempotency-key': randomUUID() });

async function upload(tok, purpose, contentType, bytes, fileName) {
  const ticket = (await call(tok, 'POST', '/files/uploads', { purpose, contentType, sizeBytes: bytes.length, fileName })).json;
  const put = await fetch(ticket.uploadUrl, { method: 'PUT', headers: ticket.headers, body: bytes });
  check(put.ok, `PUT presigned ${fileName}`, String(put.status));
  return (await call(tok, 'POST', `/files/${ticket.fileId}/complete`)).json.id;
}
const png = (seed) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(400, seed)]);

async function webhook(event) {
  const body = JSON.stringify(event);
  const at = new AccessToken('devkey', 'quranclass-livekit-dev-secret-0123456789');
  at.sha256 = createHash('sha256').update(body).digest('base64');
  const res = await fetch(`${API}/webhooks/livekit`, { method: 'POST', headers: { 'content-type': 'application/webhook+json', authorization: await at.toJwt() }, body });
  check(res.ok, `webhook ${event.event} ${event.participant?.identity?.slice(0, 8) ?? ''}`, String(res.status));
}

async function waitFor(label, fn, timeoutMs = 90_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await fn()) { check(true, label, `(${Math.round((Date.now() - start) / 1000)}s)`); return true; }
    await sleep(1500);
  }
  check(false, label, '(timed out)');
  return false;
}

// Karachi wall time → ISO instant.
const pkt = (daysAhead, hour, minute = 0) => {
  const d = new Date(Date.now() + daysAhead * 86_400_000);
  const ymd = new Date(d.getTime() + 5 * 3_600_000).toISOString().slice(0, 10);
  return new Date(`${ymd}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00+05:00`).toISOString();
};
// Dev fixture: sessions an aborted run leaves around "now" are moved this many
// days back, a different number on each run so they never collide.
const run = Math.floor(Date.now() / 60_000) % 3650;
const pktDate = (daysAhead) => new Date(Date.now() + daysAhead * 86_400_000 + 5 * 3_600_000).toISOString().slice(0, 10);

const admin = token('superadmin@quranclass.local', 'Admin@12345');
const ustad = token('ustad.test@quranclass.local', 'Test@12345');
const student = token('student.test@quranclass.local', 'Test@12345');
const parent = token('parent.test@quranclass.local', 'Test@12345');

const ustadMe = (await call(ustad, 'GET', '/me')).json;
const studentMe = (await call(student, 'GET', '/me')).json;
const teacherId = sql(`select id from teacher_profiles where user_id='${ustadMe.id}'`);
const studentId = sql(`select id from student_profiles where user_id='${studentMe.id}'`);
const parentMe = (await call(parent, 'GET', '/me')).json;
// An active, unarchived child of this parent (archived or closed children cannot be booked).
const childId = sql(`select s.id from student_profiles s join users u on u.id=s.user_id join guardian_students gs on gs.student_id=s.id join guardian_profiles g on g.id=gs.guardian_id where u.keycloak_id is null and u.status='ACTIVE' and s.archived_at is null and g.user_id='${parentMe.id}' order by s.created_at limit 1`);
// Dev fixture: payers need a verified phone to book (PRD §5, AC-01). e2e-onboarding verifies them through OTP.
sql(`update users set phone = coalesce(phone, '+9230011100' || lpad((abs(hashtext(id::text)) % 100)::text, 2, '0')), phone_verified_at = coalesce(phone_verified_at, now()) where id in ('${studentMe.id}', '${parentMe.id}')`);
console.log('    teacher', teacherId, 'student', studentId, 'child', childId);

// Book wall times (:30) that earlier runs left free, so the script can be repeated.
const busy = (where) => Number(sql(`select count(*) from class_sessions where status not in ('CANCELLED','RESCHEDULED') and (teacher_id='${teacherId}' or student_id in ('${studentId}','${childId}')) and ${where}`));
const singleHour = [6, 7, 8, 9, 10, 11, 12, 13].find((h) => busy(`tstzrange(starts_at, ends_at) && tstzrange('${pkt(2, h, 30)}'::timestamptz, '${pkt(2, h, 30)}'::timestamptz + interval '30 minutes')`) === 0);
const monthlyHour = [14, 15, 16, 17, 18, 19, 20, 21].find((h) => busy(`starts_at > now() and to_char(starts_at at time zone 'Asia/Karachi', 'HH24:MI') = '${String(h).padStart(2, '0')}:30'`) === 0);
if (singleHour === undefined || monthlyHour === undefined) throw new Error('No free test hour left: cancel old dev bookings first.');
console.log('    single class at', singleHour + ':30 PKT, monthly at', monthlyHour + ':30 PKT');

console.log('\n== Ustad availability (PRD §8)');
await call(ustad, 'PATCH', '/me/teacher-profile', { acceptingBookings: true });
const windows = [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, startMinute: 6 * 60, endMinute: 23 * 60 }));
await call(ustad, 'PUT', '/me/availability', { timezone: 'Asia/Karachi', windows });
// Leave over booked classes must be confirmed (PRD §20): earlier runs leave classes in this window.
await call(ustad, 'POST', '/me/availability/exceptions', { kind: 'LEAVE', startsAt: pkt(20, 6), endsAt: pkt(21, 23), reason: 'Family event', acknowledgeConflicts: true }, 201);
const slots = (await call(null, 'GET', `/teachers/${teacherId}/availability?from=${pkt(2, 0)}&to=${pkt(3, 0)}&duration=30`)).json;
console.log('    free slots', JSON.stringify(slots).slice(0, 160));

console.log('\n== Catalog and quote');
const packages = (await call(null, 'GET', '/packages')).json;
const pkg = (key) => (packages.items ?? packages).find((p) => p.key === key);
await call(admin, 'POST', '/admin/coupons', { code: `WELCOME${Date.now() % 100000}`, kind: 'PERCENT', percentBasisPoints: 1000, bookingTypes: [], perUserLimit: 1 }, 201).then((r) => (globalThis.coupon = r.json?.code));
const quote = (await call(student, 'GET', `/bookings/quote?teacherId=${teacherId}&packageId=${pkg('single-30').id}&couponCode=${globalThis.coupon}`)).json;
console.log('    quote', JSON.stringify(quote).slice(0, 220));

console.log('\n== Student books a single class with a coupon (request → accept → agreement → pay → verify)');
const studentStart = pkt(2, singleHour, 30);
const createBody = { teacherId, packageId: pkg('single-30').id, specialization: 'TAJWEED', level: 'INTERMEDIATE', timezone: 'Asia/Karachi', sessionStarts: [studentStart], couponCode: globalThis.coupon, message: 'Tajweed of Surah Al-Mulk' };
await call(student, 'POST', '/bookings', { ...createBody, specialization: 'QAIDA' }, 400, idem());
// A minor never books alone: their guardian books and pays for them (PRD §3).
const minor = token('minor.test@quranclass.local', 'Test@12345');
await call(minor, 'POST', '/bookings', { ...createBody, couponCode: undefined }, 403, idem());
const key = idem();
const request = (await call(student, 'POST', '/bookings', createBody, 201, key)).json;
const replay = await call(student, 'POST', '/bookings', createBody, 201, key);
check(replay.headers.get('idempotent-replay') === 'true' && replay.json.id === request.id, 'idempotent replay returns the same request');
await call(student, 'POST', '/bookings', createBody, 409, idem());
await call(ustad, 'GET', '/bookings/requests/incoming');
const accepted = (await call(ustad, 'POST', `/bookings/requests/${request.id}/accept`, undefined, undefined)).json;
const bookingId = accepted.bookingId ?? accepted.booking?.id ?? accepted.id;
console.log('    booking', bookingId, JSON.stringify(accepted).slice(0, 200));
const booking = (await call(student, 'GET', `/bookings/${bookingId}`)).json;
console.log('    status', booking.status, 'invoice', JSON.stringify(booking.invoice ?? booking.invoices ?? '').slice(0, 160));
await call(student, 'GET', `/bookings/${bookingId}/agreement`);
await call(student, 'POST', `/bookings/${bookingId}/agreement/accept`);
const invoiceId = sql(`select id from invoices where booking_id='${bookingId}' order by created_at limit 1`);
const invoice = (await call(student, 'GET', `/invoices/${invoiceId}`)).json;
console.log('    invoice', invoice.number, 'subtotal', invoice.subtotalMinor, 'discount', invoice.discountMinor, 'total', invoice.totalMinor);
await call(null, 'GET', '/payment-accounts');
const proof = await upload(student, 'PAYMENT_PROOF', 'image/png', png(7), 'proof.png');
const txRef = `JC${Date.now()}`;
await call(student, 'POST', '/payments/proof', { invoiceId, method: 'JAZZCASH', transactionRef: txRef, amountMinor: invoice.totalMinor + 1, paidAt: new Date().toISOString(), proofFileId: proof }, 400, idem());
const payment = (await call(student, 'POST', '/payments/proof', { invoiceId, method: 'JAZZCASH', transactionRef: txRef, amountMinor: invoice.totalMinor, paidAt: new Date().toISOString(), proofFileId: proof }, 201, idem())).json;
await call(admin, 'GET', '/admin/payments?status=PENDING_VERIFICATION');
await call(admin, 'GET', `/admin/payments/${payment.id}`);
await call(admin, 'POST', `/admin/payments/${payment.id}/verify`, { receivedAmountMinor: invoice.totalMinor - 1, statementRef: 'JC-STATEMENT-1' }, 400);
await call(admin, 'POST', `/admin/payments/${payment.id}/verify`, { receivedAmountMinor: invoice.totalMinor, statementRef: 'JC-STATEMENT-1' });
await waitFor('booking CONFIRMED after verification', async () => sql(`select status from bookings where id='${bookingId}'`) === 'CONFIRMED');
check(sql(`select string_agg(status::text, ',') from class_sessions where booking_id='${bookingId}'`) === 'SCHEDULED', 'session SCHEDULED');

console.log('\n== Parent books monthly classes for a child (payment rejected, then resubmitted)');
const parentBody = { teacherId, studentId: childId, packageId: pkg('monthly-3x30').id, specialization: 'NAZRA', level: 'BEGINNER', timezone: 'Asia/Karachi', startDate: pktDate(3), weeklySlots: [1, 3, 5].map((weekday) => ({ weekday, startMinute: monthlyHour * 60 + 30 })) };
const preq = (await call(parent, 'POST', '/bookings', parentBody, 201, idem())).json;
const pacc = (await call(ustad, 'POST', `/bookings/requests/${preq.id}/accept`)).json;
const pBookingId = pacc.bookingId ?? pacc.booking?.id ?? pacc.id;
await call(parent, 'POST', `/bookings/${pBookingId}/agreement/accept`);
const pInvoiceId = sql(`select id from invoices where booking_id='${pBookingId}' order by created_at limit 1`);
const pInvoice = (await call(parent, 'GET', `/invoices/${pInvoiceId}`)).json;
console.log('    monthly invoice total', pInvoice.totalMinor, 'sessions', sql(`select count(*) from class_sessions where booking_id='${pBookingId}'`));
const pProof = await upload(parent, 'PAYMENT_PROOF', 'image/png', png(9), 'bank.png');
const pPay = (await call(parent, 'POST', '/payments/proof', { invoiceId: pInvoiceId, method: 'BANK_TRANSFER', transactionRef: `BT${Date.now()}`, amountMinor: pInvoice.totalMinor, paidAt: new Date().toISOString(), proofFileId: pProof }, 201, idem())).json;
await call(admin, 'POST', `/admin/payments/${pPay.id}/reject`, { reason: 'Not found on the bank statement' });
check(sql(`select status from invoices where id='${pInvoiceId}'`) === 'UNPAID', 'invoice back to UNPAID after rejection');
const pProof2 = await upload(parent, 'PAYMENT_PROOF', 'image/png', png(11), 'bank2.png');
const pPay2 = (await call(parent, 'POST', '/payments/proof', { invoiceId: pInvoiceId, method: 'BANK_TRANSFER', transactionRef: `BT${Date.now()}b`, amountMinor: pInvoice.totalMinor, paidAt: new Date().toISOString(), proofFileId: pProof2 }, 201, idem())).json;
await call(admin, 'POST', `/admin/payments/${pPay2.id}/verify`, { receivedAmountMinor: pInvoice.totalMinor, statementRef: 'HBL-2026-12-07' });
await waitFor('monthly booking CONFIRMED', async () => sql(`select status from bookings where id='${pBookingId}'`) === 'CONFIRMED');

console.log('\n== No double booking (AC-10)');
const childFirst = sql(`select starts_at from class_sessions where booking_id='${pBookingId}' order by starts_at limit 1`);
await call(student, 'POST', '/bookings', { ...createBody, couponCode: undefined, sessionStarts: [new Date(childFirst.replace(' ', 'T').replace(/\+00$/, 'Z')).toISOString()] }, 409, idem());
try {
  sql(`insert into class_sessions (id, booking_id, teacher_id, student_id, status, starts_at, ends_at, duration_minutes, updated_at) select gen_random_uuid(), booking_id, teacher_id, '${studentId}', 'SCHEDULED', starts_at, ends_at, 30, now() from class_sessions where booking_id='${pBookingId}' limit 1`);
  check(false, 'database rejects an overlapping session');
} catch (e) { check(String(e.stderr ?? e).includes('class_sessions_teacher_no_overlap'), 'database rejects an overlapping session'); }

console.log('\n== Live class: join, moderation, webhooks, attendance (PRD §10–§12)');
const sessionId = sql(`select id from class_sessions where booking_id='${bookingId}' limit 1`);
// Dev fixture: move sessions an earlier aborted run left around "now" out of the way.
sql(`update class_sessions set starts_at = starts_at - interval '1 day' * ${run + 1}, ends_at = ends_at - interval '1 day' * ${run + 1} where id <> '${sessionId}' and (teacher_id = '${teacherId}' or student_id = '${studentId}') and tstzrange(starts_at, ends_at) && tstzrange(now() - interval '40 minutes', now() + interval '40 minutes')`);
sql(`update class_sessions set starts_at = now() - interval '2 minutes', ends_at = now() + interval '28 minutes' where id='${sessionId}'`);
await call(student, 'GET', '/classes/upcoming');
const joinS = (await call(student, 'POST', `/classes/${sessionId}/join-token`, undefined, 200)).json;
const joinU = (await call(ustad, 'POST', `/classes/${sessionId}/join-token`, undefined, 200)).json;
check(Boolean(joinS.token && joinS.url && joinS.monitoringNotice === true), 'join token with monitoring notice', joinS.url);
await call(parent, 'POST', `/classes/${sessionId}/join-token`, undefined, 404);
await call(ustad, 'PUT', `/classes/${sessionId}/lesson`, { lessonType: 'SABAQ', surahNumber: 67, fromAyah: 1, toAyah: 10, page: 562, instructions: 'Focus on ghunnah and madd' });
await call(student, 'GET', `/classes/${sessionId}/lesson`);
const room = `session-${sessionId}`;
// LiveKit participant SIDs are unique per connection (unique index on sid + type).
const sidU = `PA_u${randomUUID().slice(0, 8)}`;
const sidS = `PA_s${randomUUID().slice(0, 8)}`;
const nowS = Math.floor(Date.now() / 1000);
const startS = Number(sql(`select extract(epoch from starts_at)::bigint from class_sessions where id='${sessionId}'`));
await webhook({ event: 'participant_joined', id: `EV_${randomUUID()}`, createdAt: String(startS + 30), room: { name: room }, participant: { sid: sidU, identity: ustadMe.id, joinedAtMs: String((startS + 30) * 1000) } });
await webhook({ event: 'participant_joined', id: `EV_${randomUUID()}`, createdAt: String(startS + 60), room: { name: room }, participant: { sid: sidS, identity: studentMe.id, joinedAtMs: String((startS + 60) * 1000) } });
await waitFor('session IN_PROGRESS', async () => sql(`select status from class_sessions where id='${sessionId}'`) === 'IN_PROGRESS', 10_000);
const live = (await call(admin, 'GET', '/admin/classes/live')).json;
console.log('    live board', JSON.stringify(live).slice(0, 160));
await call(admin, 'POST', `/admin/classes/${sessionId}/observe`, { reason: 'short' }, 400);
const obs = (await call(admin, 'POST', `/admin/classes/${sessionId}/observe`, { reason: 'Routine quality check of a new Ustad' })).json;
check(Boolean(obs.token), 'observer token issued after the monitoring log');
check(sql(`select count(*) from monitoring_logs where session_id='${sessionId}'`) === '1', 'monitoring log with reason recorded');
await call(student, 'POST', `/classes/${sessionId}/quality`, { samples: [{ sampledAt: new Date().toISOString(), rttMs: 80, jitterMs: 12, packetLossBp: 150, audioBitrateKbps: 48, quality: 'good', audioOnly: true }] }, 202);
// Move the class into the past; the left events close it.
sql(`update class_sessions set starts_at = now() - interval '31 minutes', ends_at = now() - interval '1 minute' where id='${sessionId}'`);
sql(`update connection_events set occurred_at = (select starts_at from class_sessions where id='${sessionId}') + interval '30 seconds' where session_id='${sessionId}'`);
await webhook({ event: 'participant_left', id: `EV_${randomUUID()}`, createdAt: String(nowS - 60), room: { name: room }, participant: { sid: sidS, identity: studentMe.id } });
await webhook({ event: 'participant_left', id: `EV_${randomUUID()}`, createdAt: String(nowS - 60), room: { name: room }, participant: { sid: sidU, identity: ustadMe.id } });
await waitFor('attendance finalized COMPLETED', async () => sql(`select status from class_sessions where id='${sessionId}'`) === 'COMPLETED', 60_000);
console.log('    attendance', sql(`select overlap_seconds, interruptions, teacher_late_seconds, student_late_seconds from class_sessions where id='${sessionId}'`));
await waitFor('earning recorded for the session', async () => sql(`select count(*) from teacher_earnings where session_id='${sessionId}'`) === '1', 30_000);
console.log('    earning', sql(`select gross_minor, commission_basis_points, commission_minor, net_minor, status from teacher_earnings where session_id='${sessionId}'`));

console.log('\n== Assessment and progress (PRD §14)');
await call(ustad, 'POST', `/classes/${sessionId}/assessment`, { recitationMistakes: 2, hesitations: 1, tajweedMistakes: 3, teacherPrompts: 1, fluency: 4, pronunciation: 4, memorizationAccuracy: 5, preparation: 4, lessonType: 'SABAQ', completedSurah: 67, completedFromAyah: 1, completedToAyah: 10, result: 'PASSED', homework: 'Revise 67:1-10 five times', nextLesson: '67:11-20', mistakes: [{ surahNumber: 67, ayahNumber: 3, kind: 'TAJWEED', note: 'Ikhfa' }] }, 200);
const progress = (await call(student, 'GET', `/students/${studentId}/progress`)).json;
console.log('    progress', JSON.stringify(progress.totals ?? progress).slice(0, 240));
await call(student, 'PATCH', `/classes/${sessionId}/assessment`, { notes: 'student edit', reason: 'try' }, 403);

console.log('\n== Earnings, withdrawal and payout (PRD §9)');
sql(`update teacher_earnings set available_at = now() - interval '1 minute' where session_id='${sessionId}'`);
sql(`update teacher_earnings set status='AVAILABLE' where session_id='${sessionId}' and status='PENDING'`);
const summary = (await call(ustad, 'GET', '/me/earnings/summary')).json;
console.log('    summary', JSON.stringify(summary));
const payoutAccountId = sql(`select id from payout_accounts where teacher_id='${teacherId}' limit 1`);
const available = summary.availableMinor ?? summary.available;
sql(`update system_settings set value='1' where key='finance.minPayoutMinor'`);
await call(admin, 'PUT', '/admin/settings/finance.minPayoutMinor', { value: 1 });
// Dev fixture: one withdrawal per settlement cycle, so move earlier runs' payouts out of this cycle.
sql(`update payouts set cycle_key = cycle_key || '-e2e' where teacher_id='${teacherId}' and cycle_key is not null and cycle_key not like '%-e2e'`);
const payout = (await call(ustad, 'POST', '/withdrawals', { payoutAccountId, amountMinor: available }, 201, idem())).json;
await call(admin, 'POST', `/admin/payouts/${payout.id}/approve`);
await call(admin, 'POST', `/admin/payouts/${payout.id}/mark-paid`, { reference: 'IBFT-778899' });
check(sql(`select status from teacher_earnings where session_id='${sessionId}'`) === 'PAID', 'earning PAID');

console.log('\n== Cancellation and refund (PRD §20)');
const cancel = (await call(parent, 'POST', `/bookings/${pBookingId}/cancel-request`, { reasonCategory: 'SCHEDULE_CONFLICT', details: 'School timings changed for my daughter.' }, 201, idem())).json;
const preview = (await call(admin, 'GET', `/admin/cancellations/${cancel.id}`)).json;
console.log('    preview', JSON.stringify(preview.preview ?? preview).slice(0, 220));
await call(admin, 'POST', `/admin/cancellations/${cancel.id}/approve`, { note: 'Approved per agreement' });
await waitFor('monthly booking CANCELLED and sessions cancelled', async () => sql(`select status from bookings where id='${pBookingId}'`) === 'CANCELLED' && sql(`select count(*) from class_sessions where booking_id='${pBookingId}' and status <> 'CANCELLED'`) === '0', 15_000);
const refundId = sql(`select id from refunds where invoice_id='${pInvoiceId}' limit 1`);
if (refundId) {
  await call(admin, 'POST', `/admin/refunds/${refundId}/mark-paid`, { method: 'BANK_TRANSFER', reference: 'REF-1122' });
  console.log('    invoice after refund', sql(`select status, refunded_minor, total_minor from invoices where id='${pInvoiceId}'`));
} else check(false, 'refund created');

console.log('\n== Ledger integrity');
const tb = (await call(admin, 'GET', '/admin/ledger/trial-balance')).json;
console.log('    trial balance', JSON.stringify(tb).slice(0, 300));
check(sql(`select coalesce(sum(amount_minor),0) from ledger_entries`) === '0', 'ledger sums to zero');
try { sql(`update ledger_entries set amount_minor = amount_minor where false`); check(false, 'ledger append-only'); } catch (e) { check(String(e.stderr ?? e).includes('append-only'), 'ledger append-only'); }

console.log('\n== Support, notifications, email');
const ticket = (await call(student, 'POST', '/support/tickets', { category: 'TECHNICAL', subject: 'Audio cut out once', body: 'My audio dropped for a few seconds during class.' }, 201)).json;
await call(admin, 'POST', `/admin/support/tickets/${ticket.id}/messages`, { body: 'Thanks, we checked the call quality report.', internal: false }, 201);
await call(admin, 'POST', `/admin/support/tickets/${ticket.id}/messages`, { body: 'Internal: network jitter from ISP.', internal: true }, 201);
const t = (await call(student, 'GET', `/support/tickets/${ticket.id}`)).json;
check((t.messages ?? []).every((m) => !m.internal) && (t.messages ?? []).length === 2, 'requester sees replies, not internal notes');
await sleep(8000);
const unread = (await call(student, 'GET', '/notifications/unread-count')).json;
console.log('    student unread', JSON.stringify(unread));
const mail = await (await fetch('http://localhost:8026/api/v1/messages')).json();
check(mail.total > 0, 'emails delivered to Mailpit', String(mail.total));
console.log('    outbox pending', sql(`select count(*) from outbox_events where processed_at is null`), 'failed deliveries', sql(`select count(*) from delivery_logs where status='FAILED'`));

console.log('\n== Reviews, certificates, reports, staff');
await call(admin, 'PUT', '/admin/feature-flags/reviews', { enabled: true });
await call(admin, 'PUT', '/admin/settings/reviews.minCompletedSessions', { value: 50 });
await call(student, 'POST', `/bookings/${bookingId}/review`, { rating: 5, teachingQuality: 5, quranKnowledge: 5, communication: 4, punctuality: 5, professionalism: 5, comment: 'Patient and precise.' }, 409);
await call(admin, 'PUT', '/admin/settings/reviews.minCompletedSessions', { value: 1 });
await call(student, 'POST', `/bookings/${bookingId}/review`, { rating: 5, teachingQuality: 5, quranKnowledge: 5, communication: 4, punctuality: 5, professionalism: 5, comment: 'Patient and precise.' }, 201);
await call(null, 'GET', `/teachers/${teacherId}/reviews`);
await call(admin, 'PUT', '/admin/settings/reviews.minCompletedSessions', { value: 2 });
const cert = (await call(ustad, 'POST', '/certificates', { studentId, kind: 'TAJWEED_COMPLETION', title: 'Tajweed Foundations' }, 201)).json;
await call(admin, 'POST', `/admin/certificates/${cert.id}/approve`, {});
const code = sql(`select verification_code from certificates where id='${cert.id}'`);
await call(null, 'GET', `/certificates/verify/${code}`);
await call(admin, 'GET', '/admin/reports/overview');
await call(admin, 'GET', '/admin/reports/finance');
await call(admin, 'GET', '/admin/reports/classes');
await call(admin, 'POST', '/admin/staff/invite', { email: `finance.${Date.now() % 100000}@quranclass.local`, fullName: 'Finance Officer', roles: ['finance_manager'] }, 201);
await call(admin, 'GET', '/admin/audit-logs?limit=5');

console.log(`\n${failures === 0 ? 'ALL PASSED' : `${failures} FAILURE(S)`}`);
process.exit(failures === 0 ? 0 : 1);

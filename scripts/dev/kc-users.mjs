// Dev only: creates verified test users in the quranclass realm via the master admin.
const base = 'http://localhost:8180';
const tokenRes = await fetch(`${base}/realms/master/protocol/openid-connect/token`, {
  method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ grant_type: 'password', client_id: 'admin-cli', username: 'admin', password: 'admin' }),
});
const { access_token } = await tokenRes.json();
const auth = { authorization: `Bearer ${access_token}`, 'content-type': 'application/json' };
for (const [email, first, last] of [
  ['ustad.test@quranclass.local', 'Ahmad', 'Raza'],
  ['student.test@quranclass.local', 'Bilal', 'Khan'],
  ['parent.test@quranclass.local', 'Ayesha', 'Malik'],
  ['minor.test@quranclass.local', 'Hamza', 'Ali'],
]) {
  const res = await fetch(`${base}/admin/realms/quranclass/users`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({
      username: email, email, firstName: first, lastName: last, enabled: true, emailVerified: true,
      credentials: [{ type: 'password', value: 'Test@12345', temporary: false }],
    }),
  });
  console.log(email, res.status);
}

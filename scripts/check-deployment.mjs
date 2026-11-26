import assert from 'node:assert/strict';

const origin = new URL(process.argv[2]).origin;
if (!origin.startsWith('https://')) throw new Error('Expected an HTTPS deployment URL');
async function call(path, body, token, expected = 200, extraHeaders = {}) {
  const response = await fetch(origin + path, {
    method: body === undefined ? 'GET' : 'POST', redirect: 'error',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...extraHeaders },
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(25000)
  });
  assert.equal(response.status, expected, `Unexpected status for ${path}: ${response.status}`);
  assert.match(response.headers.get('cache-control'), /no-store/);
  return response.json();
}

const page = await fetch(origin, { redirect: 'error', signal: AbortSignal.timeout(25000) });
assert.equal(page.status, 200);assert.match(await page.text(), /Quizzo/);
for (const path of ['/js/app.js', '/js/library.js', '/style.css', '/vendor/qrcode.js']) {
  const response = await fetch(origin + path, { signal: AbortSignal.timeout(25000) });
  assert.equal(response.status, 200, path);assert.doesNotMatch(response.headers.get('content-type'), /text\/html/);
}
for (const path of ['/.env.local', '/.data/quizzo.sqlite', '/server/supabase-gateway.mjs']) {
  const response = await fetch(origin + path, { signal: AbortSignal.timeout(25000) });
  assert.equal(response.status, 404, `Private file is reachable: ${path}`);
}
const health = await call('/api/health');assert.equal(health.authProvider, 'supabase');assert.equal(health.hosting, 'vercel');
assert.equal((await call('/api/auth/me')).user, null);
await call('/api/library', undefined, null, 401);
await call('/api/rooms', {}, null, 403, { Origin: 'https://foreign.example' });
const created = await call('/api/rooms', { quiz: { title: 'Vercel deployment check', questions: [{ text: '1+1?', answers: ['1', '2', '3', '4'], correct: 1, duration: 20 }] } }, null, 201);
const pin = created.session.pin, hostToken = created.session.token;
try {
  const player = await call(`/api/rooms/${pin}/join`, { name: 'Vercel QA' });
  await call(`/api/rooms/${pin}/actions`, { action: 'start', questionIndex: -1, expectedStatus: 'lobby' }, hostToken);
  await new Promise(resolve => setTimeout(resolve, 3100));
  const question = await call(`/api/rooms/${pin}`, undefined, player.session.token);
  assert.equal(question.status, 'question');assert.equal(question.question.correct, undefined);
  const result = await call(`/api/rooms/${pin}/actions`, { action: 'answer', questionIndex: 0, choice: 1 }, player.session.token);
  assert.equal(result.status, 'reveal');assert.equal(result.myAnswer.correct, true);assert.ok(result.myAnswer.points > 0);
  await call(`/api/rooms/${pin}/actions`, { action: 'next', questionIndex: 0, expectedStatus: 'reveal' }, hostToken);
  const final = await call(`/api/rooms/${pin}/actions`, { action: 'next', questionIndex: 0, expectedStatus: 'leaderboard' }, hostToken);
  assert.equal(final.status, 'finished');
} finally {
  await call(`/api/rooms/${pin}/actions`, { action: 'leave' }, hostToken);
}
console.log('Vercel deployment passed: UI/assets, private file exclusions, Supabase API, account isolation, Origin checks and a complete multiplayer match.');

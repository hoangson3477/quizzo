import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handleVercelApi } from '../api/index.mjs';

const env = { SUPABASE_URL: 'https://quizzo-test.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'public-test', SUPABASE_FUNCTION_JWT: 'signed-anon-test' };

test('Vercel forwards original API path, body, session and room token while retaining secure cookie flags', async () => {
  let envelope;
  const request = new Request('https://quizzo.example/api/rooms/123456/actions?path=rooms%2F123456%2Factions', {
    method: 'POST', headers: { Origin: 'https://quizzo.example', 'Content-Type': 'application/json', Cookie: 'quizzo_session=private-session', Authorization: 'Bearer room-token' }, body: JSON.stringify({ action: 'answer', choice: 1 })
  });
  const response = await handleVercelApi(request, env, async (url, options) => {
    assert.equal(url, env.SUPABASE_URL + '/functions/v1/quizzo-api');
    assert.equal(options.headers.Authorization, 'Bearer ' + env.SUPABASE_FUNCTION_JWT);
    envelope = JSON.parse(options.body);
    return new Response('{"ok":true}', { headers: { 'Set-Cookie': 'quizzo_session=refreshed; HttpOnly; SameSite=Lax; Secure; Path=/' } });
  });
  assert.equal(envelope.path, '/api/rooms/123456/actions');
  assert.equal(envelope.origin, 'https://quizzo.example');
  assert.equal(envelope.headers.cookie, 'quizzo_session=private-session');
  assert.equal(envelope.headers.authorization, 'Bearer room-token');
  assert.deepEqual(JSON.parse(envelope.body), { action: 'answer', choice: 1 });
  assert.match(response.headers.get('set-cookie'), /HttpOnly; SameSite=Lax; Secure/);
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('Vercel rejects foreign origins, missing config and legacy source access without invoking Supabase', async () => {
  const never = () => { throw new Error('Unexpected upstream request'); };
  let response = await handleVercelApi(new Request('https://quizzo.example/api/library', { method: 'POST', headers: { Origin: 'https://other.example' }, body: '{}' }), env, never);
  assert.equal(response.status, 403);
  response = await handleVercelApi(new Request('https://quizzo.example/api/health'), {}, never);
  assert.equal(response.status, 503);
  response = await handleVercelApi(new Request('https://quizzo.example/api/migration/legacy', { method: 'POST', body: '{}' }), env, never);
  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, 'LEGACY_SOURCE_UNAVAILABLE');
  response = await handleVercelApi(new Request('https://quizzo.example/api/health', { method: 'DELETE' }), env, never);
  assert.equal(response.status, 405);
});

test('Vercel health advertises Supabase with no SQLite/D1 migration source and static output never exposes the project root', async () => {
  const response = await handleVercelApi(new Request('https://quizzo.example/api/health'), env, async () => Response.json({ ok: true, authProvider: 'supabase' }));
  const health = await response.json();
  assert.equal(health.authProvider, 'supabase');
  assert.equal(health.hosting, 'vercel');
  assert.equal(health.legacySource, 'none');
  const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  assert.equal(config.outputDirectory, 'public');
  assert.deepEqual(config.rewrites, [{ source: '/api/:path*', destination: '/api/index' }]);
});

test('Gemini server configuration stays out of browser responses and does not enable Teacher AI', async () => {
  const secret = 'gemini-test-secret-only-on-server';
  const config = { ...env, GEMINI_API_KEY: secret, GEMINI_GENERATION_MODEL: 'gemini-3.8-flash' };
  const never = () => { assert.fail('Unexpected provider call'); };
  let response = await handleVercelApi(new Request('https://quizzo.example/api/teacher/ai/status'), config, never);
  const availability = await response.text();
  assert.equal(JSON.parse(availability).enabled, false);
  assert.ok(!availability.includes(secret));

  response = await handleVercelApi(new Request('https://quizzo.example/api/teacher/internal/ai-context',
    { method: 'POST' }), config, never);
  assert.equal(response.status, 404);
  assert.ok(!(await response.text()).includes(secret));

  const analyze = new Request('https://quizzo.example/api/teacher/ai/analyze', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ consent: true, requestId: crypto.randomUUID() })
  });
  response = await handleVercelApi(analyze, {
    ...config, QUIZZO_AI_PROVIDER: 'gateway', VERCEL_OIDC_TOKEN: 'test'
  }, async (url, request) => {
    assert.equal(url, env.SUPABASE_URL + '/functions/v1/quizzo-api');
    assert.equal(JSON.parse(request.body).path, '/api/auth/me');
    assert.ok(!request.body.includes(secret));
    return Response.json({ user: null });
  });
  assert.equal(response.status, 401);
  assert.ok(!(await response.text()).includes(secret));
});

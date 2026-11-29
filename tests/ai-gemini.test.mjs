import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { createAIGateway, AIError } from '../server/ai-gateway.mjs';

const secret = 'test-only-gemini-credential';
const endpoint = 'https://generativelanguage.googleapis.com/v1beta/models/';
const makeAI = (fetcher, env = {}, options = {}) => createAIGateway(
  { GEMINI_API_KEY: secret, ...env }, { fetcher, logger() {}, ...options }
);
const content = (...parts) => ({
  candidates: [{ finishReason: 'STOP', content: { parts } }],
  usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 3, totalTokenCount: 15 }
});

test('generation sends the model, prompt, system instruction and config, then returns final text and usage', async () => {
  const ai = makeAI(async (url, req) => {
    assert.equal(url, endpoint + 'gemini-3.8-flash:generateContent');
    assert.equal(req.method, 'POST');
    assert.equal(req.redirect, 'error');
    assert.equal(req.headers['x-goog-api-key'], secret);
    assert.ok(!req.body.includes(secret));
    assert.deepEqual(JSON.parse(req.body), {
      contents: [{ role: 'user', parts: [{ text: 'Giải thích phân số' }] }],
      systemInstruction: { parts: [{ text: 'Trả lời ngắn gọn bằng tiếng Việt.' }] },
      generationConfig: { maxOutputTokens: 80, temperature: 0.3, topP: 0.8 }
    });
    return Response.json(content({ text: 'Hidden thinking', thought: true }, { text: 'Một ' }, { text: 'phần.' }));
  }, { GEMINI_GENERATION_MODEL: 'models/gemini-3.8-flash' });
  assert.deepEqual(await ai.generate({
    prompt: 'Giải thích phân số', systemInstruction: 'Trả lời ngắn gọn bằng tiếng Việt.',
    maxOutputTokens: 80, temperature: 0.3, topP: 0.8
  }), {
    text: 'Một phần.', value: null, model: 'gemini-3.8-flash',
    usage: { inputTokens: 12, outputTokens: 3, totalTokens: 15 }
  });
});

test('structured generation sends JSON Schema and requires local semantic validation', async () => {
  const schema = { type: 'object', required: ['answer'], properties: { answer: { type: 'integer' } } };
  const ai = makeAI(async (_url, req) => {
    assert.deepEqual(JSON.parse(req.body).generationConfig,
      { responseMimeType: 'application/json', responseJsonSchema: schema });
    return Response.json(content({ text: '{"answer":4}' }));
  });
  const input = { prompt: '2 + 2?', schema };
  assert.deepEqual((await ai.generate({ ...input, validate: data => Number.isInteger(data.answer) })).value, { answer: 4 });
  await assert.rejects(ai.generate({ ...input, validate: () => false }), { code: 'invalid_response' });
  await assert.rejects(ai.generate(input), { code: 'invalid_input' });
  const malformed = makeAI(async () => Response.json(content({ text: '{"answer":' })));
  await assert.rejects(malformed.generate({ ...input, validate: () => true }), { code: 'invalid_response' });
});

test('empty or invalid generation input and missing configuration are rejected before network access', async () => {
  let hits = 0;
  const never = async () => { hits++; };
  for (const input of [undefined, null, { prompt: '  ' }, { prompt: 'text', topP: 2 }]) {
    await assert.rejects(makeAI(never).generate(input), { code: 'invalid_input' });
  }
  await assert.rejects(makeAI(never, { GEMINI_API_KEY: '' }).generate({ prompt: 'text' }), { code: 'invalid_configuration' });
  await assert.rejects(makeAI(never, { GEMINI_GENERATION_MODEL: '../other' }).generate({ prompt: 'text' }), { code: 'invalid_configuration' });
  assert.equal(hits, 0);
});

test('authentication, key and quota failures expose only normalized fields and never retry', async () => {
  const scenarios = [
    [400, { details: [{ reason: 'API_KEY_INVALID' }] }, 'invalid_api_key'],
    [400, { message: 'API key not valid. Please pass a valid API key.' }, 'invalid_api_key'],
    [403, {}, 'authentication_failed'],
    [429, { details: [{ violations: [{ quotaId: 'GenerateRequestsPerDay', quotaValue: '0' }] }] }, 'quota_exhausted'],
    [500, {}, 'provider_error']
  ];
  for (const [status, details, code] of scenarios) {
    let calls = 0;
    const logs = [];
    const ai = makeAI(async () => {
      calls++;
      return Response.json({ error: { message: secret, ...details, metadata: { secret } } }, { status });
    }, {}, { logger: (...items) => logs.push(items) });
    await assert.rejects(ai.generate({ prompt: 'text' }), error => {
      assert.ok(error instanceof AIError);
      assert.equal(error.code, code);
      assert.equal(error.status, status);
      assert.ok(!JSON.stringify(error).includes(secret));
      assert.ok(!error.stack.includes(secret));
      return true;
    });
    assert.equal(calls, 1);
    assert.deepEqual(logs, [['Quizzo Gemini request failed', { operation: 'generateContent', code, status }]]);
  }
});

test('rate limits and temporary provider refusals retry at most once within the timeout budget', async () => {
  let calls = 0;
  const rateLimited = makeAI(async () => {
    calls++;
    return Response.json({ error: { status: 'RESOURCE_EXHAUSTED' } }, { status: 429, headers: { 'Retry-After': '0' } });
  });
  await assert.rejects(rateLimited.generate({ prompt: 'text' }), { code: 'rate_limited', status: 429 });
  assert.equal(calls, 2);
  calls = 0;
  const rejected = makeAI(async () => {
    calls++;
    return Response.json({}, { status: 429, headers: { 'Retry-After': '120' } });
  });
  await assert.rejects(rejected.generate({ prompt: 'text' }), { code: 'rate_limited' });
  assert.equal(calls, 1);

  calls = 0;
  const temporary = makeAI(async () => ++calls === 1
    ? Response.json({}, { status: 503, headers: { 'Retry-After': '0' } })
    : Response.json(content({ text: 'Done' })));
  assert.equal((await temporary.generate({ prompt: 'text' })).text, 'Done');
  assert.equal(calls, 2);
});

test('deadline and network failures are distinct and are never replayed', async () => {
  let calls = 0;
  const timedOut = makeAI(async (_url, { signal }) => {
    calls++;
    await delay(1_000, undefined, { signal });
    return Response.json(content({ text: 'Too late' }));
  }, {}, { timeoutMs: 10 });
  await assert.rejects(timedOut.generate({ prompt: 'text' }), { code: 'timeout' });
  assert.equal(calls, 1);
  const networkFailed = makeAI(async () => { throw new TypeError(secret); });
  await assert.rejects(networkFailed.generate({ prompt: 'text' }), {
    code: 'network_failure', message: 'AI request failed (network_failure).'
  });
});

test('malformed, missing, incomplete, blocked and oversized responses are rejected', async () => {
  const responses = [
    [new Response('not JSON'), 'invalid_response'],
    [Response.json({ candidates: 'broken' }), 'invalid_response'],
    [Response.json({}), 'missing_content'],
    [Response.json(content({ text: 'hidden', thought: true })), 'missing_content'],
    [Response.json({ candidates: [{ finishReason: 'MAX_TOKENS' }] }), 'incomplete_response'],
    [Response.json({ promptFeedback: { blockReason: 'SAFETY' } }), 'blocked_response'],
    [new Response('x'.repeat(2 * 1024 * 1024 + 1)), 'invalid_response']
  ];
  for (const [response, code] of responses) {
    await assert.rejects(makeAI(async () => response).generate({ prompt: 'text' }), { code });
  }
});

test('embedding validates model, request dimension and numeric vector in the default profile', async () => {
  const values = Array.from({ length: 768 }, (_, index) => index / 768);
  const ai = makeAI(async (url, req) => {
    assert.equal(url, endpoint + 'gemini-embedding-001:embedContent');
    assert.equal(req.headers['x-goog-api-key'], secret);
    assert.deepEqual(JSON.parse(req.body), { content: { parts: [{ text: 'Định luật bảo toàn' }] }, outputDimensionality: 768 });
    return Response.json({ embedding: { values } });
  });
  assert.deepEqual(await ai.embed('Định luật bảo toàn'),
    { model: 'gemini-embedding-001', dimensions: 768, vector: values });
});

test('synchronous embedding batch sends configured model and dimension for each input and keeps order', async () => {
  const vectors = [Array(128).fill(0.25), Array(128).fill(0.5)];
  const ai = makeAI(async (url, req) => {
    assert.equal(url, endpoint + 'gemini-embedding-2:batchEmbedContents');
    assert.deepEqual(JSON.parse(req.body), {
      requests: ['A', 'B'].map(text => ({
        model: 'models/gemini-embedding-2', content: { parts: [{ text }] }, outputDimensionality: 128
      }))
    });
    return Response.json({ embeddings: vectors.map(values => ({ values })) });
  }, { GEMINI_EMBEDDING_MODEL: 'models/gemini-embedding-2', GEMINI_EMBEDDING_DIMENSIONS: '128' });
  assert.deepEqual(await ai.embedBatch(['A', 'B']), { model: 'gemini-embedding-2', dimensions: 128, vectors });
});

test('embedding rejects invalid inputs and configuration before calling Gemini', async () => {
  let calls = 0;
  const never = async () => { calls++; };
  await assert.rejects(makeAI(never).embed(' \t'), { code: 'invalid_input' });
  for (const bad of [[], ['A', ' '], Array(1), Array(17).fill('A')]) {
    await assert.rejects(makeAI(never).embedBatch(bad), { code: 'invalid_input' });
  }
  for (const dimensions of ['0', '1e3', '3073', '768.5']) {
    await assert.rejects(makeAI(never, { GEMINI_EMBEDDING_DIMENSIONS: dimensions }).embed('A'), { code: 'invalid_configuration' });
  }
  await assert.rejects(makeAI(never, { GEMINI_EMBEDDING_MODEL: 'models/../invalid' }).embed('A'), { code: 'invalid_configuration' });
  assert.equal(calls, 0);
});

test('embedding rejects invalid dimension, non-numeric values, missing vector and batch count mismatch', async () => {
  const configured = { GEMINI_EMBEDDING_DIMENSIONS: '128' };
  for (const embedding of [undefined, { values: [0.5] }, { values: Array(128).fill('0.5') }, { values: Array(128).fill(null) }]) {
    const ai = makeAI(async () => Response.json({ embedding }), configured);
    await assert.rejects(ai.embed('A'), { code: 'invalid_embedding' });
  }
  const shortBatch = makeAI(async () => Response.json({ embeddings: [{ values: Array(128).fill(0.5) }] }), configured);
  await assert.rejects(shortBatch.embedBatch(['A', 'B']), { code: 'invalid_embedding' });
  const unrecognizedModel = makeAI(async () => Response.json({}, { status: 404 }));
  await assert.rejects(unrecognizedModel.embed('A'), { code: 'invalid_request', status: 404 });
});

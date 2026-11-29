import test from 'node:test';
import assert from 'node:assert/strict';
import { handleApi } from '../server/api.mjs';
import { DocumentStorage, DocumentService } from '../server/document-service.mjs';
import { DocumentWorker, processingProfile } from '../server/document-worker.mjs';
import { AIError } from '../server/ai-gateway.mjs';
import { GameError } from '../server/errors.mjs';

const owner = '11111111-1111-4111-a111-111111111111';
const outsider = '22222222-2222-4222-a222-222222222222';
const notebook = 'aaaa1111-1111-4111-a111-111111111111';
const id = 'bbbb1111-1111-4111-a111-111111111111';
const path = owner + '/' + id;
const cookie = 'quizzo_session=test-session-abcdefgh';
const viewer = { require: async session => {
  if (!session) throw new GameError('Đăng nhập', 401, 'LOGIN_REQUIRED');
  return { id: owner };
}};
const url = 'https://quizzo.example';
const prepare = { notebookId: notebook, requestId: id, name: 'Bài học.txt', mime: 'text/plain', size: 24, consent: true };
const source = { id, owner_id: owner, notebook_id: notebook, original_name: prepare.name, mime_type: prepare.mime,
  file_size: prepare.size, storage_path: path, status: 'ready', processing_version: 1, attempts: 1 };
const post = (route, data = {}, headers = {}) => new Request(url + route, {
  method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(data)
});

test('authenticated upload checks notebook ownership before signing and never trusts actor in the body', async () => {
  let signings = 0;
  const docs = new DocumentService({
    async request(route, { admin, body }) {
      assert.equal(route, '/rest/v1/rpc/quizzo_document_action');
      assert.equal(admin, true);
      assert.equal(body.p_actor, owner);
      assert.equal(body.p_data.file_size, prepare.size);
      if (body.p_data.notebook_id !== notebook) throw new GameError('Not found', 404);
      return { ...source, status: 'uploading' };
    }
  }, { async signed(storagePath, upload) {
    assert.equal(storagePath, path);
    assert.equal(upload, true);
    signings++;
    return 'https://project.supabase.co/storage/v1/object/upload/sign/token';
  }});
  const call = request => handleApi(request, null, [], null, { accounts: viewer, documents: docs });
  const res = await call(post('/api/documents/uploads', { ...prepare, actor: outsider }));
  assert.equal(res.status, 201);
  const data = await res.json();
  assert.equal(data.source.notebookId, notebook);
  assert.ok(data.uploadUrl);
  for (const key of ['storage_path', 'owner_id', 'lease']) assert.equal(data.source[key], undefined);
  assert.equal((await call(post('/api/documents/uploads', { ...prepare, notebookId: outsider }))).status, 404);
  assert.equal((await call(post('/api/documents/uploads', { ...prepare, consent: false }))).status, 400);
  assert.equal((await call(post('/api/documents/uploads', prepare, { Cookie: '' }))).status, 401);
  assert.equal((await call(post('/api/documents/uploads', prepare, { 'X-Quizzo-User': outsider }))).status, 409);
  assert.equal((await call(post('/api/documents/uploads', prepare, { Origin: 'https://outside.example' }))).status, 403);
  assert.equal(signings, 1);
});

test('download and deletion scope queries and RPC actor to the signed-in user', async () => {
  let state = 'ready', signings = 0;
  const docs = new DocumentService({
    async request(route, { body, admin }) {
      assert.equal(admin, true);
      if (route.endsWith('quizzo_notebook_read')) {
        assert.equal(body.p_action, 'source');
        assert.equal(body.p_id, id);
        if (body.p_actor !== owner || state === 'deleted') throw new GameError('Not found', 404);
        return { ...source, status: state };
      }
      assert.equal(body.p_action, 'delete');
      assert.equal(body.p_id, id);
      if (body.p_actor !== owner) throw new GameError('Not found', 404);
      state = 'deleted';
      return { ...source, status: state };
    }
  }, { async signed(storagePath, upload) {
    signings++;
    assert.equal(storagePath, path);
    assert.equal(upload, false);
    return 'https://project.supabase.co/short-lived';
  }});
  const call = (action, actor) => handleApi(post('/api/documents/sources/' + id + '/' + action), null, [], null, {
    accounts: { async require() { return { id: actor }; } }, documents: docs
  });
  assert.equal((await call('download', outsider)).status, 404);
  assert.equal((await call('delete', outsider)).status, 404);
  assert.equal((await call('download', owner)).status, 200);
  assert.equal((await call('delete', owner)).status, 200);
  assert.equal((await call('delete', owner)).status, 200);
  assert.equal((await call('download', owner)).status, 404);
  assert.equal(signings, 1);
});

test('Storage signs within its private bucket, rejects a foreign origin and bounds actual file bytes', async () => {
  const origin = 'https://project.supabase.co';
  const calls = [];
  let payload;
  const client = { url: origin, secretKey: 'server-only-fake-key', fetcher: async (url, options) => {
    calls.push({ url, options });
    return payload;
  }};
  const storage = new DocumentStorage(client);
  payload = Response.json({ url: '/object/upload/sign/quizzo-documents/' + path + '?token=demo' });
  const upload = await storage.signed(path, true);
  assert.equal(upload, origin + '/storage/v1/object/upload/sign/quizzo-documents/' + path + '?token=demo');
  assert.equal(calls[0].options.headers['x-upsert'], 'false');
  assert.ok(!upload.includes(client.secretKey));
  payload = Response.json({ signedURL: '//outside.example/object/sign/quizzo-documents/' + path + '?token=demo' });
  await assert.rejects(storage.signed(path, false), { code: 'DOCUMENT_STORAGE_UNAVAILABLE' });
  payload = new Response('123', { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  assert.deepEqual(await storage.read({ ...source, file_size: 3 }), { bytes: new Uint8Array([49, 50, 51]), mime: 'text/plain' });
  assert.match(calls.at(-1).url, /\/object\/authenticated\/quizzo-documents\//);
  payload = new Response('1234');
  await assert.rejects(storage.read({ ...source, file_size: 3 }), { code: 'DOCUMENT_SIZE_MISMATCH' });
  payload = Response.json([]);
  await storage.remove(path);
  assert.deepEqual(JSON.parse(calls.at(-1).options.body), { prefixes: [path] });
});

function fixture(text, createEmbedding, overrides = {}) {
  const profile = processingProfile({ GEMINI_EMBEDDING_DIMENSIONS: '128', QUIZZO_CHUNK_TARGET_TOKENS: '400' });
  let available = 1;
  const record = { ...source, processing_profile: profile, lease: 'lease', attempts: 0 };
  const stored = new Map(), operations = [];
  const bytes = new TextEncoder().encode(text);
  const queue = {
    async savedChunks() { return new Set(stored.keys()); },
    async run(op, source, body) {
      operations.push([op, body]);
      if (op === 'claim') {
        if (!available--) return null;
        record.attempts++;
        return { ...record };
      }
      if (op === 'checkpoint') for (const chunk of body.chunks) {
        assert.ok(!stored.has(chunk.chunk_index));
        stored.set(chunk.chunk_index, chunk);
      }
      return true;
    },
    retry() { available = 1; }
  };
  const worker = new DocumentWorker(null, {}, {
    queue, storage: { async read() { return { bytes, mime: 'text/plain' }; } },
    createEmbedding, logger() {}, ...overrides
  });
  return { worker, stored, operations, queue, profile };
}

test('worker checkpoints a successful batch and resumes after a temporary embedding failure', async () => {
  const text = Array.from({ length: 1000 }, (_, i) => 'Bài học ' + i + ' về năng lượng và phân số.').join(' ');
  const requests = [];
  let call = 0;
  const f = fixture(text, profile => ({
    async embedBatch(chunks) {
      requests.push(chunks);
      if (++call === 2) throw new AIError('rate_limited', 429);
      return { model: profile.model, dimensions: profile.dimensions, vectors: chunks.map(() => Array(128).fill(0.25)) };
    }
  }));
  await f.worker.processNext();
  assert.equal(f.stored.size, 6);
  assert.equal(f.operations.at(-1)[0], 'fail');
  assert.deepEqual(f.operations.at(-1)[1], { code: 'embedding_rate_limited', retry: true });
  f.queue.retry();
  await f.worker.processNext();
  assert.deepEqual(requests[2], requests[1]);
  assert.ok(requests[0].every(c => !requests[2].includes(c)));
  assert.equal(f.operations.at(-1)[0], 'ready');
  assert.equal(f.operations.at(-1)[1].count, f.stored.size);
  assert.equal(f.operations.at(-1)[1].metadata.embeddingDimensions, 128);
});

test('worker rejects mismatched or invalid embeddings without persisting any chunk', async () => {
  for (const result of [
    { model: 'gemini-embedding-2', dimensions: 128, vectors: [Array(128).fill(0.5)] },
    { model: 'gemini-embedding-001', dimensions: 128, vectors: [Array(127).fill(0.5)] },
    { model: 'gemini-embedding-001', dimensions: 128, vectors: [Array(128).fill(Infinity)] },
    { model: 'gemini-embedding-001', dimensions: 128, vectors: [] }
  ]) {
    const f = fixture('Học phân số với giáo viên.', () => ({ async embedBatch() { return result; } }));
    await f.worker.processNext();
    assert.equal(f.stored.size, 0);
    assert.deepEqual(f.operations.at(-1), ['fail', { code: 'embedding_invalid_embedding', retry: false }]);
  }
});

test('worker stops outbound work on a deleted source or stale lease', async () => {
  let calls = 0;
  const worker = new DocumentWorker(null, {}, {
    queue: {
      async run(action) {
        if (action === 'claim') return { ...source, processing_profile: processingProfile({}) };
        assert.equal(action, 'checkpoint');
        return false;
      },
      async savedChunks() { return new Set(); }
    },
    storage: { async read() { return { bytes: new TextEncoder().encode('Tài liệu đã xóa.'), mime: 'text/plain' }; } },
    createEmbedding: () => ({ async embedBatch() { calls++; assert.fail('Unexpected provider call'); } })
  });
  assert.equal(await worker.processNext(), true);
  assert.equal(calls, 0);
});

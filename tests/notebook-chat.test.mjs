import test from 'node:test';
import assert from 'node:assert/strict';
import { handleApi } from '../server/api.mjs';
import { GameError } from '../server/errors.mjs';
import { NotebookChatService } from '../server/notebook-chat.mjs';
import { RagService } from '../server/rag.mjs';

const owner = '11111111-1111-4111-a111-111111111111';
const viewer = '22222222-2222-4222-a222-222222222222';
const notebook = '33333333-3333-4333-a333-333333333333';
const conversation = '44444444-4444-4444-a444-444444444444';
const requestId = '55555555-5555-4555-a555-555555555555';
const source = '66666666-6666-4666-a666-666666666666';
const sourceTwo = '77777777-7777-4777-a777-777777777777';
const learner = '88888888-8888-4888-a888-888888888888';
const room = '99999999-9999-4999-a999-999999999999';
const profile = { model: 'gemini-embedding-001', dimensions: 128 };
const grounded = { answer: 'Lực', outcome: 'supported', citations: [], grounded: true };

test('chat trusts the conversation scope from the database and persists the RAG provenance', async () => {
  const calls = [];
  const client = { async request(path, { body, admin }) {
    assert.equal(admin, true);
    assert.match(path, /quizzo_chat_action$/);
    assert.equal(body.p_actor, viewer);
    assert.equal(body.p_id, conversation);
    calls.push(body);
    if (body.p_action === 'reserve') {
      assert.deepEqual(body.p_data, { requestId, question: 'Còn ví dụ?', sourceIds: [source] });
      return { lease: 'lease', notebookId: notebook, question: body.p_data.question, sourceIds: [source], history: ['Lực là gì?'] };
    }
    assert.equal(body.p_action, 'finish');
    assert.deepEqual(body.p_data.provenance, [{ source_id: source, version: 4 }]);
    return body.p_data.response;
  }};
  const chat = new NotebookChatService(client, { async answer(actor, input, options) {
    assert.equal(actor, viewer);
    assert.deepEqual(input, { notebookId: notebook, question: 'Còn ví dụ?', sourceIds: [source], consent: true });
    assert.deepEqual(options, { history: ['Lực là gì?'], persist: true });
    return { response: grounded, provenance: [{ source_id: source, version: 4 }] };
  }});
  const result = await chat.send(viewer, conversation, { question: ' Còn ví dụ? ', requestId, consent: true,
    notebookId: 'manipulated', history: ['injected'], sourceIds: [source,source] });
  assert.deepEqual(result, { requestId, response: grounded });
  assert.deepEqual(calls.map(call => call.p_action), ['reserve','finish']);
});

test('cached chat is returned without a second AI call, and AI failure marks only the matching lease failed', async () => {
  const operations = [];
  let cached = true;
  const client = { async request(_route, { body }) {
    operations.push(body);
    if (body.p_action === 'reserve') return cached ? { cached: true, response: grounded } :
      { notebookId: notebook, lease: 'lease-2', question: 'Một câu', sourceIds: null, history: [] };
    return true;
  }};
  let runs = 0;
  const chat = new NotebookChatService(client, { async answer() { runs++; throw new GameError('Provider down',503,'TEST_PROVIDER'); } });
  const input = { requestId, question: 'Một câu', consent: true };
  assert.equal((await chat.send(viewer, conversation, input)).cached, true);
  assert.equal(runs, 0);
  cached = false;
  await assert.rejects(chat.send(viewer, conversation, input), { code: 'TEST_PROVIDER' });
  assert.deepEqual(operations.at(-1).p_data, { requestId, lease: 'lease-2' });
  assert.equal(operations.at(-1).p_action, 'fail');
});

test('follow-up RAG refreshes retrieval and records even uncited source versions that the model saw', async () => {
  const snapshot = [source,sourceTwo].map(id => ({ id, version: 1, ...profile }));
  const evidence = [source,sourceTwo].map((source_id,index) => ({
    source_id, processing_version: 1, chunk_index: 0, original_name: 'Tài liệu ' + index,
    locator: { pageNumber: index + 1 }, content: index === 0 ? 'Trọng lực hướng về phía tâm Trái Đất.' : 'Một ví dụ về lực đàn hồi.'
  }));
  const queryVec = Array(128).fill(0.25);
  const client = { async request(uri, { body }) {
    if (uri.endsWith('quizzo_hit_limit')) return true;
    if (uri.endsWith('quizzo_rag_scope')) return snapshot;
    if (uri.endsWith('quizzo_rag_search')) {
      assert.deepEqual(body.p_embedding, queryVec);
      assert.ok(body.p_terms.includes('lực'));
      return evidence;
    }
    assert.equal(body.p_references.length, 2);
    return true;
  }};
  const rag = new RagService(client, {}, { enabled: true, makeAI: () => ({
    async embed(question) {
      assert.match(question, /Còn ví dụ\?\nTrọng lực là gì/);
      return { ...profile, vector: queryVec };
    },
    async generate({ prompt, systemInstruction }) {
      assert.deepEqual(JSON.parse(prompt).previousQuestions, ['Lực là gì?', 'Trọng lực là gì?']);
      assert.deepEqual(JSON.parse(prompt).previousReplies, ['Grounded prior reply']);
      assert.match(systemInstruction, /không phải bằng chứng/);
      return { value: { outcome:'supported', missing:'', claims: [{ text:'Trọng lực hướng vào tâm Trái Đất.',
        evidence:[{id:'E1',quote:evidence[0].content}] }] } };
    }
  })});
  const result = await rag.answer(viewer,{notebookId:notebook,question:'Còn ví dụ?',consent:true},
    {persist:true,history:[
      { question:'Quá xa' },
      { question:'Lực là gì?', assistant:'Stale reply', provenance:[{source_id:source,version:2}] },
      { question:'Trọng lực là gì?', assistant:'Grounded prior reply', provenance:[{source_id:source,version:1}] }
    ]});
  assert.equal(result.response.citations.length,1);
  assert.deepEqual(result.provenance, [{source_id:source,version:1},{source_id:sourceTwo,version:1}]);
});

test('document API keeps notebook, sharing and chat actor bound to authenticated session', async () => {
  const calls = [];
  const chat = new NotebookChatService({ async request(_path, {body}) {
    calls.push(body);
    if (body.p_action === 'history' && body.p_actor !== owner) throw new GameError('Hidden',404);
    if (body.p_action === 'link' && body.p_actor !== owner) throw new GameError('Hidden',404);
    return body.p_action === 'history' ? { id:conversation, turns:[] } : true;
  }}, { answer() { assert.fail('No AI expected'); }});
  const dispatch = (actor, method, path, body) => handleApi(new Request('https://example.test/api/documents/' + path, {
    method, headers: { 'Content-Type':'application/json' }, ...(method==='POST' ? {body:JSON.stringify(body)} : {})
  }), null, [], null, { documents:{}, chat, accounts: { async require() {
    if (!actor) throw new GameError('Login',401);
    return {id:actor};
  }}});
  assert.equal((await dispatch(null,'GET','conversations/'+conversation)).status,401);
  assert.equal((await dispatch(viewer,'GET','conversations/'+conversation)).status,404);
  assert.equal((await dispatch(owner,'GET','conversations/'+conversation)).status,200);
  const path = 'notebooks/' + notebook + '/sharing';
  const link = { action:'link', classId:room, studentId:learner, email:'Person@Example.Test',actor:owner };
  assert.equal((await dispatch(viewer,'POST',path,link)).status,404);
  assert.equal((await dispatch(owner,'POST',path,link)).status,200);
  assert.deepEqual(calls.at(-1).p_data,{ classId:room,studentId:learner,email:'person@example.test' });
});

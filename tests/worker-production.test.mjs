import test from 'node:test';
import assert from 'node:assert/strict';
import { lexicalModel, lexicalEmbedding } from '../server/lexical-embedding.mjs';
import { createAIGateway } from '../server/ai-gateway.mjs';

test('production worker and query vectors agree without a network provider',async()=>{
  const worker=lexicalEmbedding(768);
  const api=createAIGateway({GEMINI_EMBEDDING_MODEL:lexicalModel,GEMINI_EMBEDDING_DIMENSIONS:'768'});
  const batch=await worker.embedBatch(['Tọa độ','vectors']);
  const query=await api.embed('TỌA ĐỘ'.normalize('NFD'));
  assert.equal(query.model,batch.model);
  assert.deepEqual(query.vector,batch.vectors[0]);
  assert.notDeepEqual(query.vector,batch.vectors[1]);
  assert.ok(Math.abs(Math.hypot(...query.vector)-1)<1e-9);
});

import { lexicalModel, lexicalEmbedding } from './lexical-embedding.mjs';
import { createGeminiGeneration } from './ai-gemini.mjs';
import { createGeminiEmbedding } from './ai-embedding.mjs';
import { createGeminiRequest } from './gemini-http.mjs';

export { AIError } from './gemini-http.mjs';

// Backend-only entry point. Callers supply their task prompt and output validator.
export function createAIGateway(env = process.env, options) {
  const request = createGeminiRequest(env.GEMINI_API_KEY, options);
  const embedding = env.GEMINI_EMBEDDING_MODEL === lexicalModel ? lexicalEmbedding(Number(env.GEMINI_EMBEDDING_DIMENSIONS)) : createGeminiEmbedding(
    request,
    env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-001',
    env.GEMINI_EMBEDDING_DIMENSIONS || '768'
  );
  return {
    generate: createGeminiGeneration(request, env.GEMINI_GENERATION_MODEL || 'gemini-3.8-flash'),
    embed: embedding.embed,
    embedBatch: embedding.embedBatch
  };
}

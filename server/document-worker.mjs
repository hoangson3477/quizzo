import { createAIGateway, AIError } from './ai-gateway.mjs';
import { modelName } from './gemini-http.mjs';
import { GameError } from './errors.mjs';
import { DocumentStorage } from './document-service.mjs';
import { extractStructuredDocument } from './document-import.mjs';
import { chunkDocument, chunkSettings, maxDocumentChunks } from './document-chunking.mjs';

const batchSize = 6;

export function processingProfile(env) {
  const model = env.QUIZZO_EMBEDDING_PROVIDER === 'lexical' ? 'quizzo-lexical-v1' : modelName(env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-001');
  const dimensions = Number(env.GEMINI_EMBEDDING_DIMENSIONS || 768);
  if (!Number.isInteger(dimensions) || dimensions < 128 || dimensions > 3072) {
    throw new GameError('Số chiều embedding không hợp lệ.', 500, 'DOCUMENT_INVALID_PROFILE');
  }
  return { model, dimensions, ...chunkSettings(env.QUIZZO_CHUNK_TARGET_TOKENS, env.QUIZZO_CHUNK_OVERLAP_TOKENS) };
}

export class DocumentQueue {
  constructor(client) { this.client = client; }

  run(action, source = null, data = {}) {
    return this.client.request('/rest/v1/rpc/quizzo_document_worker', {
      method: 'POST', admin: true, body: { p_action: action, p_id: source?.id ?? null, p_lease: source?.lease ?? null, p_data: data }
    });
  }

  async savedChunks(source) {
    const rows = await this.client.table('quizzo_source_chunks', {
      source_id: 'eq.' + source.id, processing_version: 'eq.' + source.processing_version,
      select: 'chunk_index,embedding_model,embedding_dimension,chunking_version', limit: String(maxDocumentChunks)
    }, { admin: true });
    return new Set(rows.map(row => {
      const profile = source.processing_profile;
      if (row.embedding_model !== profile.model || row.embedding_dimension !== profile.dimensions ||
          row.chunking_version !== profile.chunkingVersion) throw new GameError('Cấu hình embedding không khớp.', 409, 'DOCUMENT_INVALID_PROFILE');
      return row.chunk_index;
    }));
  }
}

function failure(error) {
  if (error instanceof AIError) {
    const retry = ['rate_limited', 'timeout', 'network_failure'].includes(error.code) ||
      (error.code === 'provider_error' && error.status >= 500);
    return { code: 'embedding_' + error.code, retry };
  }
  if (error instanceof GameError) {
    const code = /^(DOCUMENT_[A-Z_]+|SUPABASE_UNAVAILABLE|SUPABASE_ERROR)$/.test(error.code) ? error.code.toLowerCase() : 'processing_error';
    return { code, retry: error.status >= 500 && code !== 'document_invalid_profile' };
  }
  return { code: 'processing_error', retry: false };
}

export class DocumentWorker {
  constructor(client, env = process.env, options = {}) {
    this.profile = processingProfile(env);
    this.queue = options.queue ?? new DocumentQueue(client);
    this.storage = options.storage ?? new DocumentStorage(client);
    this.logger = options.logger ?? console.warn;
    this.createEmbedding = options.createEmbedding ?? (profile => createAIGateway({
      ...env, GEMINI_EMBEDDING_MODEL: profile.model, GEMINI_EMBEDDING_DIMENSIONS: String(profile.dimensions)
    }));
  }

  async cleanup() {
    for (const source of await this.queue.run('cleanup')) {
      try {
        await this.storage.remove(source.storage_path);
        await this.queue.run('removed', source);
      } catch { this.logger('Quizzo document cleanup failed'); }
    }
  }

  async drain(maxJobs=10,budgetMs=30000) {
    const deadline=Date.now()+budgetMs;
    let processed=0;
    while(processed<maxJobs && Date.now()<deadline && await this.processNext()) processed++;
    return processed;
  }

  async processNext() {
    const source = await this.queue.run('claim', null, { profile: this.profile });
    if (!source) return false;
    console.info('[Quizzo Documents] Worker claimed',{sourceId:source.id,attempt:source.attempts});
    let stage='read-storage';
    try {
      const profile = source.processing_profile;
      const settings = chunkSettings(profile.targetTokens, profile.overlapTokens);
      if (settings.chunkingVersion !== profile.chunkingVersion) {
        throw new GameError('Cần xử lý lại bằng phiên bản mới.', 409, 'DOCUMENT_INVALID_PROFILE');
      }
      const { bytes, mime } = await this.storage.read(source);
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2,'0')).join('');
      if (source.processing_hash && source.processing_hash !== hash) {
        throw new GameError('Tệp đã đổi trong khi xử lý.', 409, 'DOCUMENT_SOURCE_CHANGED');
      }
      stage='extract';
      const document = await extractStructuredDocument({ name: source.original_name, bytes, mime });
      const chunks = chunkDocument(document.blocks, settings);
      if (!chunks.length) throw new GameError('Không có nội dung để chia đoạn.', 400, 'DOCUMENT_EMPTY');
      const saved = await this.queue.savedChunks(source);
      if ([...saved].some(index => index < 0 || index >= chunks.length)) {
        throw new GameError('Cần xử lý lại tài liệu.', 409, 'DOCUMENT_INVALID_PROFILE');
      }
      const pending = chunks.filter(chunk => !saved.has(chunk.chunk_index));
      stage='embed';
      const embedding = this.createEmbedding(profile);
      for (let i = 0; i < pending.length; i += batchSize) {
        const batch = pending.slice(i, i + batchSize);
        // Confirm the active lease before each provider call.
        if (!await this.queue.run('checkpoint', source, { chunks: [], hash })) return true;
        const result = await embedding.embedBatch(batch.map(chunk => chunk.content));
        if (result?.model !== profile.model || result.dimensions !== profile.dimensions ||
            !Array.isArray(result.vectors) || result.vectors.length !== batch.length ||
            result.vectors.some(vector => !Array.isArray(vector) || vector.length !== profile.dimensions || !vector.every(Number.isFinite))) {
          throw new AIError('invalid_embedding');
        }
        const rows = batch.map((chunk, index) => ({ ...chunk, embedding: result.vectors[index] }));
        if (!await this.queue.run('checkpoint', source, { chunks: rows, hash })) return true;
      }
      stage='commit';
      const completed=await this.queue.run('ready', source, { count: chunks.length, metadata: {
        title: document.title, format: document.format, chunkCount: chunks.length, warnings: document.warnings,
        embeddingModel: profile.model, embeddingDimensions: profile.dimensions, chunkingVersion: profile.chunkingVersion
      }});
      if(completed)console.info('[Quizzo Documents] Ready',{sourceId:source.id,chunks:chunks.length});
    } catch (error) {
      const result = failure(error);
      this.logger('[Quizzo Documents] Worker failed',{sourceId:source.id,stage,code:result.code,attempt:source.attempts});
      await this.queue.run('fail', source, result);

    }
    return true;
  }
}

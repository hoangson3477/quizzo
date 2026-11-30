import { AIError, createAIGateway } from './ai-gateway.mjs';
import { documentId } from './document-service.mjs';
import { GameError } from './errors.mjs';
import { answerSchema, buildEvidence, insufficient, questionTerms, ragSystem, validDraft, validateCitations } from './rag-context.mjs';

function configValue(raw, fallback, min, max, integer = false) {
  if (raw === undefined || (typeof raw === 'string' && !raw.trim())) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
    throw new GameError('Cấu hình hỏi tài liệu chưa hợp lệ.', 503, 'RAG_INVALID_CONFIG');
  }
  return value;
}

export function ragSettings(env) {
  return {
    topK: configValue(env.QUIZZO_RAG_TOP_K, 6, 1, 12, true),
    contextBytes: configValue(env.QUIZZO_RAG_CONTEXT_BYTES, 12000, 3000, 24000, true),
    minSimilarity: configValue(env.QUIZZO_RAG_MIN_SIMILARITY, null, 0, 1),
    keywordWeight: configValue(env.QUIZZO_RAG_KEYWORD_WEIGHT, 0, 0, 0.8)
  };
}

function inputScope(actor, input, defaultTopK) {
  const question = typeof input.question === 'string' ? input.question.normalize('NFC').replace(/\s+/gu, ' ').trim() : '';
  if (!question || question.length > 600 || /[\u0000-\u001f\u007f]/.test(question)) {
    throw new GameError('Câu hỏi cần từ 1 đến 600 ký tự.', 400, 'RAG_INVALID_QUESTION');
  }
  if (!documentId(input.notebookId) || (input.sourceIds !== undefined &&
      (!Array.isArray(input.sourceIds) || input.sourceIds.length < 1 || input.sourceIds.length > 50 ||
       !input.sourceIds.every(documentId)))) {
    throw new GameError('Sổ tài liệu hoặc bộ lọc nguồn không hợp lệ.', 400, 'RAG_INVALID_SCOPE');
  }
  const topK = input.topK === undefined ? defaultTopK : input.topK;
  if (!Number.isInteger(topK) || topK < 1 || topK > 12) throw new GameError('Số đoạn truy xuất cần từ 1 đến 12.', 400, 'RAG_INVALID_TOP_K');
  if (input.consent !== true) throw new GameError('Xác nhận để gửi câu hỏi và đoạn tham chiếu tới AI.', 400, 'RAG_CONSENT_REQUIRED');
  return { question, topK, scope: {
    p_actor: actor,
    p_notebook: input.notebookId.toLowerCase(),
    p_sources: input.sourceIds ? [...new Set(input.sourceIds.map(id => id.toLowerCase()))].sort() : null
  }};
}

function compatibleProfile(snapshot) {
  const first = snapshot[0];
  if (typeof first?.model !== 'string' || !Number.isInteger(first.dimensions) ||
      first.dimensions < 128 || first.dimensions > 3072 ||
      snapshot.some(row => row.model !== first.model || row.dimensions !== first.dimensions)) {
    throw new GameError('Các nguồn đã chọn dùng cấu hình embedding khác nhau. Chọn nguồn cùng cấu hình hoặc xử lý lại tài liệu.', 409, 'RAG_INCOMPATIBLE_PROFILE');
  }
  const count = snapshot.reduce((total, row) => total + (Number.isInteger(row.chunks) && row.chunks > 0 ? row.chunks : 0), 0);
  if (count * first.dimensions > 6000000) {
    throw new GameError('Phạm vi quá lớn. Chọn ít nguồn hơn.', 413, 'RAG_SCOPE_TOO_LARGE');
  }
  return { model: first.model, dimensions: first.dimensions };
}

function validateQueryVector(query, profile) {
  if (query?.model !== profile.model || query.dimensions !== profile.dimensions ||
      !Array.isArray(query.vector) || query.vector.length !== profile.dimensions ||
      !query.vector.every(n => Number.isFinite(n) && Math.abs(n) <= 1000000) ||
      !query.vector.some(n => n !== 0)) {
    throw new GameError('Embedding của câu hỏi không hợp lệ.', 502, 'RAG_INVALID_EMBEDDING');
  }
}

export class RagService {
  constructor(client, env, options = {}) {
    this.client = client;
    this.env = env;
    this.makeAI = options.makeAI ?? (profile => createAIGateway({
      ...env, GEMINI_EMBEDDING_MODEL: profile.model, GEMINI_EMBEDDING_DIMENSIONS: String(profile.dimensions)
    }, { timeoutMs: 12000 }));
    this.enabled = options.enabled ?? (env.QUIZZO_RAG_ENABLED === 'enabled' && Boolean(env.GEMINI_API_KEY?.trim()));
  }

  async rpc(name, body) {
    try {
      return await this.client.request('/rest/v1/rpc/' + name, { method: 'POST', admin: true, body });
    } catch (error) {
      if (error.status === 404) throw new GameError('Không tìm thấy sổ hoặc nguồn tài liệu.', 404, 'RAG_SCOPE_NOT_FOUND');
      if (error.status === 409) throw new GameError('Nguồn chưa sẵn sàng hoặc vừa thay đổi. Hãy chọn lại nguồn rồi thử lại.', 409, 'RAG_SCOPE_CHANGED');
      if (error.status === 413) throw new GameError('Phạm vi quá lớn. Chọn ít nguồn hơn.', 413, 'RAG_SCOPE_TOO_LARGE');
      throw error;
    }
  }

  async admit(actor) {
    if (!this.enabled) throw new GameError('Hỏi tài liệu bằng AI chưa được bật.', 503, 'RAG_DISABLED');

    const granted = await this.rpc('quizzo_hit_limit', { p_key: 'rag:' + actor, p_max: 6, p_seconds: 60 });
    if (!granted) throw new GameError('Hãy đợi trước khi hỏi tiếp.', 429, 'RAG_RATE_LIMIT');
  }

  async retrieve(actor, input, queryText, selection = null) {
    const settings = ragSettings(this.env);
    const { topK, scope } = inputScope(actor, input, settings.topK);
    await this.admit(actor);
    const snapshot = await this.rpc('quizzo_rag_scope', scope);
    if (!Array.isArray(snapshot)) throw new GameError('Chưa xác minh được dữ liệu nguồn.', 503, 'RAG_INVALID_SOURCE');
    if (!snapshot.length) return { evidence: [], reason: 'no_ready_sources' };

    const models = new Set(snapshot.map(row => row.model));
    const mixed = models.size === 2 && models.has('quizzo-lexical-v1') && models.has('gemini-embedding-001');
    const groups = mixed ? [...models].map(model => snapshot.filter(row => row.model === model)) : [snapshot];
    const profiles = groups.map(compatibleProfile);
    if (snapshot.reduce((sum,row)=>sum+row.chunks*row.dimensions,0)>6000000)
      throw new GameError('Phạm vi quá lớn. Chọn ít nguồn hơn.',413,'RAG_SCOPE_TOO_LARGE');
    const profile = profiles[0];
    const allowed = new Map(snapshot.map(row => [row.id, row.version]));
    if (snapshot.some(row => !documentId(row.id) || !Number.isInteger(row.version) || row.version < 1 ||
      (scope.p_sources && !scope.p_sources.includes(row.id)))) {
      throw new GameError('Không xác minh được phạm vi của nguồn.', 503, 'RAG_INVALID_SOURCE');
    }
    const ai = this.makeAI(profile);
    const search = { ...scope, p_snapshot: snapshot };
    let rows;
    if (selection && !selection.balanceRanking) {
      rows = await this.rpc('quizzo_learning_sample', { ...search, p_section: selection.section, p_passage: selection.passage, p_limit: topK * 3 });
    } else {
      const rankGroup = async (members, configuration, gateway) => {
      const query = await gateway.embed(queryText);
      validateQueryVector(query, configuration);
      const ranked = target => this.rpc('quizzo_rag_search', {
        ...target, p_embedding: query.vector, p_terms: questionTerms(queryText),
        p_limit: topK * 3, p_min: settings.minSimilarity, p_keyword_weight: settings.keywordWeight
      });
      if (selection?.balanceRanking) {
        const lists = await Promise.all(members.map(source => ranked({
          ...search, p_sources: [source.id], p_snapshot: [source]
        })));
        if (lists.some((list,i) => !Array.isArray(list) || list.some(row => row?.source_id !== members[i].id))) {
          throw new GameError('Không xác minh được phạm vi đối chiếu.', 503, 'RAG_INVALID_SOURCE');
        }
        // Interleave ranks so that one long source cannot crowd out the others.
        return Array.from({length:topK*3},(_,i) => lists.flatMap(list => list[i] ? [list[i]] : [])).flat();
      } else {
        const target=mixed?{...search,p_sources:members.map(row=>row.id),p_snapshot:members}:search;
        const list=await ranked(target);
        if(!Array.isArray(list)||list.some(row=>!members.some(member=>member.id===row?.source_id)))
          throw new GameError('Không xác minh được kết quả truy xuất.',503,'RAG_INVALID_SOURCE');
        return list;
      }
      };
      const lists=await Promise.all(groups.map((group,i)=>rankGroup(group,profiles[i],i?this.makeAI(profiles[i]):ai)));
      rows=lists.length===1?lists[0]:Array.from({length:Math.max(...lists.map(list=>list.length))},(_,rank)=>lists.flatMap(list=>list[rank]?[list[rank]]:[])).flat();
    }
    if (!Array.isArray(rows) || rows.some(row => !row || !allowed.has(row.source_id) ||
      allowed.get(row.source_id) !== row.processing_version || !Number.isInteger(row.chunk_index) || row.chunk_index < 0)) {
      throw new GameError('Không xác minh được kết quả truy xuất.', 503, 'RAG_INVALID_SOURCE');
    }
    const evidence = buildEvidence(rows, { topK, contextBytes: settings.contextBytes, perSource: Boolean(selection) });
    return { ai, search, evidence, reason: 'no_relevant_evidence' };
  }

  async recheckEvidence(search, evidence) {
    const references = evidence.map(({ row }) => ({
      source_id: row.source_id, processing_version: row.processing_version,
      chunk_index: row.chunk_index, content: row.content, locator: row.locator
    }));
    return this.rpc('quizzo_rag_recheck', { ...search, p_references: references });
  }

  async answer(actor, input, options = {}) {
    const { question } = inputScope(actor, input, ragSettings(this.env).topK);
    const previous = (Array.isArray(options.history) ? options.history : [])
      .filter(turn => typeof turn?.question === 'string').slice(-2);
    const previousQuestions = previous.map(turn => turn.question.slice(-250));
    const followUp = previousQuestions.length && (question.length < 70 ||
      /\b(it|that|they|those|earlier|previous)\b|(?:^|\s)(?:đó|này|vừa rồi|tiếp theo)(?:\s|[?.!,]|$)/iu.test(question));
    const queryText = followUp ? [question, ...previousQuestions.slice(-1)].join('\n') : question;
    const output = (response, evidence = []) => options.persist ? { response,
      provenance: [...new Map(evidence.map(({ row }) => [row.source_id, {
        source_id: row.source_id, version: row.processing_version
      }])).values()] } : response;
    try {
      const { ai, search, evidence, reason } = await this.retrieve(actor, input, queryText);
      if (!evidence.length) return output(insufficient(reason));

      const currentEvidence = new Map(evidence.map(({row}) => [row.source_id,row.processing_version]));
      const previousReplies = previous.flatMap(turn => typeof turn.assistant === 'string' &&
        Array.isArray(turn.provenance) && turn.provenance.length > 0 &&
        turn.provenance.every(ref => currentEvidence.has(ref?.source_id) && currentEvidence.get(ref.source_id) === ref.version) ?
        [turn.assistant.slice(0,250)] : []);
      const generated = await ai.generate({
        systemInstruction: ragSystem + (previousQuestions.length ?
          '\nTin nhắn trước chỉ giúp giải nghĩa câu hỏi hiện tại. Chúng không phải bằng chứng.' : ''),
        prompt: JSON.stringify({ question, ...(previousQuestions.length ? { previousQuestions } : {}),
          ...(previousReplies.length ? { previousReplies } : {}), evidence: evidence.map(item => item.item) }),
        schema: answerSchema, validate: validDraft, maxOutputTokens: 3000
      });
      if (!validDraft(generated?.value)) throw new AIError('invalid_response');
      if (generated.value.outcome === 'insufficient') return output(insufficient('model_abstained'));
      const confirmed = validateCitations(generated.value, evidence);
      if (!confirmed) return output(insufficient('unverified_citations'));

      const stillAllowed = options.persist ? await this.recheckEvidence(search, evidence) :
        await this.rpc('quizzo_rag_recheck', { ...search, p_references: confirmed.references });
      if (stillAllowed !== true) throw new GameError('Nguồn tài liệu vừa thay đổi. Hãy hỏi lại.', 409, 'RAG_SCOPE_CHANGED');
      return output(confirmed.result, evidence);
    } catch (error) {
      if (!(error instanceof AIError)) throw error;
      if (error.code === 'rate_limited') throw new GameError('Dịch vụ AI đang bận. Hãy thử lại sau.', 429, 'RAG_PROVIDER_RATE_LIMIT');
      throw new GameError('Chưa nhận được câu trả lời hợp lệ từ dịch vụ AI.', 503, 'RAG_PROVIDER_UNAVAILABLE');
    }
  }
}

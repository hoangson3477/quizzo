import { AIError } from './ai-gateway.mjs';
import { documentId } from './document-service.mjs';
import { GameError } from './errors.mjs';
import { normalizeQuestion, normalizeText } from './question-types.mjs';
import { normalizedQuote, validateCitations } from './rag-context.mjs';
import { authorPrompt, matches, materialSchema, modes, reviewerPrompt, reviewSchema } from './learning-prompts.mjs';

const names = { summary:'Tóm tắt', quiz:'Bản nháp quiz', flashcards:'Thẻ ôn tập', explanation:'Giải thích', comparison:'So sánh tài liệu' };
const invalid = () => new GameError('Kiểm tra lại công cụ, phạm vi và tùy chọn học liệu.',400,'LEARNING_INVALID_INPUT');
const notEnough = () => new GameError('Chưa đủ bằng chứng cho yêu cầu này. Hãy đổi phạm vi, chủ đề hoặc số lượng.',422,'LEARNING_INSUFFICIENT');
const rejected = () => new GameError('Học liệu chưa đạt kiểm tra nội dung hoặc trích dẫn. Hãy thu hẹp yêu cầu và thử lại.',422,'LEARNING_REJECTED');

function optionalText(value, limit) {
  if (value === undefined || value === '') return '';
  if (typeof value !== 'string' || value.length > limit || /[\u0000-\u0008\u000e-\u001f\u007f]/u.test(value)) throw invalid();
  return normalizedQuote(value);
}

export function toolConfig(input) {
  const { kind, mode, notebookId } = input;
  if (!documentId(notebookId) || typeof kind !== 'string' || typeof mode !== 'string' || !Object.hasOwn(modes,kind) || !Object.hasOwn(modes[kind],mode) ||
    !Array.isArray(input.sourceIds) || input.sourceIds.length < 1 || input.sourceIds.length > 4 ||
    !input.sourceIds.every(documentId)) throw invalid();
  const sourceIds = [...new Set(input.sourceIds.map(id => id.toLowerCase()))];
  if (sourceIds.length !== input.sourceIds.length || (kind === 'comparison' && sourceIds.length < 2)) throw invalid();
  const topic = optionalText(input.topic,200), section = optionalText(input.section,180), passage = optionalText(input.passage,480);
  if ((mode === 'chapter' && !section) || (mode === 'passage' && passage.length < 5) ||
    (passage && mode !== 'passage') || (kind === 'explanation' && !topic && !passage)) throw invalid();
  const language = input.language ?? 'vi';
  if (!['vi','en'].includes(language)) throw invalid();
  const config = { kind, mode, notebookId, sourceIds, topic, section, passage, language };
  if (kind === 'quiz' || kind === 'flashcards') {
    const count = input.count ?? 4, difficulty = input.difficulty ?? 'medium';
    if (!Number.isInteger(count) || count < 1 || count > 8 || !['easy','medium','hard'].includes(difficulty)) throw invalid();
    Object.assign(config,{count,difficulty});
  }
  return config;
}

const canonical = value => normalizeText(value).replace(/[.!?…。！？]+$/gu,'').trim();
function unique(values) { return new Set(values.map(canonical)).size === values.length; }

export function checkMaterial(config, value, evidence) {
  if (!matches(materialSchema(config),value)) throw rejected();
  if (value.outcome === 'insufficient') { if (value.items.length) throw rejected(); throw notEnough(); }
  if (!value.items.length || (config.count && value.items.length !== config.count) ||
    !unique(value.items.map(i => i.front || i.heading || i.text))) throw rejected();
  const items = value.items.map(({ evidence: refs, ...item }) => {
    const verified = validateCitations({outcome:'supported',claims:[{text:'',evidence:refs}]}, evidence);
    if (!verified) throw rejected();
    const citations = verified.result.citations.map(c => ({ ...c, sourceNumber:config.sourceIds.indexOf(c.sourceId)+1 }));
    if (config.kind === 'comparison' && new Set(citations.map(c => c.sourceId)).size < 2) throw rejected();
    if (config.kind !== 'quiz') {
      if (item.front && canonical(item.front) === canonical(item.back)) throw rejected();
      return { ...item,citations };
    }
    const { text, explanation, correctAnswer, options, topic, difficulty, essentialPoints } = item;
    const question = { type:config.mode,text,explanation };
    if (config.mode === 'short_answer') {
      if (!unique(essentialPoints)) throw rejected();
      question.acceptedAnswers = [correctAnswer];
    } else {
      question.answers = options ?? ['Đúng','Sai'];
      if (!unique(question.answers)) throw rejected();
      question.correct = question.answers.indexOf(correctAnswer);
      if (question.correct < 0) throw rejected();
    }
    try { return { question:normalizeQuestion(question), topic, difficulty, ...(essentialPoints ? {essentialPoints} : {}), citations }; }
    catch { throw rejected(); }
  });
  if (config.kind === 'comparison') {
    const used = new Set(items.flatMap(i => i.citations.map(c => c.sourceId)));
    if (config.sourceIds.some(id => !used.has(id))) throw notEnough();
  }
  return items;
}

async function auditItems(ai,task,items) {
  const audit = reviewSchema(items.length);
  const review = await ai.generate({systemInstruction:reviewerPrompt,
    prompt:JSON.stringify({task,items:items.map(({ citations,...content }) => ({ ...content,
      citations:citations.map(c => ({source:c.sourceName,sourceNumber:c.sourceNumber,quote:c.quote})) }))}),schema:audit,validate:v => matches(audit,v),maxOutputTokens:1000});
  if (!matches(audit,review.value) || !review.value.accepted.every(Boolean)) throw rejected();
}

function learningError(error) {
  if (!(error instanceof AIError)) return error;
  if (error.code === 'rate_limited') return new GameError('Dịch vụ AI đang bận.',429,'LEARNING_RATE_LIMIT');
  if (error.code === 'invalid_response' || error.code === 'incomplete_response') return rejected();
  return new GameError('Chưa tạo được học liệu. Hãy thử lại sau.',503,'LEARNING_UNAVAILABLE');
}

export class LearningTools {
  constructor(rag, library) { this.rag = rag; this.library = library; }

  async artifact(actor, book, action, id = null, data = {}) {
    if (!documentId(book) || (id !== null && !documentId(id))) throw invalid();
    try {
      return await this.rag.rpc('quizzo_learning_artifact',{p_actor:actor,p_book:book,p_action:action,p_id:id,p_data:data});
    } catch (error) {
      if (error.status === 404) throw new GameError('Không tìm thấy học liệu hoặc sổ. Bản xem trước hết hạn sau một giờ.',404,'LEARNING_NOT_FOUND');
      if (error.status === 422 && action === 'preview') throw new GameError('Sổ đã đạt giới hạn 150 học liệu của bạn. Hãy xóa học liệu cũ hoặc chờ bản xem trước hết hạn.',422);
      if (error.status === 422 && action === 'delete') throw new GameError('Học liệu này đang lưu trích dẫn của một bộ quiz trong Studio.',422);
      throw error;
    }
  }

  async edit(actor, book, id, input) {
    const original = await this.artifact(actor,book,'read',id);
    if (original.kind !== 'quiz' || !original.editable || input.consent !== true ||
      !Number.isInteger(input.revision) || !Array.isArray(input.questions) || !input.questions.length ||
      input.questions.length > original.material.items.length) throw invalid();
    if (input.revision !== original.revision) throw new GameError('Bản nháp vừa được sửa. Hãy mở lại.',409);
    const seen = new Set();
    const items = input.questions.map(entry => {
      const index = entry?.sourceIndex;
      if (!Number.isInteger(index) || index < 0 || index >= original.material.items.length || seen.has(index)) throw invalid();
      seen.add(index);
      const old = original.material.items[index];
      const q = entry.question;
      if (!q || q.type !== old.question.type || typeof q.text !== 'string' || (typeof q.explanation !== 'string' || !q.explanation.trim()) ||
        (q.type !== 'short_answer' && !Number.isInteger(q.correct))) throw invalid();
      if (q.type === 'true_false' && (!Array.isArray(q.answers) || q.answers.length !== 2 ||
        q.answers[0] !== 'Đúng' || q.answers[1] !== 'Sai')) throw invalid();
      let question;
      try {
        question = normalizeQuestion({type:q.type,text:q.text,explanation:q.explanation,
          answers:q.answers,correct:q.correct,acceptedAnswers:q.acceptedAnswers});
      } catch { throw invalid(); }
      if (!unique(question.answers) || (q.type === 'short_answer' && !unique(question.acceptedAnswers))) throw invalid();
      return {...old,question};
    });
    if (!unique(items.map(i => i.question.text))) throw invalid();
    try {
      await this.rag.admit(actor);
      const ai = this.rag.makeAI(original.config.embeddingProfile);
      const { mode,topic,section,language,difficulty } = original.config;
      await auditItems(ai,{mode,topic,section,language,difficulty},items);
      return await this.artifact(actor,book,'edit',id,{items,revision:input.revision});
    } catch (error) { throw learningError(error); }
  }

  async manage(actor, book, action, id, input = {}) {
    if (action === 'edit') return this.edit(actor, book, id, input);
    if (!['read','list','save','rename','delete','studio'].includes(action)) throw invalid();
    const title = action === 'rename' ? optionalText(input.title,80) : '';
    if (action === 'rename' && !title) throw invalid();
    const item = await this.artifact(actor,book,action,id,title ? {title} : {});
    if (action !== 'studio') return item;
    // All requests, including retries, open the same native draft. Never overwrite edits.
    const quiz = await this.library.save(actor,{ id:'q_'+item.id, originKey:'learning:'+book+':'+item.id,
      title:item.title,category:'Học liệu',desc:'Soạn từ học liệu đã lưu trong sổ.',status:'draft',
      questions:item.material.items.map(i => i.question) });
    if (quiz.deletedAt) throw new GameError('Bản quiz nằm trong thùng rác. Hãy khôi phục từ thư viện.',409);
    return { quiz };
  }

  async generate(actor, input, options = {}) {
    const config = toolConfig(input);
    const query = config.passage || config.topic || config.section || names[config.kind];
    const selection = config.section || config.passage || !config.topic ?
      {section:config.section || null,passage:config.passage || null} :
      config.kind === 'comparison' ? {balanceRanking:true} : null;
    try {
      const {ai,search,evidence} = await this.rag.retrieve(actor, { ...config,question:query,consent:input.consent,topK:12 },
        query, selection);
      if (!evidence.length || (config.kind === 'comparison' && config.sourceIds.some(id => !evidence.some(e => e.row.source_id === id)))) throw notEnough();
      const schema = materialSchema(config);
      const task = {mode:config.mode,topic:config.topic,section:config.section,passage:config.passage,
        language:config.language,count:config.count,difficulty:config.difficulty};
      const gen = await ai.generate({systemInstruction:authorPrompt+'\n'+modes[config.kind][config.mode],
        prompt:JSON.stringify({task,evidence:evidence.map(e => ({ ...e.item, sourceNumber:config.sourceIds.indexOf(e.row.source_id)+1 }))}), schema,validate:v => matches(schema,v),maxOutputTokens:6500});
      const items = checkMaterial(config,gen.value,evidence);
      await auditItems(ai,task,items);
      if (!await this.rag.recheckEvidence(search,evidence)) throw new GameError('Nguồn đã thay đổi. Hãy tạo lại học liệu.',409);
      const provenance = [...new Map(evidence.map(({row}) => [row.source_id,{source_id:row.source_id,version:row.processing_version}])).values()];
      return await this.artifact(actor,config.notebookId,'preview',null,{
        kind:config.kind,title:(names[config.kind]+(config.topic || config.section ? ' · '+(config.topic || config.section) : '')).slice(0,80),
        config:{...config,...(options.studyFocus ? {studyFocus:options.studyFocus} : {}),model:gen.model,promptVersion:1,embeddingProfile:{model:search.p_snapshot[0].model,dimensions:search.p_snapshot[0].dimensions}},provenance,
        material:{items,coverage:{used:evidence.length,total:search.p_snapshot.reduce((n,r) => n+r.chunks,0)}}
      });
    } catch (error) {
      throw learningError(error);
    }
  }
}

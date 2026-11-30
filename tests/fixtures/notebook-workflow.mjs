import assert from 'node:assert/strict';
import { handleApi } from '../../server/api.mjs';
import { DocumentService } from '../../server/document-service.mjs';
import { DocumentWorker } from '../../server/document-worker.mjs';
import { RagService } from '../../server/rag.mjs';
import { NotebookChatService } from '../../server/notebook-chat.mjs';
import { GameError } from '../../server/errors.mjs';

const argumentsByRpc = {
  quizzo_document_action: ['p_actor','p_action','p_id','p_data'],
  quizzo_document_worker: ['p_action','p_id','p_lease','p_data'],
  quizzo_notebook_read: ['p_actor','p_action','p_id'],
  quizzo_notebook_manage: ['p_actor','p_book','p_action','p_data'],
  quizzo_chat_action: ['p_actor','p_action','p_id','p_data'],
  quizzo_hit_limit: ['p_key','p_max','p_seconds'],
  quizzo_rag_scope: ['p_actor','p_notebook','p_sources'],
  quizzo_rag_search: ['p_actor','p_notebook','p_sources','p_snapshot','p_embedding','p_terms','p_limit','p_min','p_keyword_weight'],
  quizzo_rag_recheck: ['p_actor','p_notebook','p_sources','p_snapshot','p_references']
};
const jsonFields = new Set(['p_data','p_snapshot','p_references']);

export async function verifyNotebookWorkflow(db) {
  const teacher = crypto.randomUUID(), student = crypto.randomUUID(), peer = crypto.randomUUID();
  const roleMap = new Map([['teacher-session-for-local-test', teacher], ['student-session-for-local-test', student], ['peer-session-for-local-test', peer]]);
  const classId = crypto.randomUUID(), studentId = crypto.randomUUID(), peerId = crypto.randomUUID();
  const studentEmail = 'local-student@example.test', peerEmail = 'local-peer@example.test';
  const workspace = { classes: [{ id:classId, name:'Lớp 10', students:[{id:studentId,name:'A'},{id:peerId,name:'B'}] }], folders:[] };
  const files = new Map();
  const storage = {
    async signed(path, upload) { return (upload ? 'fixture:upload/' : 'fixture:read/') + path; },
    async read(source) {
      assert.ok(files.has(source.storage_path));
      return { bytes: files.get(source.storage_path), mime: source.mime_type };
    }
  };
  const client = {
    async request(path, { body, admin }) {
      assert.ok(admin);
      const name = path.split('/').at(-1), args = argumentsByRpc[name];
      assert.ok(args, 'Expected a known procedure');
      await db.exec('savepoint api_call');
      try {
        const list = args.map((_, i) => '$' + (i + 1)).join(',');
        const values = args.map(key => jsonFields.has(key) ? JSON.stringify(body[key]) : body[key]);
        const result = (await db.query('select public.' + name + '(' + list + ') as result',values)).rows[0].result;
        await db.exec('release savepoint api_call');
        return result;
      } catch (error) {
        await db.exec('rollback to savepoint api_call; release savepoint api_call');
        const mapped = { PT404:404, PT409:409, PT402:402, PT413:413, '22023':400 };
        if (mapped[error.code]) throw new GameError('Fixture service error',mapped[error.code],error.code);
        throw error;
      }
    },
    async table(name, filter) {
      assert.equal(name, 'quizzo_source_chunks');
      return (await db.query(`select chunk_index,embedding_model,embedding_dimension,chunking_version
        from quizzo_source_chunks where source_id=$1 and processing_version=$2`, [
        filter.source_id.slice(3), Number(filter.processing_version.slice(3))
      ])).rows;
    }
  };
  const vector = [1,...Array(127).fill(0)];
  const worker = new DocumentWorker(client,{ GEMINI_EMBEDDING_DIMENSIONS:'128' }, {
    storage, createEmbedding: profile => ({ async embedBatch(items) {
      return { model: profile.model,dimensions: profile.dimensions,vectors:items.map(() => vector) };
    }})
  });
  const rag = new RagService(client,{}, { enabled: true, makeAI: profile => ({
    async embed() { return {...profile,vector}; },
    async generate({prompt}) {
      const evidence = JSON.parse(prompt).evidence[0];
      return { value:{ outcome:'supported',missing:'',claims:[{
        text:evidence.text, evidence:[{id:evidence.id,quote:evidence.text}]
      }] } };
    }
  }) });
  const services = {
    accounts:{ async require(session) {
      if (!roleMap.has(session)) throw new GameError('Unauthorized',401);
      return {id:roleMap.get(session)};
    }},
    documents:new DocumentService(client,storage),rag,chat:new NotebookChatService(client,rag)
  };
  async function invoke(session, path, input, expected = 200) {
    const request = new Request('https://quizzo.test/api/documents/' + path,{
      method:input === undefined ? 'GET' : 'POST',
      headers:{'Content-Type':'application/json',Cookie:'quizzo_session='+session},
      ...(input === undefined ? {} : {body:JSON.stringify(input)})
    });
    const result = await handleApi(request,null,[],null,services);
    const output = await result.json();
    assert.equal(result.status,expected,path+' '+JSON.stringify(output));
    return output;
  }
  const teach = 'teacher-session-for-local-test', learn = 'student-session-for-local-test', another = 'peer-session-for-local-test';
  async function upload(session, notebook, content, queued=false) {
    const bytes = new TextEncoder().encode(content);
    const result = await invoke(session,'uploads',{
      notebookId:notebook,requestId:crypto.randomUUID(),name:'Bài đọc.txt',mime:'text/plain',size:bytes.length,consent:true
    },201);
    files.set(result.uploadUrl.slice('fixture:upload/'.length),bytes);
    const pending = await invoke(session,'sources/'+result.source.id+'/finalize',{});
    assert.equal(pending.status,'pending');
    if(queued)return result.source.id;
    assert.equal(await worker.processNext(),true);
    const status = await invoke(session,'sources?notebook='+notebook);
    assert.equal(status.sources[0].status,'ready');
    return result.source.id;
  }
  async function ask(session, book, question) {
    const chat = await invoke(session,'notebooks/'+book+'/conversations',{title:'Hội thoại'},201);
    const turn = await invoke(session,'conversations/'+chat.id+'/turns',{
      requestId:crypto.randomUUID(),question,consent:true
    });
    assert.equal(turn.response.grounded,true);
    assert.equal(turn.response.citations.length,1);
    return {chat,turn};
  }
  // Isolated transaction makes the workflow reproducible and keeps RAG evaluation counts unchanged.
  await db.exec('begin');
  try {
    await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now()),($3,$4,now()),($5,$6,now())',
      [teacher,'local-teacher@example.test',student,studentEmail,peer,peerEmail]);
    await db.query('insert into quizzo_teacher_accounts(owner_id,workspace) values($1,$2)',[teacher,JSON.stringify(workspace)]);
    const shared = await invoke(teach,'notebooks',{title:'Tài liệu vật lý'},201);
    const source = await upload(teach,shared.id,'Trọng lực hướng về tâm Trái Đất.');
    await invoke(learn,'sources/'+source+'/download',{},404);
    const t = await ask(teach,shared.id,'Trọng lực hướng về đâu?');
    assert.equal(t.turn.response.citations[0].sourceId,source);
    assert.match((await invoke(teach,'sources/'+source+'/download',{})).url,/fixture:read/);
    await invoke(teach,'notebooks/'+shared.id+'/sharing',{action:'link',classId,studentId,email:studentEmail});
    await invoke(teach,'notebooks/'+shared.id+'/sharing',{action:'link',classId,studentId:peerId,email:peerEmail});
    await invoke(teach,'notebooks/'+shared.id+'/sharing',{action:'grant',classId});
    const learnerBooks = await invoke(learn,'notebooks');
    assert.equal(learnerBooks.notebooks.find(book => book.id===shared.id).role,'viewer');
    const personal = await invoke(learn,'notebooks',{title:'Ghi chú riêng'},201);
    await upload(learn,personal.id,'Vận tốc đo bằng mét trên giây.');
    const studentOwn = await ask(learn,personal.id,'Đơn vị vận tốc?');
    assert.match((await invoke(learn,'conversations/'+studentOwn.chat.id)).turns[0].response.answer,/mét trên giây/);
    await invoke(another,'sources?notebook='+personal.id,undefined,404);
    const sharedChat = await ask(learn,shared.id,'Trọng lực hướng về đâu?');
    await invoke(another,'conversations/'+sharedChat.chat.id,undefined,404);
    await invoke(learn,'sources/'+source+'/delete',{},404);
    await invoke(teach,'sources/'+source+'/delete',{});
    assert.equal((await invoke(learn,'conversations/'+sharedChat.chat.id)).turns[0].response.outcome,'source_unavailable');
    await invoke(teach,'notebooks/'+shared.id+'/sharing',{action:'unlink',classId,studentId});
    await invoke(learn,'conversations/'+sharedChat.chat.id,undefined,404);
    const batch=await invoke(teach,'notebooks',{title:'Kiểm tra 10 tệp'},201);
    const peerBook=await invoke(another,'notebooks',{title:'Bài đọc thêm'},201);
    const books=[[teach,batch.id],[learn,personal.id],[another,peerBook.id]];
    const ids=[];
    for(let i=0;i<10;i++)ids.push(await upload(...books[i%3],'Tài liệu kiểm tra số '+i,true));
    assert.equal(await worker.drain(),10);
    const sources=[];
    for(const [session,book] of books)sources.push(...(await invoke(session,'sources?notebook='+book)).sources);
    assert.equal(sources.filter(s=>ids.includes(s.id)&&s.status==='ready').length,10);
  } finally {
    await db.exec('rollback');
  }
}

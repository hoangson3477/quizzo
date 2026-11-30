import {lexicalEmbedding,lexicalModel} from '../server/lexical-embedding.mjs';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildEvidence, questionTerms } from '../server/rag-context.mjs';
import { evaluationCases, fixtureVector } from '../tests/fixtures/rag-cases.mjs';

// Optional local SQL evaluator. Pass the PGlite dist/index.js path from a temporary installation.
if (!process.argv[2]) throw new Error('Pass the path to a local PGlite installation.');
const { PGlite } = await import(pathToFileURL(resolve(process.argv[2])).href);
const db = new PGlite();
const root = new URL('../supabase/migrations/', import.meta.url);
const actor = '11111111-1111-4111-a111-111111111111';
const other = '22222222-2222-4222-a222-222222222222';
const profile = { model: 'gemini-embedding-001', dimensions: 128 };
const measure = { semantic: { hits: 0, expected: 0, topHit: 0 }, hybrid: { hits: 0, expected: 0, topHit: 0 } };
try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create schema storage;
    create function auth.uid() returns uuid language sql as 'select null::uuid';
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,raw_app_meta_data jsonb default '{}');
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(id uuid default gen_random_uuid(),bucket_id text);
    alter table storage.objects enable row level security;`);
  for (const name of readdirSync(root).filter(n => n.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(new URL(name, root), 'utf8'));
  }
  if (process.argv.includes('--notebook')) {
    await db.exec(readFileSync(new URL('./notebook-chat-check.sql', import.meta.url),'utf8'));
    console.log('Notebook, sharing and chat SQL assertions passed.');
    const { verifyNotebookWorkflow } = await import('../tests/fixtures/notebook-workflow.mjs');
    await verifyNotebookWorkflow(db);
    console.log('Teacher and student API, worker, RAG and citation workflow passed with mocked Storage and Gemini.');
  }
  if (process.argv.includes('--learning') || process.argv.includes('--study')) {
    const { verifyLearningWorkflow } = await import('../tests/fixtures/learning-workflow.mjs');
    await verifyLearningWorkflow(db,process.argv.includes('--study'));
  }
  const query = async (sql, args = []) => (await db.query(sql, args)).rows[0]?.value;
  await db.query('insert into auth.users(id) values($1),($2)', [actor, other]);
  const notebook = async owner => query('insert into quizzo_notebooks(owner_id,title) values($1,$2) returning id as value', [owner, 'Synthetic']);
  async function seed(owner, book, rows, model=profile.model) {
    const ids = new Map();
    for (const [label, content, cosine] of rows) {
      if (!ids.has(label)) {
        const id = crypto.randomUUID();
        await db.query(`insert into quizzo_sources(id,owner_id,notebook_id,original_name,mime_type,file_size,storage_path,status,processing_profile,processing_metadata)
          values($1,$2,$3,$4,'text/plain',42,$5,'ready',$6,$7)`, [
          id, owner, book, label, owner + '/' + id, JSON.stringify({...profile,model}),
          JSON.stringify({ chunkCount: rows.filter(row => row[0] === label).length })
        ]);
        ids.set(label, { id, index: 0 });
      }
      const entry = ids.get(label);
      await db.query(`insert into quizzo_source_chunks(source_id,processing_version,chunk_index,content,locator,embedding,embedding_model,embedding_dimension,chunking_version)
       values($1,1,$2,$3,$4,$5,$6,128,1)`, [
        entry.id, entry.index++, content, JSON.stringify({ pageNumber: entry.index }), Array.isArray(cosine)?cosine:fixtureVector(cosine), model
      ]);
    }
    return ids;
  }
  const otherBook = await notebook(actor);
  const outside = await seed(actor, otherBook, [['Other notebook', 'Private from the same account in another notebook.', .98]]);
  const privateBook = await notebook(other);
  const hidden = await seed(other, privateBook, [['SECRET', 'Private material', .99]]);
  await assert.rejects(query('select quizzo_rag_scope($1,$2,$3) as value', [actor, privateBook, null]), { code: 'PT404' });
  const grants = await query(`select has_function_privilege('authenticated',
    'public.quizzo_rag_search(uuid,uuid,uuid[],jsonb,double precision[],text[],integer,double precision,double precision)','EXECUTE') as value`);
  assert.equal(grants, false);
  await db.exec('set role authenticated');
  try {
    await assert.rejects(query('select quizzo_rag_scope($1,$2,$3) as value', [actor, otherBook, null]), { code: '42501' });
  } finally { await db.exec('reset role'); }
  await db.exec('set role service_role');
  try {
    const serviceScope = await query('select quizzo_rag_scope($1,$2,$3) as value', [actor, otherBook, null]);
    assert.equal(serviceScope[0].id, outside.get('Other notebook').id);
  } finally { await db.exec('reset role'); }
  // Labels are chunk indices within three short Vietnamese lessons.
  const lessons=[
    ['Vectơ','Vectơ có độ dài và hướng.','Hai vectơ bằng nhau khi cùng hướng và cùng độ dài.','Trung điểm M có tọa độ ((xA+xB)/2, (yA+yB)/2).','Tích vô hướng bằng không khi hai vectơ khác không vuông góc.'],
    ['Điện','Điện trở tính theo R = U/I, đơn vị ôm.','Mạch nối tiếp có cùng cường độ dòng điện qua mọi điện trở.','Trong mạch song song, hiệu điện thế hai đầu mỗi nhánh bằng nhau.','Công suất điện P = U × I có đơn vị watt.'],
    ['Sinh học','Diệp lục hấp thụ ánh sáng cho quang hợp.','Khí khổng điều chỉnh trao đổi khí ở lá.','Mạch gỗ vận chuyển nước từ rễ lên lá.','Mạch rây vận chuyển đường từ lá tới cơ quan dự trữ.']
  ];
  const questions=[
    ['Vectơ gồm độ dài và gì?',0,0],['Khi nào hai vectơ bằng nhau?',0,1],['Tọa độ trung điểm M?',0,2],['Hai vectơ vuông góc cho tích gì?',0,3],['trung diem M',0,2],['(xA+xB)/2 xuất hiện ở đâu?',0,2],
    ['Điện trở R có đơn vị gì?',1,0],['Cường độ qua các phần tử mắc nối tiếp?',1,1],['Hiệu điện thế mỗi nhánh song song?',1,2],['P = U × I là gì?',1,3],['Đo bằng watt là đại lượng nào?',1,3],['R = U/I',1,0],
    ['Chất nào hấp thụ ánh sáng?',2,0],['Bộ phận nào điều chỉnh trao đổi khí?',2,1],['Nước từ rễ lên lá theo đường nào?',2,2],['Đường từ lá tới cơ quan dự trữ đi bằng gì?',2,3],['mach ray',2,3],['Khí khổng làm gì?',2,1],
    ['Ai sáng tác Tiến quân ca?'],['Sao Thổ có bao nhiêu vệ tinh?']
  ];
  const embed=lexicalEmbedding(128),book=await notebook(actor),chunks=[];
  for(const [label,...passages] of lessons)for(const passage of passages)
    chunks.push([label,passage,(await embed.embed(passage)).vector]);
  await seed(actor,book,chunks,lexicalModel);
  const snapshot=await query('select quizzo_rag_scope($1,$2,$3) as value',[actor,book,null]);
  let hits=0,empty=0;
  for(const [question,lesson,index] of questions){
    const rows=await query('select quizzo_rag_search($1,$2,$3,$4,$5,$6,$7,$8,$9) as value',
      [actor,book,null,JSON.stringify(snapshot),(await embed.embed(question)).vector,questionTerms(question),3,null,0]);
    if(lesson===undefined){if(!rows.length)empty++;}
    else if(rows.some(row=>row.original_name===lessons[lesson][0]&&row.chunk_index===index))hits++;
    else console.log('Lexical miss:',question);
  }
  console.log('Lexical SQL benchmark: top-3 '+hits+'/18; empty on unrelated questions '+empty+'/2');
  let checks = 0;
  for (const test of evaluationCases) {
    const book = await notebook(actor);
    const sourceIds = await seed(actor, book, test.rows);
    const scope = [actor, book, null];
    const snapshot = await query('select quizzo_rag_scope($1,$2,$3) as value', scope);
    assert.equal(snapshot.length, sourceIds.size);
    const results = {};
    const find = (ids, state, weight, vector = fixtureVector()) =>
      query('select quizzo_rag_search($1,$2,$3,$4,$5,$6,$7,$8,$9) as value', [
        actor, book, ids, JSON.stringify(state), vector, questionTerms(test.question), test.k * 3, .35, weight
      ]);
    for (const [name, weight] of [['semantic', 0], ['hybrid', .35]]) {
      const retrieved = buildEvidence(await find(null, snapshot, weight), { topK: test.k, contextBytes: 12000 }).map(e => e.row);
      assert.ok(retrieved.every(row => row.original_name !== 'SECRET'));
      const items = retrieved.map(r => r.original_name + ':' + r.chunk_index);
      if (!test.expected.length) assert.deepEqual(items, []);
      const hits = test.expected.filter(id => items.includes(id)).length;
      measure[name].hits += hits;
      measure[name].expected += test.expected.length;
      if (test.expected.includes(items[0])) measure[name].topHit++;
      results[name] = items;
      if (name === 'hybrid') assert.equal(hits, test.expected.length, test.name);
    }
    console.log(test.name, JSON.stringify(results));

    if (test.name === 'multiple-sources') {
      const chosen = [sourceIds.get('Sinh học').id];
      const selected = await query('select quizzo_rag_scope($1,$2,$3) as value', [actor,book,chosen]);
      assert.deepEqual((await find(chosen, selected, 0)).map(row => row.source_id), chosen);
      await assert.rejects(find([hidden.get('SECRET').id], snapshot, 0), { code: 'PT404' });
      await assert.rejects(find([outside.get('Other notebook').id], snapshot, 0), { code: 'PT404' });
      await assert.rejects(find(null, snapshot, 0, fixtureVector(1, 256)), { code: '22023' });
      const rows = await find(null, snapshot, 0);
      const recheck = references => query('select quizzo_rag_recheck($1,$2,$3,$4,$5) as value', [
        ...scope, JSON.stringify(snapshot), JSON.stringify(references)
      ]);
      assert.equal(await recheck(rows), true);
      assert.equal(await recheck([{ ...rows[0], chunk_index: 100000 }]), false);
      assert.equal(await recheck([{ ...rows[0], locator: {pageNumber:999} }]), false);
      await db.query("update quizzo_sources set status='deleted' where id=$1", [chosen[0]]);
      assert.equal(await recheck(rows), false);
      await assert.rejects(find(null, snapshot, 0), { code: 'PT409' });
      checks += 8;
    }
  }
  assert.ok(measure.hybrid.hits > measure.semantic.hits, 'Hybrid should help named terms and formulas in the fixture');
  console.log(JSON.stringify({ cases: evaluationCases.length, ...measure, additionalScopeAndCitationChecks: checks }));
} finally {
  await db.close();
}

import assert from 'node:assert/strict';
import { handleApi } from '../../server/api.mjs';
import { PersonalStudy } from '../../server/personal-study.mjs';
import { verifyStudyWorkflow } from './study-workflow.mjs';
import { RagService } from '../../server/rag.mjs';
import { LearningTools } from '../../server/learning-tools.mjs';
import { SupabaseLibrary } from '../../server/supabase-backend.mjs';
import { GameError } from '../../server/errors.mjs';

export async function verifyLearningWorkflow(db, studyAudit=false) {
  const teacher=crypto.randomUUID(), student=crypto.randomUUID(), outsider=crypto.randomUUID(), book=crypto.randomUUID();
  const source=crypto.randomUUID(), translation=crypto.randomUUID(), otherSource=crypto.randomUUID(), otherBook=crypto.randomUUID();
  const classId=crypto.randomUUID(), roster=crypto.randomUUID(), vec=[1,...Array(127).fill(0)];
  const endpoint='notebooks/'+book+'/learning';
  const rpcArgs={
    quizzo_study_history:'p_actor',quizzo_study_class:'p_actor p_class',quizzo_study_practice_save:'p_actor p_book p_id p_revision p_correct',
    quizzo_rag_search:'p_actor p_notebook p_sources p_snapshot p_embedding p_terms p_limit p_min p_keyword_weight',
    quizzo_hit_limit:'p_key p_max p_seconds',quizzo_rag_scope:'p_actor p_notebook p_sources',
    quizzo_learning_sample:'p_actor p_notebook p_sources p_snapshot p_section p_passage p_limit',
    quizzo_rag_recheck:'p_actor p_notebook p_sources p_snapshot p_references',
    quizzo_learning_artifact:'p_actor p_book p_action p_id p_data',quizzo_save_quiz:'p_document p_id p_expected_version'
  };
  async function sqlCall(action) {
    await db.exec('savepoint api_operation');
    try {
      const value=await action();
      await db.exec('release savepoint api_operation');
      return value;
    } catch(error) {
      await db.exec('rollback to savepoint api_operation; release savepoint api_operation');
      if (/^PT\d{3}$/.test(error.code)) throw new GameError('SQL rejected request',Number(error.code.slice(2)),error.code);
      throw error;
    }
  }
  const client={
    async request(path,{admin,token,body}) {
      const name=path.split('/').at(-1);
      return sqlCall(async()=>{
        if (admin) await db.exec('set local role service_role');
        else {
          assert.ok([teacher,student].includes(token));
          await db.query("select set_config('test.actor',$1,true)",[token]);
          await db.exec('set local role authenticated');
        }
        const values=rpcArgs[name].split(' ').map(k=>['p_data','p_snapshot','p_references','p_document'].includes(k)?JSON.stringify(body[k]):body[k]);
        const result=await db.query('select public.'+name+'('+values.map((_,i)=>'$'+(i+1)).join(',')+') as v',values);
        await db.exec('reset role');
        return result.rows[0].v;
      });
    },
    async table(name,filters,{token}) {
      assert.equal(name,'quizzo_quizzes');
      const id=filters.id.slice(3);
      return (await db.query(`select q.*, (select jsonb_agg(jsonb_build_object('position',position,'payload',payload) order by position)
        from quizzo_questions where quiz_id=q.id) as quizzo_questions from quizzo_quizzes q where q.owner_id=$1 and q.id=$2`,[token,id])).rows;
    }
  };
  const accounts={async require(session){if (![teacher,student,outsider].includes(session)) throw new GameError('Sign in',401);return {id:session};},token:actor=>actor};
  const library=new SupabaseLibrary(client,accounts);
  let contexts=[];
  const rag=new RagService(client,{}, {enabled:true,makeAI:profile=>({
    async embed(){return {...profile,vector:vec};},
    async generate({prompt}) {
      const data=JSON.parse(prompt);
      if (!data.evidence) return {model:'fixture',value:{accepted:data.items.map(()=>true)}};
      const {task,evidence}=data; contexts=evidence;
      const one=evidence[0], refs=[{id:one.id,quote:one.text}];
      let items;
      if (task.mode==='single') items=[
        {text:'Which variable is measured?',options:['Travel time','Mass'],correctAnswer:'Travel time',explanation:one.text,
          topic:'Motion',difficulty:task.difficulty,evidence:refs},
        {text:'What unit measures time?',options:['Seconds','Metres'],correctAnswer:'Seconds',explanation:one.text,
          topic:'Motion',difficulty:task.difficulty,evidence:refs}];
      else if (task.mode==='compare') {
        const english=evidence.find(e=>e.source==='Motion.txt'), vietnamese=evidence.find(e=>e.source==='Chuyển động.txt');
        items=[{heading:'Đơn vị thời gian',text:'Cả hai nguồn đo thời gian bằng giây.',aspect:'similarity',
          evidence:[english,vietnamese].map(e=>({id:e.id,quote:e.text}))}];
      } else items=[{heading:'Thời gian',text:one.text,evidence:refs}];
      return {model:'fixture',value:{outcome:'supported',items}};
    }
  })});
  const services={accounts,library,documents:{},learning:new LearningTools(rag,library)};
  services.study=new PersonalStudy(client,services.learning);
  async function api(actor,path,body,status=200) {
    const response=await handleApi(new Request('https://quizzo.test/api/'+path,{
      method:body===undefined?'GET':'POST',headers:{Cookie:'quizzo_session='+actor,'Content-Type':'application/json'},
      ...(body===undefined?{}:{body:JSON.stringify(body)})
    }),null,[],null,services);
    const value=await response.json(); assert.equal(response.status,status,path+' '+JSON.stringify(value));return value;
  }
  const doc=(actor,path,body,status)=>api(actor,'documents/'+path,body,status);
  const gen=(actor,params,status=201)=>doc(actor,'learning/generate',{kind:'summary',mode:'short',notebookId:book,sourceIds:[source],consent:true,...params},status);
  await db.exec('begin');
  try {
    await db.exec(`create or replace function auth.uid() returns uuid language sql stable as $f$
      select nullif(current_setting('test.actor',true),'')::uuid $f$`);
    await db.query(`insert into auth.users(id,raw_app_meta_data) values($1,'{"quizzo_role":"teacher"}'),($2,'{}'),($3,'{}')`,[teacher,student,outsider]);
    await db.query('insert into quizzo_notebooks(id,owner_id,title) values($1,$2,$3),($4,$5,$6)',[book,teacher,'Physics',otherBook,outsider,'Outside']);
    const ws={classes:[{id:classId,students:[{id:roster,name:'Student'}]}]};
    await db.query('insert into quizzo_teacher_accounts(owner_id,workspace) values($1,$2),($3,$2)',[teacher,JSON.stringify(ws),student]);
    await db.query('insert into quizzo_roster_accounts(teacher_id,class_id,student_id,user_id) values($1,$2,$3,$4)',[teacher,classId,roster,student]);
    await db.query('insert into quizzo_notebook_shares(notebook_id,teacher_id,class_id) values($1,$2,$3)',[book,teacher,classId]);
    for (const [id,owner,b,n] of [[source,teacher,book,64],[translation,teacher,book,1],[otherSource,outsider,otherBook,1]]) {
      await db.query(`insert into quizzo_sources(id,owner_id,notebook_id,original_name,mime_type,file_size,storage_path,status,processing_profile,processing_metadata)
        values($1,$2,$3,'Motion.txt','text/plain',860,$4,'ready','{"model":"gemini-embedding-001","dimensions":128}',$5)`,
        [id,owner,b,owner+'/'+id,JSON.stringify({chunkCount:n})]);
      await db.query(`insert into quizzo_source_chunks(source_id,processing_version,chunk_index,content,locator,embedding,embedding_model,embedding_dimension,chunking_version)
        select $1,1,i,'Travel time is measured in seconds. Example '||i||'.',jsonb_build_object('pageNumber',i+1,'sectionTitle',
          case when i>=32 then 'Ứng dụng' else 'Motion' end),$2::double precision[],'gemini-embedding-001',128,1 from generate_series(0,$3::int-1)i`,[id,vec,n]);
    }
    await db.query("update quizzo_sources set original_name='Chuyển động.txt' where id=$1",[translation]);
    await db.query("update quizzo_source_chunks set content='Thời gian chuyển động được đo bằng giây.' where source_id=$1",[translation]);
    const acl=await db.query(`select has_table_privilege('authenticated','quizzo_ai_artifacts','select') as tbl,
      has_function_privilege('authenticated','quizzo_learning_artifact(uuid,uuid,text,uuid,jsonb)','execute') as rpc,
      has_function_privilege('anon','quizzo_learning_sample(uuid,uuid,uuid[],jsonb,text,text,integer)','execute') as sample`);
    assert.deepEqual(acl.rows[0],{tbl:false,rpc:false,sample:false});
    await gen('',{},401);await gen(outsider,{},404);await gen(student,{sourceIds:[otherSource]},404);
    const draft=await gen(teacher,{kind:'quiz',mode:'single',count:2,language:'en'});
    assert.equal(draft.canExport,true);assert.equal(draft.saved,false);
    assert.ok(contexts.some(e=>e.location.pageNumber===64));
    assert.ok(contexts.length<=12);assert.equal(draft.material.coverage.total,64);
    const comparison=await gen(teacher,{kind:'comparison',mode:'compare',sourceIds:[source,translation]});
    assert.deepEqual(new Set(comparison.material.items[0].citations.map(c=>c.sourceId)),new Set([source,translation]));
    const path=endpoint+'/'+draft.id;
    assert.deepEqual(await doc(teacher,endpoint),[]);
    await doc(student,path,undefined,404);
    await doc(student,path+'/save',{},404);
    assert.equal((await doc(teacher,path+'/save',{})).saved,true);
    assert.equal((await doc(teacher,path+'/rename',{title:'Motion quiz'})).title,'Motion quiz');
    const first=(await doc(teacher,path+'/studio',{})).quiz;
    assert.equal(first.status,'draft');assert.equal(first.questions.length,2);assert.equal(first.learningOrigin.artifactId,draft.id);
    await assert.rejects(library.playable(teacher,first.id),{code:'QUIZ_DRAFT'});
    const edited=await api(teacher,'library/'+first.id,{...first,questions:[{...first.questions[0],answers:['Mass','Travel time'],correct:1}]});
    const again=(await doc(teacher,path+'/studio',{})).quiz;
    assert.equal(again.version,edited.version);assert.equal(again.questions.length,1);assert.equal(again.questions[0].correct,1);
    await db.query("update auth.users set raw_app_meta_data='{}' where id=$1",[teacher]);
    await api(teacher,'library/'+first.id,{...edited,status:'ready'},403);
    await db.query(`update auth.users set raw_app_meta_data='{"quizzo_role":"teacher"}' where id=$1`,[teacher]);
    assert.equal((await api(teacher,'library/'+first.id,{...edited,status:'ready'})).status,'ready');
    assert.equal((await db.query('select count(*)::int as n from quizzo_assignments')).rows[0].n,0);
    await doc(teacher,path+'/delete',{},422);
    const chapter=await gen(student,{mode:'chapter',section:'ứng dụng'});
    assert.ok(contexts.every(e=>e.location.pageNumber>=33));assert.ok(chapter.material.items[0].citations[0].pageNumber>=33);
    await gen(student,{mode:'chapter',section:'missing section'},422);
    const passage=await gen(student,{kind:'explanation',mode:'passage',passage:'Example 54.'});
    assert.equal(passage.material.coverage.used,1);assert.equal(passage.material.items[0].citations[0].pageNumber,55);
    await doc(student,endpoint+'/'+passage.id+'/save',{});
    const personal=await gen(student,{kind:'quiz',mode:'single',count:2});
    assert.equal(personal.canExport,false);await doc(student,endpoint+'/'+personal.id+'/studio',{},403);
    const edits={revision:personal.revision,consent:true,questions:[{sourceIndex:0,question:{
      ...personal.material.items[0].question,answers:['Mass','Travel time'],correct:1}}]};
    const editPath=endpoint+'/'+personal.id+'/edit';
    await doc(outsider,editPath,edits,404);
    const repaired=await doc(student,editPath,edits);
    assert.equal(repaired.saved,true);assert.equal(repaired.revision,2);assert.equal(repaired.material.items.length,1);
    assert.equal(repaired.material.items[0].question.correct,1);
    assert.deepEqual(repaired.material.items[0].citations,personal.material.items[0].citations);
    await doc(student,editPath,edits,409);
    await doc(student,endpoint+'/'+personal.id+'/delete',{});
    await doc(student,endpoint+'/'+personal.id,undefined,404);
    if(studyAudit) await verifyStudyWorkflow({db,doc,teacher,student,outsider,book,source,otherSource,classId,roster});
    await db.query("update quizzo_sources set status='deleted' where id=$1",[source]);
    await doc(teacher,path,undefined,409);
    const stale=await doc(student,endpoint);
    assert.equal(stale[0].available,false);assert.doesNotMatch(JSON.stringify(stale),/seconds|Motion|Example/);
    await db.query('delete from quizzo_notebook_shares where notebook_id=$1',[book]);
    await doc(student,endpoint,undefined,404);
    console.log('Learning API/SQL workflows passed: 64-chunk coverage, chapter/passage scope, shared access, traceability, native quiz editing, teacher approval and revocation.');
  } finally {await db.exec('rollback');}
}

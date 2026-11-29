import assert from 'node:assert/strict';
import {scoreHomework} from '../../server/teacher.mjs';

// Runs inside the Phase 5 transaction with its real notebook, sources and roster.
export async function verifyStudyWorkflow({db,doc,teacher,student,outsider,book,source,otherSource,classId,roster}){
  await db.exec('savepoint study_suite');
  try{
    const participants=[roster,...Array.from({length:4},()=>crypto.randomUUID())];
    const rows=participants.map((id,i)=>({id,name:'Fixture '+i,code:'LOCAL'+i}));
    const q={type:'single',text:'Unit of time?',answers:['Seconds','Metres'],correct:0,duration:20};
    const quiz={id:'fixture',title:'Time',studyTopic:'Motion',questions:[q,{...q,text:'What does a clock measure?',answers:['Time','Mass']}]};
    const marks=JSON.stringify(scoreHomework(quiz,[{choice:1},{choice:1}]));
    const assignments=[];
    for(let i=0;i<4;i++){
      const id=crypto.randomUUID();assignments.push(id);
      await db.query(`insert into quizzo_assignments(id,owner_id,title,class_id,deadline,quiz,roster)
        values($1,$2,'Motion assignment',$3,now()+interval '1 day',$4,$5)`,[id,teacher,classId,JSON.stringify(quiz),JSON.stringify(rows)]);
      if(i===0){
        await db.exec('savepoint mismatch');
        await assert.rejects(db.query('select quizzo_study_submit($1,$2,$3,$4)',[outsider,id,roster,marks]),{code:'PT403'});
        await db.exec('rollback to savepoint mismatch; release savepoint mismatch');
        await db.query('select quizzo_homework_submit($1,$2,$3)',[id,roster,marks]);
        await db.query('select quizzo_study_submit($1,$2,$3,$4)',[student,id,roster,marks]);
        assert.equal((await db.query('select study_user_id from quizzo_submissions where assignment_id=$1',[id])).rows[0].study_user_id,null);
      }else{
        await db.query('select quizzo_study_submit($1,$2,$3,$4)',[student,id,roster,marks]);
        await db.query("update quizzo_submissions set created_at=now()-$2::int*interval '1 day' where assignment_id=$1",[id,i]);
      }
    }
    await doc('','study',undefined,401);
    assert.equal((await doc(outsider,'study')).history.length,0);
    assert.equal((await doc(teacher,'study')).history.length,0);
    const d=await doc(student,'study');
    assert.equal(d.history.length,3);assert.equal(d.topics[0].pattern,'review');
    assert.equal(d.topics[0].recent.total,6);assert.equal(d.topics[0].difficulty,'easy');
    await db.exec('savepoint missing_answer');
    await db.query("update quizzo_submissions set payload=payload #- '{review,0,answer}' where assignment_id=$1",[assignments[1]]);
    const incomplete=await doc(student,'study');assert.equal(incomplete.topics[0].total,5);
    assert.equal(incomplete.topics[0].pattern,'limited');
    await db.exec('rollback to savepoint missing_answer; release savepoint missing_answer');
    const classPath='study/classes/'+classId;
    assert.deepEqual((await doc(teacher,classPath)).topics,[]);
    for(const pupil of participants.slice(1))await db.query('select quizzo_homework_submit($1,$2,$3)',[assignments[0],pupil,marks]);
    const insights=await doc(teacher,classPath);
    assert.deepEqual(insights.topics,[{topic:'motion',participants:5,exercises:4,total:16,correct:0}]);
    assert.ok(!JSON.stringify(insights).includes(roster));await doc(student,classPath,undefined,404);
    await db.query(`update auth.users set raw_app_meta_data='{"quizzo_role":"teacher"}' where id=$1`,[outsider]);
    await doc(outsider,classPath,undefined,404);
    for(const [role,sig] of [['authenticated','quizzo_study_history(uuid)'],['anon','quizzo_study_submit(uuid,uuid,text,jsonb)'],
      ['authenticated','quizzo_study_class(uuid,uuid)'],['authenticated','quizzo_study_practice_save(uuid,uuid,uuid,integer,boolean[])']]){
      assert.equal((await db.query("select has_function_privilege($1,$2,'EXECUTE') as ok",[role,sig])).rows[0].ok,false);
    }
    assert.equal((await db.query("select has_table_privilege('authenticated','quizzo_study_practice','SELECT') as ok")).rows[0].ok,false);
    await db.query("delete from quizzo_rate_limits where key=$1",['rag:'+student]);
    const input={topic:'Motion',sourceIds:[source],notebookId:book,count:2,consent:true};
    await doc(student,'study/generate',{...input,sourceIds:[otherSource]},404);
    const a=await doc(student,'study/generate',input,201);
    assert.equal(a.config.difficulty,'easy');assert.equal(a.config.studyFocus,'motion');
    for(const item of a.material.items)assert.equal(item.citations[0].sourceId,source);
    assert.equal((await doc(student,'study')).history.length,3);
    const path='notebooks/'+book+'/learning/'+a.id+'/practice';
    const task=await doc(student,path);assert.equal(task.questions.length,2);assert.ok(!JSON.stringify(task).includes('"correct"'));
    const answers={revision:task.revision,answers:[{choice:0},{choice:0}]};
    await doc(teacher,path,answers,404);await doc(student,path,{...answers,revision:100},409);
    assert.equal((await doc(student,path,answers)).correct,2);
    assert.equal((await doc(student,path,{...answers,answers:[{choice:1},{choice:1}]})).correct,2);
    const done=await doc(student,'study');
    assert.equal(done.history.length,4);assert.equal(done.history[0].completedFocus,'motion');
    assert.equal(done.topics[0].pattern,'mixed');assert.ok(done.topics[0].resources.some(r=>r.id===a.id));
    assert.deepEqual(await doc(teacher,classPath),insights);
    await db.exec('savepoint changed_source');
    await db.query("update quizzo_sources set status='pending' where id=$1",[source]);
    const stale=await doc(student,'study');
    assert.equal(stale.history.length,3);assert.ok(!stale.topics[0].resources.some(r=>r.id===a.id));
    await db.exec('rollback to savepoint changed_source; release savepoint changed_source');
    await db.query('delete from quizzo_roster_accounts where user_id=$1',[student]);
    assert.equal((await doc(student,'study')).history.length,0);
    await db.query("update quizzo_study_practice set completed_at=now()-interval '91 days' where artifact_id=$1",[a.id]);
    await db.query("update quizzo_submissions set created_at=now()-interval '91 days' where study_user_id=$1",[student]);
    await db.exec('set local role service_role; select quizzo_study_cleanup(); reset role');
    assert.equal((await db.query('select count(*)::int as n from quizzo_study_practice')).rows[0].n,0);
    assert.equal((await db.query('select count(study_user_id)::int as n from quizzo_submissions')).rows[0].n,0);
    assert.equal((await db.query('select count(*)::int as n from quizzo_submissions')).rows[0].n,8);
    console.log('Study integration passed: identity, suppression, teacher scope, grounded generation, practice, revocation, retention.');
  }finally{await db.exec('rollback to savepoint study_suite; release savepoint study_suite');}
}

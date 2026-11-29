import test from 'node:test';
import assert from 'node:assert/strict';
import {PersonalStudy,studyDashboard} from '../server/personal-study.mjs';

const source=crypto.randomUUID(),book=crypto.randomUUID(),actor=crypto.randomUUID();
const resource={id:crypto.randomUUID(),notebookId:book,title:'Thẻ đã lưu',kind:'flashcards',topics:['Vận tốc']};
const scores=(...attempts)=>({resources:[resource,{...resource,title:'Khác',topics:['Động lượng']}],
  activity:attempts.map((answers,i)=>({id:String(i),kind:'homework',at:new Date(Date.UTC(2026,10,20-i)).toISOString(),
    title:'Bài '+i,marks:answers.map(correct=>({type:'single',topic:' Vận tốc ',correct}))}))});
const zero=[false,false], half=[true,false], full=[true,true];
const cases=[
  ['isolated error',[zero.slice(0,1)],'limited','medium',null],
  ['three sparse attempts',[[false],[false],[false]],'limited','medium',null],
  ['repeated errors',[zero,zero,half],'review','easy',null],
  ['mixed evidence',[full,zero,half],'mixed','medium',null],
  ['one poor result after successes',[zero,full,full],'mixed','medium',null],
  ['improvement',[full,full,full,zero,zero],'extend','hard','up'],
  ['decline',[zero,zero,half,full],'review','easy','down'],
  ['little change',[half,half,half,half],'review','easy','steady']
];
for(const [name,data,pattern,level,trend] of cases)test('study interpretation: '+name,()=>{
  const d=studyDashboard(scores(...data)), t=d.topics[0];
  assert.equal(t.pattern,pattern);assert.equal(t.difficulty,level);assert.equal(t.trend?.direction??null,trend);
  assert.equal(t.correct,data.flat().filter(Boolean).length);assert.equal(t.total,data.flat().length);
  assert.deepEqual(t.recent.scores,data.slice(0,3).map(rows=>({correct:rows.filter(Boolean).length,total:rows.length})));
  assert.equal(t.resources.length,1);assert.equal(t.resources[0].id,resource.id);
});
test('missing or ungraded records and untagged scores never create a weak topic',()=>{
  assert.deepEqual(studyDashboard(scores()).topics,[]);
  const input=scores(zero);input.activity[0].marks=[{type:'poll',correct:false},{type:'short_answer',correct:null},
    {type:'bogus',topic:'fabricated',correct:false},{type:'single',topic:null,correct:true}];
  const d=studyDashboard(input);assert.deepEqual(d.topics,[]);assert.equal(d.history[0].correct,1);assert.equal(d.types[0].total,1);
});
test('windowing counts only displayed observations and identifies the cap',()=>{
  const d=studyDashboard(scores(...Array(101).fill(full)));assert.equal(d.limited,true);assert.equal(d.history.length,100);
  assert.equal(d.topics[0].exercises,100);assert.equal(d.topics[0].total,200);
});
test('practice suggestions pass only the topic, source selection and configuration to Phase 5',async()=>{
  const calls=[];
  const service=new PersonalStudy({async request(path,{admin,body}){
    assert.ok(admin);assert.deepEqual(body,{p_actor:actor});return scores(zero,zero,zero);
  }},{async generate(...args){calls.push(args);return {kind:'quiz'};}});
  const input={topic:'VẬN TỐC',notebookId:book,sourceIds:[source],consent:true,ownerId:'foreign',history:'wrong',difficulty:'hard'};
  await service.generate(actor,input);
  assert.deepEqual(calls[0],[actor,{kind:'quiz',mode:'single',topic:'vận tốc',notebookId:book,sourceIds:[source],count:3,language:'vi',difficulty:'easy',consent:true},{studyFocus:'vận tốc'}]);
  await service.generate(actor,{...input,preference:'medium'});assert.equal(calls[1][1].difficulty,'medium');
  await assert.rejects(service.generate(actor,{...input,topic:'Unseen'}),{status:409});
  await assert.rejects(service.generate(actor,{...input,consent:false}),{status:400});
  assert.equal(calls.length,2);
});

test('homework API attaches only the verified opt-in session, preserving guest submission',async()=>{
  const {handleTeacherApi}=await import('../server/teacher-api.mjs');
  const {TeacherService}=await import('../server/teacher.mjs');
  const calls=[];
  const homework={id:book,owner_id:source,class_id:book,deadline:'2100-01-01',roster:[{id:source,name:'Demo',code:'FIXTURE'}],
    quiz:{questions:[{type:'single',text:'Unit?',answers:['s','kg'],correct:0}]}};
  const svc=new TeacherService({async request(path,{body}){calls.push([path,body]);return body.p_payload;}},{
    async require(token){assert.equal(token,'valid-session-for-unit-tests');return {id:actor};}
  });
  svc.publicAssignment=async()=>homework;svc.rows=async()=>[];
  const req=(trackStudy,header=actor)=>new Request('https://quizzo.test/api/homework/'+book+'/submit',{
    method:'POST',headers:{'content-type':'application/json','x-quizzo-user':header,Cookie:'quizzo_session=valid-session-for-unit-tests'},
    body:JSON.stringify({code:'FIXTURE',answers:[{choice:0}],trackStudy,studentId:'spoof',ownerId:'spoof',studyActor:'spoof'})
  });
  await handleTeacherApi(req(true),svc,null);
  assert.ok(calls.at(-1)[0].endsWith('quizzo_study_submit'));assert.equal(calls.at(-1)[1].p_actor,actor);
  assert.equal(calls.at(-1)[1].p_payload.review[0].correct,true);
  await handleTeacherApi(req(false),svc,null);assert.ok(calls.at(-1)[0].endsWith('quizzo_homework_submit'));assert.ok(!('p_actor' in calls.at(-1)[1]));
  await assert.rejects(handleTeacherApi(req(true,'another-account'),svc,null),{status:409});
});

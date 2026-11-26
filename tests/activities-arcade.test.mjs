import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {RoomService,validateSettings,validateQuiz} from '../server/rooms.mjs';
import {SqliteRoomRepository} from '../server/repository.mjs';
import {normalizeQuestion,submission,isCorrect,isGraded,publicQuestion} from '../server/question-types.mjs';

const advanced=[
 {type:'puzzle',text:'Sắp thứ tự',answers:['Một','Hai','Ba'],duration:5},
 {type:'slider',text:'Ước lượng',min:0,max:100,step:5,target:50,tolerance:5,duration:5},
 {type:'pin',text:'Chọn vùng',image:'https://example.com/image.png',target:{x:.5,y:.5,radius:.1},duration:5},
 {type:'poll',text:'Ý kiến?',answers:['Có','Không'],duration:5},
 {type:'word_cloud',text:'Một từ?',duration:5},
 {type:'slide',text:'Nội dung',body:'Dòng một\nDòng hai',duration:5}
];
function setup(){let now=Date.now();const db=new DatabaseSync(':memory:'),repo=new SqliteRoomRepository(db),service=new RoomService(repo,[],()=>now);return{db,repo,service,tick:ms=>now+=ms};}
const act=async(c,s,action,extra={})=>{const state=await c.service.get(s.pin,s.token);return c.service.act(s.pin,s.token,{action,expectedStatus:state.status,questionIndex:state.questionIndex,turnNonce:state.arcade?.turnNonce,...extra});};
test('advanced activities validate, accept their own submissions and never expose scoring keys before reveal',()=>{
 const qs=advanced.map(q=>normalizeQuestion(q));assert.deepEqual(qs.map(isGraded),[true,true,true,false,false,false]);
 const payloads=[{order:[0,1,2]},{value:55},{x:.55,y:.5},{choice:0},{textAnswer:'Tò mò'},{ack:true}];
 qs.forEach((q,i)=>{const answer=submission(q,payloads[i]);assert.equal(isCorrect(q,answer),i<3);const view=publicQuestion(q);for(const key of ['target','correctOrder','correct','tolerance'])assert.equal(view[key],undefined);});
 assert.equal(isCorrect(qs[0],{order:[1,0,2]}),false);assert.equal(isCorrect(qs[1],{value:60}),false);assert.equal(isCorrect(qs[2],{x:.8,y:.8}),false);
 for(const [i,p]of [[0,{order:[0,0,2]}],[1,{value:52}],[2,{x:2,y:.5}],[4,{textAnswer:'a'.repeat(41)}],[5,{ack:false}]])assert.throws(()=>submission(qs[i],p));
 assert.throws(()=>normalizeQuestion({...advanced[1],target:52}));assert.throws(()=>normalizeQuestion({...advanced[2],image:''}));assert.throws(()=>normalizeQuestion({...advanced[0],answers:['A','A']}));
});
test('classic mixed activity match excludes opinions/slides from scores and aggregates a hidden word cloud only at reveal',async()=>{
 const c=setup();try{
 const host=await c.service.create({quiz:{title:'Activities',questions:advanced},settings:{speedBonus:false,shuffleAnswers:true}}),pin=host.session.pin;
 const a=await c.service.join(pin,'A'),b=await c.service.join(pin,'B');await act(c,host.session,'start');
 for(let i=0;i<advanced.length;i++){
   c.tick(3000);const view=await c.service.get(pin,a.session.token),stored=(await c.repo.get(pin)).quiz.questions[i];assert.equal(view.scoredTotal,3);
   const payload=i===0?{order:stored.correctOrder}:i===1?{value:50}:i===2?{x:.5,y:.5}:i===3?{choice:0}:i===4?{textAnswer:'  Tò   Mò '}:{ack:true};
   const pending=await act(c,a.session,'answer',payload);assert.equal(pending.activityResults,undefined);assert.equal(pending.me.score,Math.min(i,3)*1000);
   const result=await act(c,b.session,'answer',i===4?{textAnswer:'tò mò'}:payload);
   assert.equal(result.me.score,Math.min(i+1,3)*1000);if(i===4)assert.equal(result.activityResults.words[0].count,2);
   if(i>=3)assert.equal(result.myAnswer.correct,null);
   await act(c,host.session,'next');await act(c,host.session,'next');
 }
 const final=await c.service.get(pin,a.session.token);assert.equal(final.me.correct,3);assert.equal(final.review.filter(q=>q.graded).length,3);
 }finally{c.db.close();}
});
for(const mode of ['treasure','fishing','race','cipher'])test(`${mode}: personal turns, authoritative rewards, nonce replay protection, persistence and host controls`,async()=>{
 const c=setup();try{
 const q={text:'A?',answers:['A','B'],correct:0,duration:5};
 const host=await c.service.create({quiz:{title:'Arcade',questions:[q,...advanced.slice(3)]},settings:{mode,gameDuration:30}}),pin=host.session.pin;
 const a=await c.service.join(pin,'A'),b=await c.service.join(pin,'B');
 await assert.rejects(act(c,a.session,'start'),{status:403});await act(c,host.session,'start');c.tick(3000);
 const first=await c.service.get(pin,a.session.token),nonce=first.arcade.turnNonce;
 assert.equal(first.status,'arcade');assert.equal(first.excludedActivities,3);assert.equal(first.question.correct,undefined);
 await assert.rejects(act(c,a.session,'arcade-answer',{choice:0,turnNonce:'forged'}),{status:409});
 const answered=await act(c,a.session,'arcade-answer',{choice:0});assert.equal(answered.me.correct,1);
 const peer=await c.service.get(pin,b.session.token);assert.equal(peer.arcade.phase,'question');assert.notEqual(peer.arcade.turnNonce,nonce);assert.equal(peer.question.correct,undefined);
 const duplicate=await act(c,a.session,'arcade-answer',{choice:1});assert.equal(duplicate.me.correct,1);
 if(mode!=='race'){
   const serialized=JSON.stringify(duplicate);assert.ok(!serialized.includes('winning'));assert.ok(!serialized.includes('seed'));
   if(mode==='cipher')await assert.rejects(act(c,a.session,'arcade-reward',{choice:0,targetId:'__proto__'}),{status:400});
   const reward=await act(c,a.session,'arcade-reward',{choice:0});const again=await act(c,a.session,'arcade-reward',{choice:2});assert.equal(again.me.score,reward.me.score);assert.equal(reward.arcade.phase,'feedback');
 }
 await act(c,a.session,'arcade-next');const next=await c.service.get(pin,a.session.token);assert.notEqual(next.arcade.turnNonce,nonce);
 await assert.rejects(act(c,a.session,'arcade-answer',{choice:0,turnNonce:nonce}),{status:409});
 const recreated=new RoomService(new SqliteRoomRepository(c.db),[],Date.now);assert.equal((await recreated.get(pin,a.session.token)).arcade.turnNonce,next.arcade.turnNonce);
 await assert.rejects(act(c,a.session,'end-game'),{status:403});await act(c,host.session,'end-game');assert.equal((await c.service.get(pin,a.session.token)).status,'finished');
 await act(c,host.session,'rematch');const rematch=await c.service.get(pin,a.session.token);assert.equal(rematch.me.score,0);assert.equal(rematch.arcade.phase,'idle');
 }finally{c.db.close();}
});
test('arcade enforces question deadlines and match timeouts; race ends on the first persisted winner',async()=>{
 const c=setup();try{
 await assert.rejects(c.service.create({quiz:{title:'No graded',questions:[advanced[3]]},settings:{mode:'treasure'}}),{status:400});
 for(const bad of [{mode:'unknown'},{mode:'race',gameDuration:0},{mode:'cipher',gameDuration:31.5}])assert.throws(()=>validateSettings(bad));
 const host=await c.service.create({quiz:{title:'Race',questions:[{text:'A',answers:['A','B'],correct:0,duration:5}]},settings:{mode:'race',gameDuration:30}});
 const a=await c.service.join(host.session.pin,'A');await act(c,host.session,'start');c.tick(3000);c.tick(5000);
 let state=await c.service.get(host.session.pin,a.session.token);assert.equal(state.arcade.phase,'feedback');assert.equal(state.me.attempts,1);assert.equal(state.me.score,0);await act(c,a.session,'arcade-next');
 for(let i=0;i<10;i++){state=await act(c,a.session,'arcade-answer',{choice:0});if(state.status==='finished')break;await act(c,a.session,'arcade-next');}
 assert.equal(state.status,'finished');assert.equal(state.winnerId,state.me.id);assert.equal(state.me.score,100);
 await act(c,host.session,'rematch');await act(c,host.session,'start');c.tick(33000);assert.equal((await c.service.get(host.session.pin,a.session.token)).status,'finished');
 }finally{c.db.close();}
});

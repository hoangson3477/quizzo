import assert from 'node:assert/strict';
const origin=new URL(process.argv[2]).origin;
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function call(path,body,token,status=200){
  const r=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(25000)});
  assert.equal(r.status,status,`${path}: ${r.status}`);return r.json();
}
const questions=[
 {type:'puzzle',text:'Order',answers:['One','Two','Three'],duration:60},
 {type:'slider',text:'Estimate',min:0,max:100,step:5,target:50,tolerance:5,duration:60},
 {type:'pin',text:'Locate',image:origin+'/assets/pin-demo.svg',target:{x:.5,y:.5,radius:.1},duration:60},
 {type:'poll',text:'Opinion',answers:['Yes','No'],duration:60},
 {type:'word_cloud',text:'One word',duration:60},
 {type:'slide',text:'Read this',body:'A learning activity',duration:60}
];
const create=async(mode,qs=questions)=>call('/api/rooms',{quiz:{title:'QA activities '+mode,questions:qs},settings:{mode,gameDuration:30,speedBonus:false}},null,201);
const action=async(s,action,extra={},status=200)=>{
 const v=await call(`/api/rooms/${s.pin}`,undefined,s.token);
 return call(`/api/rooms/${s.pin}/actions`,{action,expectedStatus:v.status,questionIndex:v.questionIndex,turnNonce:v.arcade?.turnNonce,...extra},s.token,status);
};
let host=await create('classic');
try{
 const a=await call(`/api/rooms/${host.session.pin}/join`,{name:'QA A'}),b=await call(`/api/rooms/${host.session.pin}/join`,{name:'QA B'});
 await action(host.session,'start');
 for(let i=0;i<questions.length;i++){
  await sleep(3100);const s=await call(`/api/rooms/${host.session.pin}`,undefined,a.session.token),q=s.question;
  assert.equal(s.status,'question');assert.equal(s.scoredTotal,3);
  for(const key of ['correctOrder','target','tolerance'])assert.equal(q[key],undefined);
  const input=i===0?{order:['One','Two','Three'].map(t=>q.answers.indexOf(t))}:i===1?{value:55}:i===2?{x:.5,y:.5}:i===3?{choice:0}:i===4?{textAnswer:'Curious'}:{ack:true};
  const pending=await action(a.session,'answer',input);assert.equal(pending.activityResults,undefined);
  const result=await action(b.session,'answer',input);assert.equal(result.status,'reveal');assert.equal(result.me.score,Math.min(i+1,3)*1000);
  if(i>=3)assert.equal(result.myAnswer.correct,null);
  if(i===4)assert.equal(result.activityResults.words[0].count,2);
  await action(host.session,'next');await action(host.session,'next');
 }
 const end=await call(`/api/rooms/${host.session.pin}`,undefined,a.session.token);assert.equal(end.status,'finished');assert.equal(end.me.correct,3);
 console.log('Live classic: all six advanced activities passed.');
}finally{await action(host.session,'leave');}
for(const mode of ['treasure','fishing','race','cipher']){
 host=await create(mode,[{text:'Select A',answers:['A','B'],correct:0,duration:30},...questions.slice(3)]);
 try{
  const a=await call(`/api/rooms/${host.session.pin}/join`,{name:'QA A'}),b=await call(`/api/rooms/${host.session.pin}/join`,{name:'QA B'});
  await action(host.session,'start');await sleep(3100);
  const first=await call(`/api/rooms/${host.session.pin}`,undefined,a.session.token);assert.equal(first.status,'arcade');assert.equal(first.excludedActivities,3);assert.equal(first.question.correct,undefined);
  await action(a.session,'arcade-answer',{turnNonce:'forged',choice:0},409);
  const answered=await action(a.session,'arcade-answer',{choice:0});assert.equal(answered.me.correct,1);
  const duplicate=await action(a.session,'arcade-answer',{choice:1});assert.equal(duplicate.me.correct,1);
  const peer=await call(`/api/rooms/${host.session.pin}`,undefined,b.session.token);assert.equal(peer.arcade.phase,'question');assert.notEqual(peer.arcade.turnNonce,first.arcade.turnNonce);
  if(mode!=='race'){
   assert.equal(answered.arcade.phase,'reward');assert.ok(!JSON.stringify(answered).includes('winning'));assert.ok(!JSON.stringify(answered).includes('seed'));
   const reward=await action(a.session,'arcade-reward',{choice:0,targetId:mode==='cipher'?peer.me.id:undefined});
   assert.equal(reward.arcade.phase,'feedback');const retry=await action(a.session,'arcade-reward',{choice:0});assert.equal(retry.me.score,reward.me.score);
  }else assert.equal(answered.me.score,10);
  const next=await action(a.session,'arcade-next');assert.equal(next.arcade.phase,'question');assert.notEqual(next.arcade.turnNonce,first.arcade.turnNonce);
  await action(a.session,'arcade-answer',{choice:0,turnNonce:first.arcade.turnNonce},409);
  assert.equal((await action(host.session,'end-game')).status,'finished');assert.equal((await action(host.session,'rematch')).status,'lobby');
  console.log(`Live ${mode}: independent turns, rewards, retries, privacy and host controls passed.`);
 }finally{await action(host.session,'leave');}
}
assert.equal((await fetch(origin+'/assets/pin-demo.svg')).status,200);

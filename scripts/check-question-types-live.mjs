import assert from 'node:assert/strict';
const origin=new URL(process.argv[2]).origin;
async function call(path,body,token,status=200){
  const r=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(25000)});
  assert.equal(r.status,status,`Unexpected response ${r.status} for ${path}`);return r.json();
}
const questions=[
  {text:'Chọn F',answers:['A','B','C','D','E','F'],correct:5,duration:30},
  {type:'true_false',text:'2+2=4?',correct:0,duration:30},
  {type:'multiple',text:'Chọn số chẵn',answers:['1','2','3','4'],correctAnswers:[1,3],duration:30},
  {type:'short_answer',text:'Thủ đô Việt Nam?',acceptedAnswers:['Hà Nội','Hanoi'],duration:30}
];
const host=await call('/api/rooms',{quiz:{title:'QA four question types',questions},settings:{shuffleAnswers:true,speedBonus:false}},null,201),pin=host.session.pin;
try{
  const a=await call(`/api/rooms/${pin}/join`,{name:'QA correct'}),b=await call(`/api/rooms/${pin}/join`,{name:'QA incorrect'});
  await call(`/api/rooms/${pin}/actions`,{action:'start',questionIndex:-1,expectedStatus:'lobby'},host.session.token);
  for(let i=0;i<4;i++){
    await new Promise(resolve=>setTimeout(resolve,3100));
    const state=await call(`/api/rooms/${pin}`,undefined,a.session.token),q=state.question;
    assert.equal(state.status,'question');assert.equal(q.correct,undefined);assert.equal(q.correctAnswers,undefined);assert.equal(q.acceptedAnswers,undefined);assert.equal(q.correctLabel,undefined);
    const good=i===3?{textAnswer:'  HÀ   NỘI '.normalize('NFD')}:i===2?{choices:q.answers.map((v,i)=>['2','4'].includes(v)?i:-1).filter(i=>i>=0)}:{choice:i===0?q.answers.indexOf('F'):0};
    const wrong=i===3?{textAnswer:'Ha Noi'}:i===2?{choices:q.answers.map((_,i)=>i)}:{choice:i===0?q.answers.indexOf('A'):1};
    if(i===2)await call(`/api/rooms/${pin}/actions`,{action:'answer',questionIndex:i,choices:[0,0]},a.session.token,400);
    let result=await call(`/api/rooms/${pin}/actions`,{action:'answer',questionIndex:i,...good},a.session.token);
    assert.equal(result.myAnswer.points,undefined);assert.equal(result.me.score,i*1000);
    await call(`/api/rooms/${pin}/actions`,{action:'answer',questionIndex:i,...good},a.session.token);
    const revealed=await call(`/api/rooms/${pin}/actions`,{action:'answer',questionIndex:i,...wrong},b.session.token);
    assert.equal(revealed.status,'reveal');assert.equal(revealed.myAnswer.correct,false);assert.equal(revealed.me.score,0);
    result=await call(`/api/rooms/${pin}`,undefined,a.session.token);assert.equal(result.myAnswer.correct,true);assert.equal(result.me.score,(i+1)*1000);
    await call(`/api/rooms/${pin}/actions`,{action:'next',questionIndex:i,expectedStatus:'reveal'},host.session.token);
    const next=await call(`/api/rooms/${pin}/actions`,{action:'next',questionIndex:i,expectedStatus:'leaderboard'},host.session.token);
    if(i===3){assert.equal(next.status,'finished');assert.equal(next.review.length,4);}
  }
  console.log('Live mixed quiz passed: 6 choices, true/false, exact multi-select, typed Unicode answers, hidden keys, retry safety, shuffle and scoring.');
}finally{await call(`/api/rooms/${pin}/actions`,{action:'leave'},host.session.token);}

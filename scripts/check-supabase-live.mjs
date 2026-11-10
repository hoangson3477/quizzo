import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { supabaseGateway } from '../server/supabase-gateway.mjs';
process.loadEnvFile(fileURLToPath(new URL('../.env.local',import.meta.url)));
async function call(path,body,token){
  const request=new Request('https://quizzo.test'+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});
  const response=await supabaseGateway(request,process.env);
  const result=await response.json();assert.ok(response.ok,JSON.stringify({status:response.status,...result}));return result;
}
const health=await call('/api/health');assert.equal(health.authProvider,'supabase');
const created=await call('/api/rooms',{quiz:{title:'Supabase smoke test',questions:[{text:'1+1?',answers:['1','2','3','4'],correct:1,duration:20}]}});
const pin=created.session.pin;
try{
  const player=await call(`/api/rooms/${pin}/join`,{name:'QA Supabase'});
  await call(`/api/rooms/${pin}/actions`,{action:'start',questionIndex:-1,expectedStatus:'lobby'},created.session.token);
  await new Promise(resolve=>setTimeout(resolve,3100));
  const question=await call(`/api/rooms/${pin}`,undefined,player.session.token);assert.equal(question.status,'question');assert.equal(question.question.correct,undefined);
  const result=await call(`/api/rooms/${pin}/actions`,{action:'answer',questionIndex:0,choice:1},player.session.token);
  assert.equal(result.status,'reveal');assert.equal(result.myAnswer.correct,true);assert.ok(result.myAnswer.points>0);
  await call(`/api/rooms/${pin}/actions`,{action:'next',questionIndex:0,expectedStatus:'reveal'},created.session.token);
  const final=await call(`/api/rooms/${pin}/actions`,{action:'next',questionIndex:0,expectedStatus:'leaderboard'},created.session.token);assert.equal(final.status,'finished');
  console.log('Supabase live smoke passed: verified Edge JWT, Postgres room persistence, join, synchronized question, server scoring and results.');
}finally{await call(`/api/rooms/${pin}/actions`,{action:'leave'},created.session.token);}

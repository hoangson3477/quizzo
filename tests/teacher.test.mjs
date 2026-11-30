import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {RoomService} from '../server/rooms.mjs';
import {SqliteRoomRepository} from '../server/repository.mjs';
import {scoreHomework,buildLearningReport,anonymizeReport,statisticalInsights,TeacherService} from '../server/teacher.mjs';
import {normalizeQuestion} from '../server/question-types.mjs';
import {handleTeacherAI,validateAIAnalysis,generateTeacherAI,teacherAIAvailability} from '../server/teacher-ai.mjs';
import {extractDocument} from '../server/document-import.mjs';
import {zipSync,strToU8} from 'fflate';
import {generateKeyPair,SignJWT} from 'jose';
import {requireVercelIdentity,vercelTrust} from '../server/vercel-identity.mjs';
const q=normalizeQuestion({text:'2+2?',answers:['4','5'],correct:0,duration:30});
test('reassign uses a private frozen quiz, selected order and the same class',async()=>{
 const teacher=new TeacherService(null,null,[]);
 const original=crypto.randomUUID(),classId=crypto.randomUUID(),user={id:crypto.randomUUID()};
 teacher.account=async()=>({pro_until:'2099-01-01'});
 teacher.assignment=async(actor,id)=>{assert.equal(actor,user);assert.equal(id,original);return {id,class_id:classId,quiz:{title:'Archived',studyTopic:'Vectors',questions:[q,{...q,text:'3+3?'}]}};};
 teacher.classFor=async()=>({id:classId,students:[{id:'s'}]});
 teacher.rpc=async(_,action,payload)=>payload;
 const input={id:crypto.randomUUID(),sourceAssignmentId:original,classId,questionIndices:[1],deadline:new Date(Date.now()+86400000).toISOString()};
 const result=await teacher.createAssignment(user,input);
 assert.deepEqual(result.quiz.reviewOf,{assignmentId:original,indices:[1]});
 assert.equal(result.quiz.questions[0].text,'3+3?');
 assert.equal(result.quiz.studyTopic,'Vectors');
 await assert.rejects(teacher.createAssignment(user,{...input,classId:crypto.randomUUID()}));
 await assert.rejects(teacher.createAssignment(user,{...input,questionIndices:[2]}));
 teacher.account=async()=>({});
 await assert.rejects(teacher.createAssignment(user,input));
});
test('homework grades canonical payloads, excludes activities and rejects missing/malformed answers',()=>{
 const quiz={questions:[q,normalizeQuestion({type:'poll',text:'Opinion',answers:['A','B']})]};
 const r=scoreHomework(quiz,[{choice:0,points:999999},{choice:1}]);assert.equal(r.correct,1);assert.equal(r.total,1);assert.equal(r.score,1000);assert.equal(r.review[1].correct,null);assert.equal(r.review[0].answer.points,undefined);
 assert.throws(()=>scoreHomework(quiz,[{choice:0}]));assert.throws(()=>scoreHomework(quiz,[{choice:7},{choice:0}]));
});
test('registered class rooms require private codes and refuse duplicate identity; reports never equate game currency with accuracy',async()=>{
 let now=Date.now();const db=new DatabaseSync(':memory:'),repo=new SqliteRoomRepository(db),svc=new RoomService(repo,[],()=>now);
 try{const host=await svc.create({quiz:{title:'Class',questions:[q]},settings:{mode:'cipher',gameDuration:30}},{owner:'teacher',classId:'c1',roster:[{id:'s1',name:'Actual pupil',code:'PRIVATE'}]});
  await assert.rejects(svc.join(host.session.pin,'Forged name','wrong'),{status:403});
  const p=await svc.join(host.session.pin,'Forged name','PRIVATE');assert.equal(p.room.me.name,'Actual pupil');assert.ok(!JSON.stringify(p.room).includes('PRIVATE'));
  await assert.rejects(svc.join(host.session.pin,'Duplicate','PRIVATE'),{status:409});
  await svc.act(host.session.pin,host.session.token,{action:'start'});now+=3000;const state=await svc.get(host.session.pin,p.session.token);
  await svc.act(host.session.pin,p.session.token,{action:'arcade-answer',choice:0,turnNonce:state.arcade.turnNonce});
  const room=await repo.get(host.session.pin);room.players[p.room.me.id].score=9999;
  const report=buildLearningReport(room);assert.equal(report.players[0].accuracy,100);assert.equal(report.players[0].correct,1);assert.equal(report.players[0].gameScore,9999);assert.equal(report.players[0].studentId,'s1');
  const anonymous=JSON.stringify(anonymizeReport(report));for(const secret of ['Actual pupil','PRIVATE','s1','teacher'])assert.ok(!anonymous.includes(secret));
 }finally{db.close();}
});
test('workspace uses owner and stored plan, ignores supplied Pro flag and protects expired extra classes',async()=>{
 const service=new TeacherService({},{});let account={version:3,workspace:{classes:[{id:'c1',name:'Class',students:[]},{id:'c2',name:'Old Pro class',students:[]}],folders:[]},pro_until:null};service.account=async()=>structuredClone(account);service.rpc=async(owner,action,body)=>({owner,action,body});
 await assert.rejects(service.saveWorkspace({id:'owner'},{version:3,operation:'create-class',name:'Extra',plan:'pro'}),{status:402});
 await assert.rejects(service.saveWorkspace({id:'owner'},{version:2,operation:'update-class',id:'c1',name:'New'}),{status:409});
 await assert.rejects(service.classFor({id:'owner'},'c2'),{status:402});
 await assert.rejects(service.saveWorkspace({id:'owner'},{version:3,operation:'folder',name:'Paid'}),{status:402});
 const r=await service.saveWorkspace({id:'owner'},{version:3,operation:'update-class',id:'c1',name:'Allowed',owner:'attacker'});assert.equal(r.owner,'owner');
});
test('document reader accepts bounded DOCX/XLSX/text and rejects unsupported files, oversized XML and missing text',async()=>{
 const wrap=(name,bytes)=>({name,base64:Buffer.from(bytes).toString('base64')});
 const doc=zipSync({'word/document.xml':strToU8('<w:document><w:body><w:p><w:r><w:t>A sufficiently long lesson about numbers and science.</w:t></w:r></w:p></w:body></w:document>')});
 assert.match(await extractDocument(wrap('lesson.docx',doc)),/science/);
 await assert.rejects(extractDocument(wrap('lesson.doc',strToU8('text'))));
 await assert.rejects(extractDocument(wrap('empty.txt',strToU8('tiny'))));
 const bomb=zipSync({'word/document.xml':strToU8('x'.repeat(2000001))});await assert.rejects(extractDocument(wrap('huge.docx',bomb)),/quá lớn/);
});
test('AI requires consent and authentication before model invocation; success commits once and provider failures refund',async()=>{
 let generated=0,claimed=false,finished=[];
 const gateway=async req=>{const path=new URL(req.url).pathname;if(path==='/api/auth/me')return Response.json({user:{id:'owner'}});
  const b=await req.json();if(path.endsWith('ai-context'))return Response.json({job:{id:b.requestId,lease:'lease',status:'reserved'},context:{questions:[{index:0,text:'2+2?',attempts:1,correct:0}]}});
  if(path.endsWith('ai-claim')){if(claimed)return Response.json({error:'already running'},{status:409});claimed=true;return Response.json({ok:true});}
  if(path.endsWith('ai-finish')){finished.push(b.status);return Response.json({ok:true});}throw new Error(path);
 };
 const request=body=>new Request('https://example.com/api/teacher/ai/analyze',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const body={consent:true,requestId:crypto.randomUUID(),id:'report',source:'room'};
 let r=await handleTeacherAI(request({...body,consent:false}),{VERCEL_OIDC_TOKEN:'test',QUIZZO_AI_PROVIDER:'gateway'},gateway);assert.equal(r.status,400);
 r=await handleTeacherAI(request(body),{VERCEL_OIDC_TOKEN:'test',QUIZZO_AI_PROVIDER:'gateway'},async()=>Response.json({user:null}));assert.equal(r.status,401);
 const generate=async()=>{generated++;return {summary:'Review',strengths:[],gaps:[],lessonPlan:[],caution:'Small sample'};};
 r=await handleTeacherAI(request(body),{VERCEL_OIDC_TOKEN:'test',QUIZZO_AI_PROVIDER:'gateway'},gateway,generate);assert.equal(r.status,200);assert.equal(generated,1);assert.deepEqual(finished,['completed']);
 r=await handleTeacherAI(request(body),{VERCEL_OIDC_TOKEN:'test',QUIZZO_AI_PROVIDER:'gateway'},gateway,generate);assert.equal(r.status,409);assert.equal(generated,1);
 claimed=false;r=await handleTeacherAI(request({...body,requestId:crypto.randomUUID()}),{VERCEL_OIDC_TOKEN:'test',QUIZZO_AI_PROVIDER:'gateway'},gateway,async()=>{throw Object.assign(new Error('Insufficient funds'),{statusCode:402});});assert.equal(r.status,503);assert.deepEqual(finished,['completed','failed']);
 claimed=false;r=await handleTeacherAI(request({...body,requestId:crypto.randomUUID()}),{VERCEL_OIDC_TOKEN:'test',OPENROUTER_API_KEY:'test-key'},gateway,async()=>{throw Object.assign(new Error('Rate limit'),{statusCode:429});});assert.equal(r.status,503);assert.equal((await r.json()).code,'AI_RATE_LIMITED');assert.deepEqual(finished,['completed','failed','failed']);
});
test('AI output must reference real report questions and have bounded readable fields',()=>{
 const context={questions:[{index:2}]},good={summary:'Review',caution:'Small sample',strengths:['A'],gaps:[{questionIndex:2,reason:'Low accuracy',suggestion:'Practice'}],lessonPlan:['Review']};
 assert.deepEqual(validateAIAnalysis(good,context),good);
 assert.throws(()=>validateAIAnalysis({...good,gaps:[{questionIndex:29,reason:'Invented',suggestion:'A'}]},context));
 assert.throws(()=>validateAIAnalysis({...good,strengths:'not an array'},context));assert.throws(()=>validateAIAnalysis({...good,summary:'a'.repeat(1201)},context));
});
test('internal AI accepts only signed, unexpired OIDC tokens from this team and project',async()=>{
 const {privateKey,publicKey}=await generateKeyPair('RS256');
 const claims={owner_id:vercelTrust.teamId,project_id:vercelTrust.projectId,environment:'production'};
 const sign=(extra={},expiry='1h')=>new SignJWT({...claims,...extra}).setProtectedHeader({alg:'RS256',kid:'qa'}).setIssuer('https://oidc.vercel.com/'+vercelTrust.team).setAudience('https://vercel.com/'+vercelTrust.team).setSubject(`owner:${vercelTrust.team}:project:${vercelTrust.project}:environment:production`).setIssuedAt().setNotBefore('0s').setExpirationTime(expiry).sign(privateKey);
 assert.equal((await requireVercelIdentity(await sign(),publicKey)).project_id,vercelTrust.projectId);
 await assert.rejects(requireVercelIdentity(await sign({project_id:'another-project'}),publicKey),{status:403});
 await assert.rejects(requireVercelIdentity(await sign({},'-1h'),publicKey),{status:403});
 await assert.rejects(requireVercelIdentity('forged',publicKey),{status:403});
 await assert.rejects(requireVercelIdentity(null,publicKey),{status:403});
});
test('free statistical insights use real counts, ignore unattempted questions and disclose small samples',()=>{
 const report={mode:'race',players:[{name:'Private pupil'}],questions:[{index:0,text:'Weak',graded:true,type:'single',correctLabel:'A',attempts:3,correct:1},{index:1,text:'Strong',graded:true,type:'multiple',correctLabel:'B',attempts:2,correct:2},{index:2,text:'Not shown',graded:true,attempts:0,correct:0},{index:3,text:'Opinion',graded:false,attempts:20,correct:0}]};
 const r=statisticalInsights(report);assert.equal(r.engine,'statistics');assert.match(r.summary,/3\/5/);assert.equal(r.gaps.length,1);assert.equal(r.gaps[0].questionIndex,0);assert.equal(r.strengths.length,1);assert.match(r.caution,/dưới 5/);assert.match(r.caution,/không dùng mô hình AI/);assert.ok(!JSON.stringify(r).includes('Private pupil'));
 const empty=statisticalInsights({mode:'classic',players:[],questions:[]});assert.equal(empty.gaps.length,0);assert.ok(!JSON.stringify(empty).includes('NaN'));assert.match(empty.summary,/Chưa có/);
});
test('cloud AI is disabled by default and cannot spend credits without explicitly configured provider',async()=>{
 const r=await handleTeacherAI(new Request('https://example.com/api/teacher/ai/analyze',{method:'POST'}),{},async()=>{throw new Error('Must not call gateway');});assert.equal(r.status,503);assert.equal((await r.json()).code,'AI_DISABLED');
});

test('OpenRouter uses only free models with a zero price cap, keeps keys server-side and validates generated quizzes',async()=>{
 const env={OPENROUTER_API_KEY:'test-server-secret'};
 assert.equal(teacherAIAvailability(env).enabled,true);assert.equal(teacherAIAvailability(env).freeOnly,true);
 const status=await handleTeacherAI(new Request('https://quizzo.test/api/teacher/ai/status'),env,()=>{throw new Error('No gateway needed for status');});
 const publicStatus=await status.text();assert.ok(!publicStatus.includes(env.OPENROUTER_API_KEY));assert.equal(JSON.parse(publicStatus).enabled,true);
 assert.equal(teacherAIAvailability({QUIZZO_AI_PROVIDER:'openrouter'}).enabled,false);
 assert.equal(teacherAIAvailability({...env,QUIZZO_OPENROUTER_MODEL:'openai/paid-model'}).enabled,false);
 let calls=0,body;
 const output={title:'Bài học khoa học',description:'Ôn nội dung tài liệu.',questions:[{text:'Cây cần gì để quang hợp?',answers:['Bóng tối hoàn toàn','Nhựa','Ánh sáng','Thủy tinh'],correctAnswerText:'Ánh sáng',sourceQuote:'Cây dùng ánh sáng để quang hợp',explanation:'Quang hợp cần ánh sáng.'}]};
 const fetcher=async(url,options)=>{calls++;assert.equal(url,'https://openrouter.ai/api/v1/chat/completions');assert.equal(options.headers.Authorization,'Bearer '+env.OPENROUTER_API_KEY);body=JSON.parse(options.body);return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(output)}}]});};
 const result=await generateTeacherAI('generate',{source:'Cây dùng ánh sáng để quang hợp tạo ra chất hữu cơ.',count:1},env,fetcher);
 assert.equal(body.model,'openrouter/free');assert.deepEqual(body.provider.max_price,{prompt:0,completion:0,request:0});assert.equal(body.response_format.type,'json_schema');assert.equal(body.provider.require_parameters,true);assert.equal(result.questions[0].type,'single');assert.equal(result.questions[0].correct,2);assert.ok(globalThis.QuizzoQuestions.isCorrect(result.questions[0],{choice:2}));assert.ok(!JSON.stringify(result).includes(env.OPENROUTER_API_KEY));
 await assert.rejects(generateTeacherAI('generate',{source:'test',count:1},{...env,QUIZZO_OPENROUTER_MODEL:'paid/model'},fetcher));assert.equal(calls,1);
 await assert.rejects(generateTeacherAI('generate',{source:'test',count:1},env,async()=>Response.json({choices:[{finish_reason:'length',message:{content:JSON.stringify(output)}}]})),/Incomplete/);
 await assert.rejects(generateTeacherAI('generate',{source:output.questions[0].sourceQuote,count:1},env,async()=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({...output,questions:[{...output.questions[0],correctAnswerText:null}]})}}]})));
});

test('DOCX upload reaches the AI as extracted text and a validated draft is returned without saving the file',async()=>{
 const source='Cây dùng ánh sáng mặt trời để quang hợp tạo chất hữu cơ.';
 const doc=zipSync({'word/document.xml':strToU8('<w:document><w:body><w:p><w:r><w:t>'+source+'</w:t></w:r></w:p></w:body></w:document>')});
 const env={OPENROUTER_API_KEY:'test-key',VERCEL_OIDC_TOKEN:'test'};let finished,forwarded;
 const gateway=async req=>{const path=new URL(req.url).pathname;if(path==='/api/auth/me')return Response.json({user:{id:'teacher'}});const b=await req.json();if(path.endsWith('ai-context'))return Response.json({job:{id:b.requestId,lease:'lease',status:'reserved'}});if(path.endsWith('ai-claim'))return Response.json({ok:true});if(path.endsWith('ai-finish')){finished=b;return Response.json({ok:true});}throw new Error(path);};
 const request=new Request('https://quizzo.test/api/teacher/ai/generate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({requestId:crypto.randomUUID(),consent:true,count:1,file:{name:'lesson.docx',base64:Buffer.from(doc).toString('base64')}})});
 const generate=(kind,context,config)=>generateTeacherAI(kind,context,config,async(url,options)=>{forwarded=JSON.parse(options.body);return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({title:'Quang hợp',description:'Bài nháp',questions:[{text:'Cây dùng nguồn sáng nào để quang hợp?',answers:['Mặt trời','Lòng đất','Âm thanh','Gió'],correctAnswerText:'Mặt trời',sourceQuote:source,explanation:'Theo tài liệu, cây dùng ánh sáng mặt trời.'}]})}}]});});
 const response=await handleTeacherAI(request,env,gateway,generate);assert.equal(response.status,200);const result=(await response.json()).result;assert.equal(result.questions.length,1);assert.ok(forwarded.messages[1].content.includes(source));assert.ok(!forwarded.messages[1].content.includes('base64'));assert.equal(finished.status,'completed');assert.equal(finished.payload.title,'Quang hợp');assert.equal(result.questions[0].sourceQuote,source);assert.ok(!JSON.stringify(finished).includes('word/document.xml'));
});

test('DOCX preserves numeric identifiers, literal booleans and ampersands',async()=>{
 const values=['000123','true','false','Giá trị A &amp; B trong tài liệu.'];
 const xml='<w:document>'+values.map(value=>'<w:p><w:r><w:t>'+value+'</w:t></w:r></w:p>').join('')+'</w:document>';
 const data=zipSync({'word/document.xml':strToU8(xml)});
 assert.equal(await extractDocument({name:'lesson.docx',base64:Buffer.from(data).toString('base64')}),'000123 true false Giá trị A & B trong tài liệu.');
});

test('group assignments require Pro and send one validated quiz snapshot to the atomic write',async()=>{
 const calls=[],user={id:'teacher'},classIds=[crypto.randomUUID(),crypto.randomUUID()];
 const service=new TeacherService({request:async(path,options)=>calls.push({path,body:options.body})},{},[{id:'sample',title:'Math',questions:[q]}]);
 const input={id:crypto.randomUUID(),quizId:'sample',classIds,deadline:new Date(Date.now()+60000).toISOString()};
 service.account=async()=>({});
 await assert.rejects(service.createAssignment(user,input),{status:402});
 service.account=async()=>({pro_until:new Date(Date.now()+60000).toISOString()});
 await assert.rejects(service.createAssignment(user,{...input,classIds:[classIds[0],classIds[0]]}));
 await service.createAssignment(user,input);
 assert.equal(calls.length,1);assert.deepEqual(calls[0].body.p_classes,classIds);
 assert.equal(calls[0].body.p_quiz.questions[0].correct,0);
});
test('imported PDF slide retains its page through normalization and player presentation',()=>{
 const pdfPage='https://example.supabase.co/storage/v1/object/public/quizzo-slides/'+crypto.randomUUID()+'.pdf#page=4';
 const slide=normalizeQuestion({type:'slide',text:'Lecture',pdfPage});
 assert.equal(globalThis.QuizzoQuestions.publicQuestion(slide).pdfPage,pdfPage);
 assert.throws(()=>normalizeQuestion({...slide,pdfPage:'https://example.org/foreign'}));
});

import { GameError } from './errors.mjs';
import { requestSession } from './accounts.mjs';
import { anonymizeReport, statisticalInsights, PRICES } from './teacher.mjs';
import { requireVercelIdentity } from './vercel-identity.mjs';
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});
const fail=(m,status=400,code)=>{throw new GameError(m,status,code);};
export async function handleTeacherApi(request,teacher,library){
 const url=new URL(request.url),path=url.pathname;
 if(!path.startsWith('/api/teacher')&&!path.startsWith('/api/homework/'))return null;
 if(path.startsWith('/api/teacher/internal/'))await requireVercelIdentity(request.headers.get('x-quizzo-ai-token'));
 if(request.method!=='GET'&&request.headers.get('origin')&&request.headers.get('origin')!==url.origin)fail('Yêu cầu phải từ cùng website.',403);
 let body={};if(request.method==='POST'){
  if(!request.headers.get('content-type')?.includes('application/json'))fail('Cần dữ liệu JSON.',415);
  const raw=await request.text();if(raw.length>100000)fail('Nội dung quá lớn.',413);
  try{body=JSON.parse(raw);}catch{fail('JSON không hợp lệ.');}if(!body||Array.isArray(body)||typeof body!=='object')fail('Dữ liệu không hợp lệ.');
 }
 const homework=path.match(/^\/api\/homework\/([a-f\d-]{36})(?:\/(open|submit))?$/);
 if(homework){
  // Shared server-side rate limiter protects the private pupil codes as well.
  if(request.method==='POST')await teacher.client.request('/rest/v1/rpc/quizzo_homework_rate',{method:'POST',admin:true,body:{p_key:(request.headers.get('cf-connecting-ip')||'edge')+':'+homework[1]}});
  if(request.method==='GET'&&!homework[2])return json(await teacher.homeworkInfo(homework[1]));
  if(request.method==='POST'&&homework[2]){
    let studyActor=null;
    if(homework[2]==='submit' && body.trackStudy===true){
      const user=await teacher.accounts.require(requestSession(request));
      if(request.headers.get('x-quizzo-user') && request.headers.get('x-quizzo-user')!==user.id)fail('Tài khoản đã thay đổi.',409);
      studyActor=user.id;
    }
    return json(await teacher.homework(body,homework[1],homework[2]==='submit',studyActor));
  }
  return json({error:'Không có đường dẫn.'},404);
 }
 const user=await teacher.accounts.require(requestSession(request));
 if(request.headers.get('x-quizzo-user')&&request.headers.get('x-quizzo-user')!==user.id)fail('Tài khoản đã thay đổi. Tải lại trang.',409,'ACCOUNT_CHANGED');
 if(path==='/api/teacher'&&request.method==='GET')return json(await teacher.state(user));
 if(path==='/api/teacher/pdf-upload'&&request.method==='POST'){
  teacher.requirePro(await teacher.account(user.id));
  const client=teacher.client,object='quizzo-slides/'+crypto.randomUUID()+'.pdf';
  const response=await client.fetcher(client.url+'/storage/v1/object/upload/sign/'+object,{method:'POST',headers:{apikey:client.secretKey,...(client.secretKey.startsWith('eyJ')?{Authorization:'Bearer '+client.secretKey}:{}),'Content-Type':'application/json'},body:'{}'});
  if(!response.ok)fail('Chưa tạo được nơi lưu PDF.',503);
  const {url}=await response.json();
  return json({upload:client.url+'/storage/v1'+url,document:client.url+'/storage/v1/object/public/'+object});
 }
 if(path==='/api/teacher/workspace'&&request.method==='POST')return json(await teacher.saveWorkspace(user,body));
 if(path==='/api/teacher/orders'&&request.method==='POST'){
   if(!Object.hasOwn(PRICES,body.period))fail('Chọn tháng hoặc năm.');return json(await teacher.rpc(user.id,'order',{id:crypto.randomUUID(),period:body.period}),201);
 }
 if(path==='/api/teacher/admin/orders'){
  if(!await teacher.isAdmin(user))fail('Chỉ quản trị viên được duyệt.',403);
  if(request.method==='GET')return json(await teacher.rows('quizzo_billing_orders',{order:'created_at.desc',limit:'100'}));
  if(request.method==='POST'){if(typeof body.transferReference!=='string'||body.transferReference.length>100)fail('Mã giao dịch chưa hợp lệ.');return json(await teacher.rpc(user.id,'review-order',{...body,transferReference:body.transferReference.normalize('NFKC').trim().toUpperCase()}));}
 }
 if(path==='/api/teacher/assignment-history'&&request.method==='POST')return json(await teacher.assignmentHistory(user,new URLSearchParams(body)));
 if(path==='/api/teacher/assignments'&&request.method==='POST')return json(await teacher.createAssignment(user,body,library),201);
 if(path==='/api/teacher/group-report'&&request.method==='POST'){
  teacher.requirePro(await teacher.account(user.id));
  if(!/^[a-f0-9-]{36}$/i.test(body.id))fail('Mã nhóm không hợp lệ.');
  const items=await teacher.rows('quizzo_assignments',{owner_id:'eq.'+user.id,group_id:'eq.'+body.id,select:'id,class_id',order:'class_id.asc'});
  if(!items.length)fail('Không tìm thấy bài tập.',404);
  return json(await Promise.all(items.map(async item=>{
   const r=await teacher.assignmentReport(user,item.id);
   return {assignmentId:item.id,classId:item.class_id,title:r.title,questions:r.questions.map(({text,graded,attempts,correct})=>({text,graded,attempts,correct}))};
  })));
 }
 const assignment=path.match(/^\/api\/teacher\/assignments\/([a-f\d-]{36})(?:\/(close))?$/);
 if(assignment){
  if(request.method==='GET'){const r=await teacher.assignmentReport(user,assignment[1]);const a=await teacher.account(user.id);if(!(Date.parse(a.pro_until)>Date.now()))r.players=r.players.map(({results,...p})=>p);return json(r);}
  if(request.method==='POST'&&assignment[2]==='close'){await teacher.assignment(user,assignment[1]);await teacher.rows('quizzo_assignments',{id:'eq.'+assignment[1],owner_id:'eq.'+user.id},{method:'PATCH',body:{closed:true}});return json({ok:true});}
 }
 if(path==='/api/teacher/reports'&&request.method==='GET')return json(await teacher.reports(user,Number(url.searchParams.get('offset')||0)));
 if(path==='/api/teacher/report'&&request.method==='POST'){
  const r=await teacher.reportAccess(user,body),a=await teacher.account(user.id),pro=Date.parse(a.pro_until)>Date.now();
  if(!pro){r.players=r.players.map(({id,name,gameScore,attempts,correct,accuracy,studentId})=>({id,name,gameScore,attempts,correct,accuracy,studentId}));}
  return json({...r,detailed:pro,insights:statisticalInsights(r)});
 }
 if(path==='/api/teacher/progress'&&request.method==='POST'){
  teacher.requirePro(await teacher.account(user.id));const c=await teacher.classFor(user,body.classId);
  const rows=await teacher.rows('quizzo_reports',{owner_id:'eq.'+user.id,class_id:'eq.'+c.id,select:'id,title,payload,created_at',order:'created_at.desc',limit:'200'});
  const assignments=await teacher.rows('quizzo_assignments',{owner_id:'eq.'+user.id,class_id:'eq.'+c.id,select:'id',limit:'100'});
  const reports=[...rows.map(r=>({...r.payload,id:r.id,created_at:r.created_at})),...await Promise.all(assignments.map(a=>teacher.assignmentReport(user,a.id)))].sort((a,b)=>Date.parse(a.created_at)-Date.parse(b.created_at));
  return json({className:c.name,students:c.students.map(s=>({id:s.id,name:s.name,sessions:reports.flatMap(r=>r.players.filter(p=>p.studentId===s.id).map(p=>({title:r.title,date:r.created_at,correct:p.correct,attempts:p.attempts,accuracy:p.accuracy})))}))});
 }
 if(path==='/api/teacher/remedial'&&request.method==='POST'){
  teacher.requirePro(await teacher.account(user.id));const r=await teacher.reportAccess(user,body);let weak;
  if(body.studentId){const p=r.players.find(p=>p.studentId===body.studentId);if(!p)fail('Không tìm thấy học sinh trong báo cáo.',404);weak=p.results.filter(q=>q.attempts&&q.correct/q.attempts<.6).map(q=>q.index);}
  else weak=r.questions.filter(q=>q.graded&&q.attempts&&q.correct/q.attempts<.6).map(q=>q.index);
  if(!weak.length)fail('Chưa có câu dưới 60% chính xác để tạo bài ôn.');
  return json({title:('Ôn tập · '+r.title).slice(0,80),questions:r.questions.filter(q=>weak.includes(q.index)).map(q=>q.source)});
 }
 if(path==='/api/teacher/collections'){
  if(request.method==='GET')return json(await teacher.collections(user));
  if(request.method==='POST')return json(await teacher.saveCollection(user,body,library));
 }
 const collection=path.match(/^\/api\/teacher\/collections\/([a-f\d-]{36})$/);if(collection&&request.method==='GET')return json(await teacher.collection(user,collection[1]));
 // Vercel handles provider calls. Public gateway entrypoints reject /internal/*.
 if(path==='/api/teacher/internal/ai-context'&&request.method==='POST'){
  let context=null;if(body.kind==='analyze')context=anonymizeReport(await teacher.reportAccess(user,body));
  const job=await teacher.reserveAI(user,body);return json({job,context});
 }
 if(path==='/api/teacher/internal/ai-finish'&&request.method==='POST')return json(await teacher.rpc(user.id,'finish-ai',body));
 if(path==='/api/teacher/internal/ai-claim'&&request.method==='POST')return json(await teacher.rpc(user.id,'claim-ai',body));
 if(path==='/api/teacher/ai-results'&&request.method==='GET')return json(await teacher.rows('quizzo_ai_jobs',{owner_id:'eq.'+user.id,status:'eq.completed',select:'id,kind,payload,created_at',order:'created_at.desc',limit:'30'}));
 return json({error:'Không tìm thấy đường dẫn.',code:'NOT_FOUND'},404);
}

import { GameError } from './errors.mjs';
import { validateQuiz } from './rooms.mjs';
import { isGraded, submission, isCorrect, answerLabel, publicQuestion } from './question-types.mjs';

export const BANK={bank:'Vietcombank',account:'1906690134',holder:'LE THAI HOANG SON'};
export const PRICES={month:75000,year:780000};
const fail=(message,status=400,code='TEACHER_ERROR')=>{throw new GameError(message,status,code);};
const id=()=>crypto.randomUUID();
const uuid=value=>typeof value==='string'&&/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);
const text=(v,max)=>typeof v==='string'?v.trim().slice(0,max):'';
const active=a=>Date.parse(a?.pro_until)>Date.now();
const pct=(right,total)=>total?Math.round(right/total*100):null;
export function scoreHomework(quiz,answers){
 if(!Array.isArray(answers)||answers.length!==quiz.questions.length)fail('Hãy trả lời đủ các câu trước khi nộp.');
 const review=quiz.questions.map((q,i)=>{let value;try{value=submission(q,answers[i]);}catch{fail('Kiểm tra câu '+(i+1)+'.');}const graded=isGraded(q);return {index:i,answer:value,graded,correct:graded?isCorrect(q,value):null};});
 const total=review.filter(r=>r.graded).length,correct=review.filter(r=>r.correct).length;
 return {review,total,correct,accuracy:pct(correct,total),score:correct*1000};
}
export function buildLearningReport(room){
 const qs=(room.settings?.mode&&room.settings.mode!=='classic'?room.quiz.questions.filter(isGraded):room.quiz.questions);
 const players=Object.values(room.players).map(p=>{
   const results=qs.map((q,i)=>{
     if(p.run){const r=p.run.learning?.[i]||{};return {index:i,attempts:r.attempts||0,correct:r.correct||0};}
     const a=room.answers[i]?.[p.id];const attempted=!!a||i<=room.questionIndex;
     return {index:i,attempts:isGraded(q)&&attempted?1:0,correct:isGraded(q)&&a&&isCorrect(q,a)?1:0};
   });
   const attempts=results.reduce((n,r)=>n+r.attempts,0),correct=results.reduce((n,r)=>n+r.correct,0);
   return {id:p.id,studentId:p.studentId||null,name:p.name,gameScore:p.score,attempts,correct,accuracy:pct(correct,attempts),results};
 });
 return {gameId:room.gameId,quizId:room.quiz.id,title:room.quiz.title,category:room.quiz.category||'Chưa phân loại',mode:room.settings?.mode||'classic',classId:room.teacherClassId||null,
   questions:qs.map((q,i)=>({index:i,text:q.text,type:q.type,graded:isGraded(q),correctLabel:answerLabel(q),source:q,attempts:players.reduce((n,p)=>n+p.results[i].attempts,0),correct:players.reduce((n,p)=>n+p.results[i].correct,0)})),players,finishedAt:Date.now()};
}
export function anonymizeReport(report){
 return {title:report.title,mode:report.mode,participantCount:report.players.length,
   questions:report.questions.filter(q=>q.graded).map(q=>({index:q.index,text:q.text,correctLabel:q.correctLabel,attempts:q.attempts,correct:q.correct})),
   learners:report.players.map((p,i)=>({label:'HS '+(i+1),attempts:p.attempts,correct:p.correct,weakQuestionIndices:p.results.filter(r=>r.attempts&&r.correct/r.attempts<.6).map(r=>r.index)}))};
}
export function statisticalInsights(report){
 const questions=report.questions.filter(q=>q.graded),answered=questions.filter(q=>q.attempts>0);
 const attempts=answered.reduce((n,q)=>n+q.attempts,0),correct=answered.reduce((n,q)=>n+q.correct,0),accuracy=pct(correct,attempts);
 const ranked=[...answered].sort((a,b)=>a.correct/a.attempts-b.correct/b.attempts||a.index-b.index);
 const gaps=ranked.filter(q=>q.correct/q.attempts<.6).slice(0,8).map(q=>({questionIndex:q.index,
  reason:`Đúng ${q.correct}/${q.attempts} lượt (${pct(q.correct,q.attempts)}%).`,
  suggestion:(`Ôn lại câu: ${q.text} Đáp án tham chiếu: ${q.correctLabel}. `+(q.type==='multiple'?'Nhắc học sinh chọn đủ các đáp án đúng và giải thích từng lựa chọn.':q.type==='short_answer'?'Cho học sinh tự diễn đạt câu trả lời trước khi xem đáp án.':'Yêu cầu học sinh giải thích cách chọn đáp án, sau đó làm lại câu tương tự.')).slice(0,1200)}));
 const strengths=[...answered].filter(q=>q.correct/q.attempts>=.8).sort((a,b)=>b.correct/b.attempts-a.correct/a.attempts).slice(0,5).map(q=>`Câu ${q.index+1}: đúng ${q.correct}/${q.attempts} lượt (${pct(q.correct,q.attempts)}%).`);
 return {engine:'statistics',summary:attempts?`${report.players.length} người tham gia, ${correct}/${attempts} lượt trả lời đúng (${accuracy}%). Có dữ liệu ở ${answered.length}/${questions.length} câu có điểm.`:'Chưa có lượt trả lời câu có điểm để phân tích.',strengths,gaps,
  lessonPlan:!attempts?['Tổ chức thêm lượt làm bài để thu thập dữ liệu trước khi nhận xét.']:gaps.length?[`Dành 5 phút xem lại ${gaps.map(g=>'câu '+(g.questionIndex+1)).join(', ')}.`, 'Cho học sinh giải thích lý do chọn đáp án theo cặp, rồi giáo viên đối chiếu lời giải.', 'Cho làm lại một bài ngắn và so sánh độ chính xác với lần này.']:['Cho học sinh giải thích lại một số câu làm đúng để kiểm tra mức độ hiểu.', 'Thử một bài tương tự ở buổi sau trước khi kết luận đã nắm chắc nội dung.'],
  caution:`Đây là phân tích theo quy tắc từ số liệu đã lưu, không dùng mô hình AI và không gửi dữ liệu ra ngoài. ${report.players.length<5?'Mẫu dưới 5 người; chưa đủ để suy rộng cho cả lớp. ':''}${!['classic','homework'].includes(report.mode)?'Lượt làm lặp trong game được tính là lượt trả lời, không phải những học sinh độc lập. ':''}Các gợi ý cần giáo viên kiểm tra.`};
}
export class TeacherService{
 constructor(client,accounts,catalog=[]){this.client=client;this.accounts=accounts;this.catalog=catalog;}
 async rows(table,query={},options={}){return this.client.table(table,{...query},{admin:true,...options});}
 async rpc(actor,action,data){return this.client.request('/rest/v1/rpc/quizzo_teacher_write',{method:'POST',admin:true,body:{p_actor:actor,p_action:action,p_data:data}});}
 async account(owner){const rows=await this.rows('quizzo_teacher_accounts',{owner_id:'eq.'+owner,limit:'1'});return rows[0]||{owner_id:owner,pro_until:null,version:0,workspace:{classes:[],folders:[]}};}
 requirePro(a){if(!active(a))fail('Tính năng này thuộc Teacher Pro.',402,'PRO_REQUIRED');}
 async isAdmin(user){const rows=await this.rows('quizzo_teacher_admins',{email:'eq.'+user.email.toLowerCase(),select:'email',limit:'1'});return rows.length>0;}
 async state(user){
   const a=await this.account(user.id),pro=active(a),month=new Date().toISOString().slice(0,7);
   const [orders,assignments,admin,jobs]=await Promise.all([this.rows('quizzo_billing_orders',{owner_id:'eq.'+user.id,order:'created_at.desc',limit:'20'}),this.rows('quizzo_assignments',{owner_id:'eq.'+user.id,select:'id,title,class_id,group_id,deadline,closed,created_at',order:'created_at.desc',limit:'100'}),this.isAdmin(user),this.rows('quizzo_ai_jobs',{owner_id:'eq.'+user.id,select:'kind,status,created_at',status:'neq.failed',...(pro?{created_at:'gte.'+month+'-01T00:00:00Z'}:{}),limit:'1000'})]);
   return {plan:pro?'pro':'free',proUntil:a.pro_until,version:a.version,workspace:a.workspace,orders,assignments,admin,bank:BANK,prices:PRICES,
    limits:{classes:pro?20:1,students:pro?1000:50,assignments:pro?20:1,participants:50},
    aiUsage:{generate:jobs.filter(j=>!pro||(j.kind==='generate'&&j.created_at.startsWith(month))).length,analyze:jobs.filter(j=>!pro||(j.kind==='analyze'&&j.created_at.startsWith(month))).length,limit:pro?30:3,period:pro?'month':'lifetime'}};
 }
 async saveWorkspace(user,input){
   const a=await this.account(user.id),w=structuredClone(a.workspace),operation=input.operation;
   if(input.version!==a.version)fail('Dữ liệu lớp vừa thay đổi. Hãy tải lại.',409,'VERSION_CONFLICT');
   let premium=false;
   if(operation==='create-class'){
    if(w.classes.length>=(active(a)?20:1))fail('Bạn đã đạt giới hạn lớp của gói.',402,'PLAN_LIMIT');
    if(!text(input.name,60))fail('Nhập tên lớp.');w.classes.push({id:id(),name:text(input.name,60),students:[]});
   }else if(operation==='update-class'){
    const index=w.classes.findIndex(c=>c.id===input.id);if(index<0)fail('Không tìm thấy lớp.',404);if(index>0){premium=true;this.requirePro(a);}
    const c=w.classes[index];if(input.name!==undefined){if(!text(input.name,60))fail('Nhập tên lớp.');c.name=text(input.name,60);}
    if(input.students!==undefined){
      if(!Array.isArray(input.students)||input.students.length>50)fail('Mỗi lớp tối đa 50 học sinh.');
      const names=new Set();c.students=input.students.map(s=>{const name=text(s.name,50);if(!name||names.has(name.toLocaleLowerCase('vi')))fail('Tên học sinh trống hoặc trùng. Thêm số để phân biệt tên trùng.');names.add(name.toLocaleLowerCase('vi'));const old=c.students.find(t=>t.id===s.id);return {id:old?.id||id(),name,code:old?.code||crypto.randomUUID().replaceAll('-','').slice(0,12).toUpperCase()};});
    }
   }else if(operation==='folder'){
    premium=true;this.requirePro(a);if(w.folders.length>=100)fail('Tối đa 100 thư mục.');if(!text(input.name,60))fail('Nhập tên thư mục.');
    const quizIds=Array.isArray(input.quizIds)?[...new Set(input.quizIds)].filter(v=>/^q_[a-f\d-]{36}$/.test(v)).slice(0,500):[];
    w.folders.push({id:id(),name:text(input.name,60),quizIds});
   }else if(operation==='folder-update'){
    premium=true;this.requirePro(a);const f=w.folders.find(f=>f.id===input.id);if(!f)fail('Không có thư mục.',404);f.quizIds=[...new Set(input.quizIds||[])].filter(v=>/^q_[a-f\d-]{36}$/.test(v)).slice(0,500);
   }else fail('Thao tác lớp chưa được hỗ trợ.');
   if(w.classes.reduce((n,c)=>n+c.students.length,0)>(active(a)?1000:50))fail('Vượt giới hạn học sinh.',402);
   return this.rpc(user.id,'workspace',{version:a.version,workspace:w,operation,premium});
 }
 async classFor(user,classId){const a=await this.account(user.id),index=a.workspace.classes.findIndex(c=>c.id===classId);if(index<0)fail('Không tìm thấy lớp.',404);if(index>0)this.requirePro(a);return a.workspace.classes[index];}
 async createAssignment(user,input,library){
   if(!uuid(input.id))fail('Mã bài tập không hợp lệ.');
   let prior, indices, quiz;
   if(input.sourceAssignmentId){
     this.requirePro(await this.account(user.id));
     prior=await this.assignment(user,input.sourceAssignmentId);
     if(input.classId!==prior.class_id || input.classIds)fail('Bài ôn phải giao cho lớp ban đầu.');
     indices=input.questionIndices;
     if(!Array.isArray(indices)||!indices.length||new Set(indices).size!==indices.length||
        !indices.every(i=>Number.isInteger(i)&&i>=0&&i<prior.quiz.questions.length))fail('Chọn các câu hỏi hợp lệ.');
     quiz={...prior.quiz,questions:indices.map(i=>prior.quiz.questions[i])};
   }else quiz=input.quizId?.startsWith('q_')?await library.playable(user.id,input.quizId):this.catalog.find(q=>q.id===input.quizId);
   if(!quiz)fail('Không tìm thấy quiz.',404);const q=validateQuiz(quiz),deadline=Date.parse(input.deadline);
   if(!Number.isFinite(deadline)||deadline<=Date.now()||deadline>Date.now()+365*86400000)fail('Hạn nộp cần từ hiện tại đến một năm.');
   if(prior){
     q.reviewOf={assignmentId:prior.id,indices};
     if(prior.quiz.studyTopic)q.studyTopic=prior.quiz.studyTopic;
   }
   if (input.studyTopic !== undefined) {
     if (typeof input.studyTopic !== 'string' || input.studyTopic.length>100) fail('Chủ đề tối đa 100 ký tự.');
     if (input.studyTopic.trim()) q.studyTopic=input.studyTopic.normalize('NFC').trim();
   }
   if(input.classIds){
    this.requirePro(await this.account(user.id));
    if(!Array.isArray(input.classIds)||input.classIds.length<2||input.classIds.length>20||new Set(input.classIds).size!==input.classIds.length||!input.classIds.every(uuid))fail('Chọn từ 2 đến 20 lớp khác nhau.');
    await this.client.request('/rest/v1/rpc/quizzo_assign_group',{method:'POST',admin:true,body:{p_actor:user.id,p_group:input.id,p_classes:input.classIds,p_quiz:q,p_title:text(input.title,80)||q.title,p_deadline:new Date(deadline).toISOString()}});
    return {groupId:input.id};
   }
   const c=await this.classFor(user,input.classId);if(!c.students.length)fail('Thêm học sinh trước khi giao bài.');
   return this.rpc(user.id,'assignment',{id:input.id,title:text(input.title,80)||q.title,classId:c.id,deadline:new Date(deadline).toISOString(),quiz:q,roster:c.students});
 }
 async assignmentHistory(user,params){
   const offset=Number(params.get('offset')||0);
   if(!Number.isSafeInteger(offset)||offset<0||offset>100000)fail('Trang không hợp lệ.');
   const query={owner_id:'eq.'+user.id,select:'id,title,class_id,group_id,deadline,closed,created_at',order:'created_at.desc,id.desc',limit:'21',offset:String(offset)};
   const classId=params.get('class');
   if(classId){if(!uuid(classId))fail('Lớp không hợp lệ.');query.class_id='eq.'+classId;}
   for(const [param,column] of [['name','title'],['topic','quiz->>studyTopic']]){
     const value=(params.get(param)||'').trim();
     if(value.length>100)fail('Từ khóa quá dài.');
     if(value)query[column]='ilike.%'+value.replace(/[\\%_*]/g,c=>'\\'+c)+'%';
   }
   const rows=await this.rows('quizzo_assignments',query);
   return {items:rows.slice(0,20),more:rows.length>20};
 }
 async assignment(user,assignmentId){if(!uuid(assignmentId))fail('Không tìm thấy bài.',404);const rows=await this.rows('quizzo_assignments',{id:'eq.'+assignmentId,owner_id:'eq.'+user.id,limit:'1'});if(!rows[0])fail('Không tìm thấy bài.',404);return rows[0];}
 async publicAssignment(assignmentId){if(!uuid(assignmentId))fail('Không tìm thấy bài.',404);const rows=await this.rows('quizzo_assignments',{id:'eq.'+assignmentId,limit:'1'});if(!rows[0])fail('Không tìm thấy bài.',404);const a=rows[0];if(!active(await this.account(a.owner_id))){const open=await this.rows('quizzo_assignments',{owner_id:'eq.'+a.owner_id,closed:'eq.false',deadline:'gt.'+new Date().toISOString(),select:'id',order:'created_at.asc,id.asc',limit:'1'});if(open[0]&&open[0].id!==a.id)a.closed=true;}return a;}
 async homeworkInfo(assignmentId){const a=await this.publicAssignment(assignmentId);return {id:a.id,title:a.title,deadline:a.deadline,closed:a.closed||Date.parse(a.deadline)<=Date.now(),total:a.quiz.questions.length};}
 async homework(input,assignmentId,submit=false,studyActor=null){
   const a=await this.publicAssignment(assignmentId);if(a.closed||Date.parse(a.deadline)<=Date.now())fail('Bài tập đã đóng hoặc quá hạn.',409);
   const code=text(input.code,20).toUpperCase(),student=a.roster.find(s=>s.code===code);if(!student)fail('Mã học sinh không đúng.',403);
   const previous=await this.rows('quizzo_submissions',{assignment_id:'eq.'+assignmentId,student_id:'eq.'+student.id,limit:'1'});
   if(previous[0])return {submitted:true,result:this.homeworkResult(a,previous[0].payload),student:student.name};
   if(!submit)return {submitted:false,title:a.title,student:student.name,questions:a.quiz.questions.map(q=>publicQuestion(q)),deadline:a.deadline};
   const result={...scoreHomework(a.quiz,input.answers),name:student.name,studentId:student.id,submittedAt:Date.now()};
   const stored=await this.client.request('/rest/v1/rpc/'+(studyActor?'quizzo_study_submit':'quizzo_homework_submit'),{method:'POST',admin:true,body:{...(studyActor?{p_actor:studyActor}:{}),p_assignment:assignmentId,p_student:student.id,p_payload:result}});
   return {submitted:true,result:this.homeworkResult(a,stored),student:student.name};
 }
 homeworkResult(a,r){return {...r,review:r.review.map((v,i)=>({...v,text:a.quiz.questions[i].text,correctLabel:answerLabel(a.quiz.questions[i])}))};}
 async assignmentReport(user,assignmentId){
   const a=await this.assignment(user,assignmentId),rows=await this.rows('quizzo_submissions',{assignment_id:'eq.'+assignmentId,limit:'50'});
   const players=rows.map(s=>({id:s.student_id,studentId:s.student_id,name:s.payload.name,attempts:s.payload.total,correct:s.payload.correct,accuracy:s.payload.accuracy,gameScore:s.payload.score,results:s.payload.review.map(r=>({index:r.index,attempts:r.graded?1:0,correct:r.correct?1:0}))}));
   let comparison=null;
   if(a.quiz.reviewOf){
     const {assignmentId:original,indices}=a.quiz.reviewOf;
     const prior=await this.assignment(user,original);
     const submissions=await this.rows('quizzo_submissions',{assignment_id:'eq.'+prior.id,limit:'50'});
     comparison={students:0,attempts:0,before:0,after:0};
     for(const player of players){
       const first=submissions.find(s=>s.student_id===player.studentId);
       if(!first)continue;
       let matched=false;
       indices.forEach((index,i)=>{
         const old=first.payload.review.find(r=>r.index===index),current=player.results[i];
         if(!old?.graded||!current?.attempts)return;
         matched=true;comparison.attempts++;comparison.before+=Number(old.correct);comparison.after+=current.correct;
       });
       if(matched)comparison.students++;
     }
   }
   return {comparison,id:a.id,title:a.title,classId:a.class_id,mode:'homework',created_at:a.created_at,questions:a.quiz.questions.map((q,i)=>({index:i,text:q.text,type:q.type,source:q,graded:isGraded(q),correctLabel:answerLabel(q),attempts:players.reduce((n,p)=>n+p.results[i].attempts,0),correct:players.reduce((n,p)=>n+p.results[i].correct,0)})),players,roster:a.roster.map(s=>({id:s.id,name:s.name,submitted:players.some(p=>p.studentId===s.id)}))};
 }
 async reports(user,offset=0){if(!Number.isInteger(offset)||offset<0||offset>100000)fail('Trang báo cáo không hợp lệ.');const a=await this.account(user.id);const query={owner_id:'eq.'+user.id,select:'id,title,mode,class_id,created_at',order:'created_at.desc,id.desc',limit:'200',offset:String(offset)};if(!active(a))query.created_at='gte.'+new Date(Date.now()-30*86400000).toISOString();return this.rows('quizzo_reports',query);}
 async report(user,reportId){const a=await this.account(user.id);const rows=await this.rows('quizzo_reports',{id:'eq.'+reportId,owner_id:'eq.'+user.id,limit:'1'});const row=rows[0];if(!row||(!active(a)&&Date.parse(row.created_at)<Date.now()-30*86400000))fail('Báo cáo ngoài thời gian truy cập hoặc không tồn tại.',404);return {...row.payload,id:row.id,created_at:row.created_at};}
 async persistReport(room){if(!room.teacherOwner||!['finished','closed'].includes(room.status)||room.questionIndex<0&&!room.gameDeadline)return;const payload=buildLearningReport(room);await this.client.request('/rest/v1/rpc/quizzo_record_report',{method:'POST',admin:true,body:{p_id:room.gameId,p_owner:room.teacherOwner,p_class:room.teacherClassId||null,p_title:room.quiz.title,p_mode:room.settings?.mode||'classic',p_version:room.version,p_payload:payload}});}
 async reportAccess(user,input){return input.source==='homework'?this.assignmentReport(user,input.id):this.report(user,input.id);}
 async reserveAI(user,input){if(!uuid(input.requestId)||!['generate','analyze'].includes(input.kind))fail('Yêu cầu AI không hợp lệ.');return this.rpc(user.id,'reserve-ai',{id:input.requestId,kind:input.kind});}
 async collections(user){const select='id,owner_id,title,members,version';const [own,shared]=await Promise.all([this.rows('quizzo_collections',{owner_id:'eq.'+user.id,select,limit:'20'}),this.rows('quizzo_collections',{members:'cs.'+JSON.stringify([{email:user.email.toLowerCase()}]),select,limit:'200'})]);return [...new Map([...own,...shared].map(c=>[c.id,c])).values()];}
 async collection(user,collectionId){if(!uuid(collectionId))fail('Thư viện không tồn tại.',404);const rows=await this.rows('quizzo_collections',{id:'eq.'+collectionId,limit:'1'});const c=rows[0];if(!c||(c.owner_id!==user.id&&!c.members.some(m=>m.email===user.email.toLowerCase())))fail('Không có quyền mở thư viện.',403);return c;}
 async saveCollection(user,input,library){
   this.requirePro(await this.account(user.id));
   if(input.operation==='create'){
     if(!text(input.title,80))fail('Nhập tên thư viện.');const own=await this.rows('quizzo_collections',{owner_id:'eq.'+user.id,select:'id',limit:'20'});if(own.length>=20)fail('Tối đa 20 thư viện chung.');
     const rows=await this.rows('quizzo_collections',{}, {method:'POST',headers:{Prefer:'return=representation'},body:{id:id(),owner_id:user.id,title:text(input.title,80)}});return rows[0];
   }
   const c=await this.collection(user,input.id),owner=c.owner_id===user.id,member=c.members.find(m=>m.email===user.email.toLowerCase());
   // An expired collection owner keeps read access but cannot run a paid workspace.
   this.requirePro(await this.account(c.owner_id));
   if(input.version!==c.version)fail('Thư viện vừa thay đổi. Tải lại trước khi lưu.',409,'VERSION_CONFLICT');
   const patch={version:c.version+1};
   if(input.operation==='members'){
     if(!owner)fail('Chỉ chủ thư viện quản lý thành viên.',403);if(!Array.isArray(input.members)||input.members.length>20)fail('Tối đa 20 đồng nghiệp.');
     patch.members=input.members.map(m=>{const email=text(m.email,254).toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!['view','edit'].includes(m.role))fail('Email hoặc quyền chưa đúng.');return {email,role:m.role};});
   }else if(input.operation==='publish'){
     if(!owner&&member?.role!=='edit')fail('Bạn chỉ có quyền xem.',403);
     const quiz=input.quiz?validateQuiz(input.quiz):await library.playable(user.id,input.quizId);
     const key=text(input.itemId,50)||id(),bankTags=text(input.bankTags??c.items.find(i=>i.id===key)?.bankTags,120),items=c.items.filter(i=>i.id!==key);if(items.length>=100)fail('Tối đa 100 bộ trong thư viện.');patch.items=[...items,{id:key,quiz,...(bankTags&&quiz.questions.length===1?{bankTags}:{}),updatedBy:user.displayName,updatedAt:Date.now()}];
   }else fail('Thao tác không hợp lệ.');
   const rows=await this.rows('quizzo_collections',{id:'eq.'+c.id,version:'eq.'+c.version},{method:'PATCH',headers:{Prefer:'return=representation'},body:patch});if(!rows.length)fail('Thư viện vừa thay đổi.',409,'VERSION_CONFLICT');return rows[0];
 }
}

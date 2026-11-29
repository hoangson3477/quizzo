let studyState=null;
const studyApi='/api/documents/study';
const studyLabels={limited:'Cần thêm lượt làm',review:'Ôn lại kiến thức nền',mixed:'Tiếp tục luyện tập',extend:'Thử câu vận dụng'};
const studyTrend={up:'Tăng',down:'Giảm',steady:'Ít thay đổi'};
function studyPage(){
  if(!currentUser)return '<button class="btn" data-action="login">Đăng nhập để xem tiến độ</button>';
  const s=studyState?.owner===currentUser.id?studyState:null;
  if(s?.error)return '<p role="alert">'+esc(s.error)+'</p><button class="btn" data-action="nav" data-id="study">Tải lại</button>';
  if(!s?.data)return '<p role="status">Đang tải tiến độ…</p>';
  const d=s.data;
  const topics=d.topics.map((t,i)=>`<article class="teacher-card"><h3>${esc(t.topic)}</h3>
    <p><strong>${esc(studyLabels[t.pattern])}</strong> · Đúng ${t.correct}/${t.total} câu qua ${t.exercises} bài.</p>
    <details><summary>Vì sao có gợi ý này?</summary><p>Gần nhất, từ mới đến cũ: ${t.recent.scores.map(v=>v.correct+'/'+v.total).join(' · ')}.
    Cần ít nhất 3 bài và 6 câu. Nếu cả 3 bài dưới 60% thì gợi ý ôn nền, nếu cả 3 đạt từ 80% thì gợi ý vận dụng.</p>
    <p>${t.trend?esc(studyTrend[t.trend.direction])+' · Hai bài trước đúng '+t.trend.before.correct+'/'+t.trend.before.total+', hai bài mới đúng '+t.trend.after.correct+'/'+t.trend.after.total+'.':'Chưa đủ hai cặp bài để so sánh xu hướng.'}</p></details>
    <button class="btn" data-action="study-generate" data-id="${i}">Tạo bài ôn từ tài liệu</button>
    ${t.resources.map((r,j)=>`<button class="btn secondary" data-action="study-resource" data-id="${i}" data-index="${j}">${esc(learningNames[r.kind])} · ${esc(r.title)}</button>`).join('')}</article>`).join('');
  return `<section><h2>Chủ đề ôn tập</h2>${topics?'<div class="teacher-grid">'+topics+'</div>':'<p>Chưa có kết quả gắn với chủ đề. Bạn có thể bắt đầu bằng một bản quiz trong sổ tài liệu.</p><button class="btn" data-action="nav" data-id="documents">Mở tài liệu</button>'}</section>
    <section class="teacher-card"><h2>Theo loại câu hỏi</h2>${d.types.length?d.types.map(t=>'<p>'+esc(QuizzoQuestions.labels[t.type]||t.type)+' · đúng '+t.correct+'/'+t.total+'</p>').join(''):'<p>Chưa có câu đã chấm.</p>'}</section>
    <section class="teacher-card"><h2>Lịch sử học tập</h2><p>Trong 90 ngày gần nhất${d.limited?', hiển thị 100 bài mới nhất':''}. Câu chưa có kết quả không được tính.</p>
    ${d.history.length?'<ol>'+d.history.map(h=>'<li><strong>'+esc(h.title)+'</strong> · '+esc(documentDate(h.at))+' · '+(h.total?'đúng '+h.correct+'/'+h.total:'không có câu chấm điểm')+
      (h.completedFocus?' · Đã hoàn thành gợi ý ôn '+esc(h.completedFocus):h.kind==='practice'?' · Tự ôn':' · Bài tập lớp')+'</li>').join('')+'</ol>':'<p>Chưa có bài đã ghi nhận.</p>'}</section>`;
}
async function loadStudy(){
  page='study';const state={owner:currentUser?.id};studyState=state;render();
  if(!state.owner)return;
  try{state.data=await accountApi(studyApi);}catch(e){state.error=e.message;}
  if(page==='study'&&studyState===state&&currentUser?.id===state.owner)render();
}
async function showStudyArtifact(book,id,owner){
  page='documents';await loadDocuments(book);
  if(currentUser?.id===owner&&page==='documents'&&documentState?.selected===book)await learningAction('open',id);
}
async function studySources(form){
  const book=form.elements.book.value, panel=form.querySelector('fieldset');
  panel.textContent='Đang tải nguồn…';
  try{
    const {sources}=await accountApi('/api/documents/sources?notebook='+encodeURIComponent(book));
    if(!form.isConnected||form.elements.book.value!==book)return;
    const ready=sources.filter(s=>s.status==='ready');
    panel.innerHTML='<legend>Nguồn sẵn sàng · chọn 1–4</legend>'+ (ready.map(s=>'<label><input type="checkbox" name="source" value="'+esc(s.id)+'" '+(ready.length===1?'checked':'')+'> '+esc(s.name)+'</label>').join(' ')||'Chưa có nguồn sẵn sàng.');
  }catch(e){if(form.isConnected&&form.elements.book.value===book)panel.textContent=e.message;}
}
async function studyAction(action,id,button){
  const owner=currentUser?.id, initialPage=page;
  if(!owner)return authDialog();
  const context=studyState, initialBook=documentState?.selected;
  const active=()=>currentUser?.id===owner&&page===initialPage&&button.isConnected;
  if(action==='study-class'){
    const {topics}=await accountApi(studyApi+'/classes/'+encodeURIComponent(id));
    if(active())modal(modalHead('Ôn tập theo lớp')+'<p>Bài tập đã nộp trong 90 ngày. Mỗi dòng cần ít nhất 5 mã học sinh khác nhau.</p>'+
      (topics.map(t=>'<p><strong>'+esc(t.topic||'Chưa gắn chủ đề')+'</strong> · đúng '+t.correct+'/'+t.total+' câu, '+t.exercises+' bài, '+t.participants+' học sinh.'+
      (t.topic&&t.exercises>=3&&t.correct/t.total<.6?' Có thể dành thêm thời gian ôn chủ đề này.':'')+'</p>').join('')||'<p>Chưa đủ dữ liệu nhóm để hiển thị.</p>'));
    return;
  }
  if(action==='study-practice'){
    const path=notebookPath(initialBook)+'/learning/'+encodeURIComponent(id)+'/practice';
    const set=await accountApi(path);
    if(!active()||documentState?.selected!==initialBook)return;
    modal(modalHead(esc(set.title))+`<form id="study-practice-form"><p>Kết quả đầu tiên của phiên bản này được lưu riêng trong tiến độ của bạn.</p>
      ${set.questions.map((q,i)=>`<fieldset><legend>${i+1}. ${esc(q.text)}</legend>${q.type==='short_answer'?
        '<input class="field" name="q'+i+'" required maxlength="120">':
        q.answers.map((a,j)=>'<label><input type="radio" name="q'+i+'" required value="'+j+'"> '+esc(a)+'</label>').join(' ')}</fieldset>`).join('')}
      <p role="alert"></p><button class="btn" type="submit">Chấm và lưu kết quả</button></form>`,true);
    const form=$('#study-practice-form');
    form.onsubmit=async event=>{
      event.preventDefault();const send=form.querySelector('button');if(send.disabled)return;send.disabled=true;
      try{
        const answers=set.questions.map((q,i)=>q.type==='short_answer'?{textAnswer:form.elements['q'+i].value}:{choice:Number(form.elements['q'+i].value)});
        const result=await accountApi(path,{revision:set.revision,answers});
        if(form.isConnected&&currentUser?.id===owner)modal(modalHead('Kết quả đã ghi nhận')+'<p>Đúng '+result.correct+'/'+result.total+' câu.</p><button class="btn" data-action="study-progress">Xem tiến độ</button>');
      }catch(e){form.querySelector('[role=alert]').textContent=e.message;}finally{send.disabled=false;}
    };
    return;
  }
  if(action==='study-progress'){closeModal();return loadStudy();}
  const topic=context?.owner===owner?context.data?.topics[Number(id)]:null;
  if(!topic || initialPage!=='study')return;
  if(action==='study-resource'){
    const r=topic.resources[Number(button.dataset.index)];
    if(r)await showStudyArtifact(r.notebookId,r.id,owner);
    return;
  }
  if(action!=='study-generate')return;
  const {notebooks}=await accountApi('/api/documents/notebooks');
  if(!active())return;
  if(!notebooks.length){toast('Tạo sổ và thêm tài liệu để ôn chủ đề này.');return;}
  modal(modalHead('Ôn '+esc(topic.topic))+`<form id="study-generate-form"><label>Sổ tài liệu<select class="field" name="book">${notebooks.map(b=>'<option value="'+esc(b.id)+'">'+esc(b.title)+'</option>').join('')}</select></label>
    <fieldset></fieldset><label>Độ khó<select class="field" name="level"><option value="auto">Theo kết quả · ${esc(learningLevels[topic.difficulty])}</option>${learningOptions(learningLevels,'')}</select></label>
    <label><input type="checkbox" required> Đồng ý gửi chủ đề ôn và các đoạn tài liệu tới AI.</label>
    <p role="alert"></p><button class="btn" type="submit">Tạo 3 câu trắc nghiệm</button></form>`);
  const form=$('#study-generate-form');
  form.elements.book.onchange=()=>studySources(form);
  form.onsubmit=async event=>{
    event.preventDefault();const send=form.querySelector('button');if(send.disabled)return;
    const notebookId=form.elements.book.value,sourceIds=new FormData(form).getAll('source'),notice=form.querySelector('[role=alert]');
    if(!sourceIds.length||sourceIds.length>4){notice.textContent='Chọn từ 1 đến 4 nguồn.';return;}
    send.disabled=true;notice.textContent='Đang tạo và kiểm tra từng câu…';
    try{
      const artifact=await accountApi(studyApi+'/generate',{topic:topic.topic,notebookId,sourceIds,preference:form.elements.level.value,consent:true});
      if(form.isConnected&&currentUser?.id===owner){closeModal();await showStudyArtifact(notebookId,artifact.id,owner);}
    }catch(e){notice.textContent=e.message;}finally{send.disabled=false;}
  };
  await studySources(form);
}

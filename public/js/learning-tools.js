const learningNames = { summary:'Tóm tắt', quiz:'Bản nháp quiz', flashcards:'Thẻ ôn tập', explanation:'Giải thích', comparison:'So sánh tài liệu' };
const learningModes = {
  summary:{short:'Ngắn gọn',detailed:'Chi tiết',chapter:'Theo chương hoặc mục',concepts:'Khái niệm chính',definitions:'Định nghĩa'},
  quiz:{single:'Trắc nghiệm một đáp án',true_false:'Đúng / Sai',short_answer:'Trả lời ngắn'},
  flashcards:{cards:'Bộ thẻ'}, explanation:{simple:'Đơn giản',detailed:'Chi tiết',example:'Qua ví dụ',steps:'Từng bước',contrast:'Đối chiếu khái niệm',passage:'Giải thích đoạn trích'},
  comparison:{compare:'Đối chiếu nhiều nguồn'}
};
const learningLevels = {easy:'Dễ',medium:'Trung bình',hard:'Khó'};
const learningAspects = {similarity:'Giống nhau',difference:'Khác nhau',contradiction:'Mâu thuẫn',definition:'Định nghĩa',approach:'Cách tiếp cận',finding:'Phát hiện'};
const learningOptions = (object,selected) => Object.entries(object).map(([key,value]) =>
  '<option value="'+esc(key)+'" '+(key===selected?'selected':'')+'>'+esc(value)+'</option>').join('');

function learningFields(kind,mode) {
  const counted = kind === 'quiz' || kind === 'flashcards';
  return `<label>Kiểu học liệu<select class="field" name="mode">${learningOptions(learningModes[kind],mode)}</select></label>
    ${counted ? `<label>Số mục<input class="field" name="count" type="number" min="1" max="8" value="4" required></label>
    <label>Độ khó<select class="field" name="difficulty">${learningOptions(learningLevels,'medium')}</select></label>` : ''}
    <label>Tên chương hoặc mục ${mode==='chapter' ? '(bắt buộc)' : '(nếu muốn giới hạn)'}
      <input class="field" name="section" maxlength="180" placeholder="Đúng tiêu đề trong tài liệu" ${mode==='chapter'?'required':''}></label>
    ${mode==='passage' ? '<label>Đoạn nguyên văn<textarea class="field" name="passage" minlength="5" maxlength="480" required></textarea></label>' : ''}`;
}

function learningPanel(state) {
  if (!state.selected) return '';
  const ready = state.sources.filter(s => s.status==='ready');
  const model = state.learning ?? {};
  return `<section id="learning-panel" class="teacher-card learning-tools"><h2>Công cụ học tập</h2>
    ${ready.length ? `<form id="learning-form"><fieldset><legend>Nguồn tham chiếu · chọn 1–4</legend>
      ${ready.map(s=>`<label><input type="checkbox" name="source" value="${esc(s.id)}" ${ready.length===1?'checked':''}> ${esc(s.name)}</label>`).join('')}
    </fieldset>
    <div class="learning-fields"><label>Công cụ<select class="field" name="kind">${learningOptions(learningNames,'summary')}</select></label>
    <label>Ngôn ngữ<select class="field" name="language"><option value="vi">Tiếng Việt</option><option value="en">English</option></select></label></div>
    <div class="learning-fields" id="learning-fields">${learningFields('summary','short')}</div>
    <label>Chủ đề hoặc khái niệm<input class="field" name="topic" maxlength="200"></label>
    <label><input name="consent" type="checkbox" required> Tôi đồng ý gửi yêu cầu và các đoạn tham chiếu đến dịch vụ AI.</label>
    <button class="btn" type="submit" ${model.busy?'disabled':''}>Tạo bản xem trước</button></form>` : '<p id="learning-source-wait">Cần ít nhất một nguồn xử lý xong để tạo học liệu.</p>'}
    ${documentButton('learning-list','','Học liệu đã lưu')}
    <div id="learning-result" aria-live="polite">${learningResult(model)}</div></section>`;
}

function learningMaterial(item) {
  const coverage = item.material.coverage;
  const entries = item.material.items.map((part,index) => {
    let body;
    const q = part.question;
    if (q) {
      body = `<h4>${index+1}. ${esc(q.text)}</h4>${q.answers.length ? '<ol>'+q.answers.map(a=>'<li>'+esc(a)+'</li>').join('')+'</ol>' : ''}
        <p><strong>Đáp án</strong> · ${esc(QuizzoQuestions.answerLabel(q))}</p><p>${esc(q.explanation)}</p>
        ${part.essentialPoints ? '<p>Ý cần có · '+part.essentialPoints.map(esc).join(' · ')+'</p>' : ''}`;
    } else if (part.front) {
      body = '<details><summary>'+esc(part.front)+'</summary><p>'+esc(part.back)+'</p></details>';
    } else {
      body = '<h4>'+esc(part.heading)+'</h4>'+(part.aspect?'<small>'+esc(learningAspects[part.aspect])+'</small>':'')+'<p>'+esc(part.text)+'</p>';
    }
    return '<article>'+body+(part.topic?'<small>'+esc(part.topic)+' · '+esc(learningLevels[part.difficulty])+'</small>':'')+
      '<details><summary>Nguồn tham chiếu</summary>'+formatDocumentAnswer({answer:'',citations:part.citations})+'</details></article>';
  }).join('');
  return '<h3>'+esc(item.title)+'</h3><small>'+esc(learningModes[item.kind][item.config.mode])+
    ' · Đã dùng '+esc(coverage.used)+' / '+esc(coverage.total)+' đoạn của các nguồn đã chọn</small>'+entries;
}

function learningResult(model) {
  const item = model.item;
  const shelf = model.list?.map(a=>`<li>${esc(a.title)} · ${esc(learningNames[a.kind])}
    ${a.available===false ? 'Nguồn đã thay đổi' : documentButton('learning-open',a.id,'Mở')}${documentButton('learning-delete',a.id,'Xóa')}</li>`).join('');
  return (model.notice ? '<p role="status">'+esc(model.notice)+'</p>' : '')+
    (model.list ? '<h3>Học liệu đã lưu</h3>'+(shelf?'<ul>'+shelf+'</ul>':'<p>Chưa có học liệu đã lưu.</p>') : '')+
    (item ? learningMaterial(item)+'<div class="modal-actions">'+
      (item.saved ? documentButton('learning-rename',item.id,'Đổi tên') : documentButton('learning-save',item.id,'Lưu học liệu'))+
      (item.kind==='quiz' ? '<button type="button" class="btn" data-action="study-practice" data-id="'+esc(item.id)+'">Làm bài ôn riêng</button>' : '')+
      (item.editable ? documentButton('learning-edit',item.id,'Chỉnh sửa câu hỏi') : '')+
      (item.canExport ? documentButton('learning-studio',item.id,'Mở trong Quizzo Studio') : '')+'</div>' : '');
}

function updateLearning(state) {
  if (page!=='documents' || state!==documentState || !state || currentUser?.id!==state.owner) return false;
  const result = $('#learning-result');
  if (result) result.innerHTML = learningResult(state.learning);
  const submit = $('#learning-form button[type="submit"]');
  if (submit) submit.disabled = !!state.learning.busy;
  return true;
}

document.addEventListener('change',event=>{
  const control = event.target, form=control.form;
  if (form?.id!=='learning-form' || !['kind','mode'].includes(control.name)) return;
  const kind=form.elements.kind.value;
  const mode=control.name==='kind'?Object.keys(learningModes[kind])[0]:control.value;
  const prior = Object.fromEntries(['count','difficulty','section'].map(k=>[k,form.elements[k]?.value]));
  $('#learning-fields').innerHTML=learningFields(kind,mode);
  for (const [key,value] of Object.entries(prior)) if (value && form.elements[key]) form.elements[key].value=value;
  form.elements.topic.required = kind==='explanation' && mode!=='passage';
});

async function learningAction(action,id,body) {
  if (action==='original') {
    const editing=draft, origin=editing?.learningOrigin, owner=currentUser?.id;
    if (!origin || !owner) return;
    const target = $('#learning-original');
    const item = await accountApi(notebookPath(origin.notebookId)+'/learning/'+origin.artifactId);
    if (editing===draft && currentUser?.id===owner && target?.isConnected) target.innerHTML=learningMaterial(item);
    return;
  }
  const state=documentState;
  if (!state?.selected || currentUser?.id!==state.owner || page!=='documents') return;
  const model=state.learning ||= {};
  if (model.busy) return;
  if (action==='edit' && model.item?.editable && model.item.id===id) {
    const item=model.item;
    openQuizEditor({title:item.title,status:'draft',learningReview:{id,book:state.selected,owner:state.owner,revision:item.revision},
      questions:item.material.items.map((part,sourceIndex)=>({...part.question,sourceIndex,citations:part.citations}))},null);
    return;
  }
  const base=notebookPath(state.selected)+'/learning';
  if (action==='delete' && !confirm('Xóa học liệu này khỏi danh sách của bạn?')) return;
  if (action==='rename') {
    const title=prompt('Tên học liệu',model.item?.title);
    if (!title?.trim()) return;
    body={title:title.trim()};
  }
  model.busy=true;
  model.notice=action==='generate'?'Đang chọn bằng chứng và kiểm tra học liệu…':'Đang tải…';
  if (action==='generate' || action==='open') model.item=null;
  updateLearning(state);
  try {
    if (action==='generate') model.item=await accountApi(documentApi+'learning/generate',body);
    else if (action==='list') model.list=await accountApi(base);
    else if (action==='open') model.item=await accountApi(base+'/'+id);
    else if (action==='studio') {
      const {quiz}=await accountApi(base+'/'+id+'/studio',{});
      if (updateLearning(state)) {
        openQuizEditor(quiz,read(draftKey(quiz.id),null));
        void refreshLibrary();
      }
    } else if (['save','rename','delete'].includes(action)) {
      const item=await accountApi(base+'/'+id+'/'+action,body ?? {});
      if (action!=='delete') model.item=item;
      else if (model.item?.id===id) model.item=null;
      model.list=await accountApi(base);
    }
    model.notice='';
  } catch (error) {
    model.notice=error.message;
    if ([401,403,404,409].includes(error.status)) { model.item=null; model.list=null; }
  } finally {
    model.busy=false;
    updateLearning(state);
  }
}

document.addEventListener('submit', event=>{
  const form=event.target;
  if (form.id!=='learning-form') return;
  event.preventDefault();
  const data=new FormData(form);
  const payload={notebookId:documentState.selected,sourceIds:data.getAll('source'),consent:data.has('consent')};
  for (const key of ['kind','mode','topic','language','difficulty','section','passage']) if (data.has(key)) payload[key]=data.get(key);
  if (data.has('count')) payload.count=Number(data.get('count'));
  const minimum=payload.kind==='comparison'?2:1;
  if (payload.sourceIds.length<minimum || payload.sourceIds.length>4) {
    $('#learning-result').textContent='Chọn từ '+minimum+' đến 4 nguồn tài liệu đã xử lý.';
    return;
  }
  void learningAction('generate','',payload);
});

// A private notebook review uses Studio's native question, answer and outline handlers.
// Only the notebook artifact is saved; the library's publish/assignment paths are separate actions.
function renderLearningReview(editing,q,index) {
  modal(`<form id="editor-form"><h2 id="modal-title">${esc(editing.title)}</h2>
    <p id="editor-note" role="status">Chỉnh sửa bản nháp riêng trong sổ.</p>
    <div class="editor-layout"><aside class="question-outline">${editing.questions.map((entry,i)=>
      `<button type="button" class="outline-item ${i===index?'active':''}" data-action="select-question" data-id="${i}">${i+1}. ${esc(entry.text)}</button>`).join('')}</aside>
    <section class="editor-content"><label for="question-text">Nội dung câu hỏi</label>
    <textarea class="field" id="question-text" data-q="${index}" data-field="text" maxlength="240" required>${esc(q.text)}</textarea>
    ${editorAnswerFields(q,index)}
    <label for="question-explanation">Giải thích</label><textarea class="field" id="question-explanation" data-q="${index}" data-field="explanation" maxlength="300" required>${esc(q.explanation)}</textarea>
    <details><summary>Nguồn tham chiếu</summary>${formatDocumentAnswer({answer:'',citations:q.citations})}</details>
    ${editing.questions.length>1?`<button type="button" class="btn secondary" data-action="remove-question" data-id="${index}">Xóa câu</button>`:''}
    </section></div>
    <label><input type="checkbox" id="learning-edit-consent" required> Tôi đồng ý gửi bản sửa và trích dẫn đến AI để đối chiếu.</label>
    <div class="modal-actions"><button class="btn" type="submit">Kiểm tra và lưu vào sổ</button>
    <button type="button" class="btn secondary" data-action="close">Đóng</button></div></form>`,true);
}

async function saveLearningReview() {
  const review=draft.learningReview,state=documentState,form=$('#editor-form');
  if (draftSaving || currentUser?.id!==review.owner || state?.selected!==review.book || !form) return;
  if (!$('#learning-edit-consent')?.checked) return toast('Xác nhận để kiểm tra bản sửa.');
  collectDraft();
  const questions=draft.questions.map(({sourceIndex,type,text,explanation,answers,correct,acceptedAnswers})=>({
    sourceIndex,question:{type,text,explanation,answers,correct,acceptedAnswers}
  }));
  draftSaving=true; form.inert=true;
  $('#editor-note').textContent='Đang đối chiếu đáp án và nguồn…';
  try {
    const item=await accountApi(notebookPath(review.book)+'/learning/'+review.id+'/edit',{revision:review.revision,questions,consent:true});
    if (currentUser?.id!==review.owner || documentState!==state || draft?.learningReview!==review) return;
    state.learning.item=item;
    closeModal(); draft=null;
    updateLearning(state);
  } catch (error) {
    if (form.isConnected) $('#editor-note').textContent=error.message;
  } finally { form.inert=false; draftSaving=false; }
}

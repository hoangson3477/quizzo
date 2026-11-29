let draftIndex = 0, draftSaving = false;
function emptyQuestion(type='single') { return { type, text:'', answers:type==='true_false'?['Đúng','Sai']:['short_answer','slider','pin','word_cloud','slide'].includes(type)?[]:type==='puzzle'?['','','']:['','','',''], correct:0, correctAnswers:[], acceptedAnswers:[''], explanation:'', duration:30, image:'',min:0,max:100,step:1,target:type==='pin'?{x:0.5,y:0.5,radius:0.1}:50,tolerance:0,unit:'',body:'' }; }
function draftKey(id) { return 'quizzo-draft:' + currentUser.id + ':' + id; }

function editorAnswerFields(q,index){
  const type=QuizzoQuestions.typeOf(q);
  if(['puzzle','slider','pin','word_cloud','slide'].includes(type))return advancedEditorFields(q,index);
  if(type==='short_answer')return `<div class="accepted-editor"><p>Nhập 1–8 đáp án được chấp nhận. Không phân biệt chữ hoa/thường và khoảng trắng thừa; giữ đúng dấu tiếng Việt.</p>${(q.acceptedAnswers||['']).map((a,i)=>`<div class="accepted-row"><label for="accepted-${i}">Đáp án ${i+1}</label><input class="field" id="accepted-${i}" data-q="${index}" data-accepted="${i}" maxlength="120" value="${esc(a)}">${q.acceptedAnswers.length>1?`<button type="button" data-action="remove-accepted" data-id="${i}">Bỏ</button>`:''}</div>`).join('')}<button type="button" class="btn secondary" data-action="add-accepted" ${q.acceptedAnswers.length>=8?'disabled':''}>Thêm cách trả lời được chấp nhận</button></div>`;
  const review=type==='single'&&Boolean(q.sourceQuote);
  return `<p class="sample-note">${type==='multiple'?'Tích ít nhất hai đáp án đúng. Người chơi phải chọn đúng đủ bộ để nhận điểm.':type==='true_false'?'Nhãn Đúng / Sai được giữ cố định.':type==='poll'?'Bình chọn không có đúng/sai và không tính điểm.':'Từ 2 đến 6 lựa chọn, một đáp án đúng.'}</p><div class="answer-edit">${q.answers.map((a,j)=>`<div class="answer-field answer-field-${j}"><label for="answer-${j}">Đáp án ${j+1}</label><input class="field" id="answer-${j}" data-q="${index}" data-answer="${j}" maxlength="120" value="${esc(a)}" ${type==='true_false'?'readonly':''} placeholder="Nhập đáp án">${review?`<label class="correct-toggle"><input type="radio" name="review-answer" value="${j}" ${q.correct===j?'checked':''}> Đáp án đúng</label>`:''}${type==='multiple'?`<label class="correct-toggle"><input type="checkbox" data-q="${index}" data-correct-index="${j}" ${(q.correctAnswers||[]).includes(j)?'checked':''}> Đáp án đúng</label>`:''}${!['true_false'].includes(type)&&q.answers.length>2?`<button type="button" class="text-link" data-action="remove-answer" data-id="${j}">Bỏ lựa chọn</button>`:''}</div>`).join('')}</div>${type!=='true_false'?`<button type="button" class="btn secondary" data-action="add-answer" ${q.answers.length>=6?'disabled':''}>Thêm lựa chọn (${q.answers.length}/6)</button>`:''}${!review&&!['multiple','poll'].includes(type)?`<label for="correct-answer">Đáp án đúng</label><select class="field" id="correct-answer" data-q="${index}" data-field="correct">${q.answers.map((a,j)=>`<option value="${j}" ${q.correct===j?'selected':''}>${j+1}. ${esc(a||'Chưa nhập')}</option>`).join('')}</select>`:''}`;
}
function switchQuestionType(type){
  collectDraft();const q=draft.questions[draftIndex],old=QuizzoQuestions.typeOf(q);
  if(!Object.hasOwn(QuizzoQuestions.labels,type)||old===type)return;
  q.typeDrafts||={};q.typeDrafts[old]={answers:q.answers,correct:q.correct,correctAnswers:q.correctAnswers,acceptedAnswers:q.acceptedAnswers,...Object.fromEntries(['min','max','step','target','tolerance','unit','body','correctOrder'].filter(k=>q[k]!==undefined).map(k=>[k,structuredClone(q[k])]))};
  const next=q.typeDrafts[type]||emptyQuestion(type);
  if(!q.typeDrafts[type]&&['single','multiple'].includes(type)&&['single','multiple'].includes(old))next.answers=[...q.answers];
  for(const key of ['min','max','step','target','tolerance','unit','body','correctOrder']){if(next[key]!==undefined)q[key]=structuredClone(next[key]);}
  Object.assign(q,{type,answers:next.answers,correct:next.correct??0,correctAnswers:next.correctAnswers??[],acceptedAnswers:next.acceptedAnswers??['']});
  backupDraft();renderEditor();
}
function editAnswerList(action,index){
  collectDraft();const q=draft.questions[draftIndex];
  if(action==='add-answer'&&q.answers.length<(q.type==='puzzle'?8:6))q.answers.push('');
  if(action==='remove-answer'&&q.answers.length>2){q.answers.splice(index,1);q.correct=q.correct===index?0:q.correct>index?q.correct-1:q.correct;q.correctAnswers=(q.correctAnswers||[]).filter(i=>i!==index).map(i=>i>index?i-1:i);}
  if(action==='add-accepted'&&q.acceptedAnswers.length<8)q.acceptedAnswers.push('');
  if(action==='remove-accepted'&&q.acceptedAnswers.length>1)q.acceptedAnswers.splice(index,1);
  if(q.type==='puzzle')q.correctOrder=q.answers.map((_,i)=>i);
  backupDraft();renderEditor();
}
function showQuestionTypePicker(){
  collectDraft();if(draft.questions.length>=30)return toast('Tối đa 30 câu hỏi.');
  const existing=$('#question-type-picker');if(existing){existing.remove();return;}
  const hints={single:'Một đáp án đúng',true_false:'Hai lựa chọn cố định',multiple:'Đúng đủ các lựa chọn',short_answer:'Tự nhập câu trả lời',puzzle:'Xếp các bước đúng thứ tự',slider:'Số và khoảng sai số',pin:'Chạm đúng vùng trên ảnh',poll:'Thu thập bình chọn',word_cloud:'Gom từ khóa của cả phòng',slide:'Nội dung xen giữa câu hỏi'};
  modalRoot.querySelector('.question-outline').insertAdjacentHTML('beforeend',`<div id="question-type-picker" class="question-type-picker">${Object.entries(QuizzoQuestions.labels).map(([type,label])=>`<button type="button" data-action="add-question-type" data-id="${type}"><strong>${label}</strong><small>${hints[type]}</small></button>`).join('')}</div>`);
}
function previewQuestion(){
  collectDraft();try{const q=QuizzoQuestions.normalizeQuestion(draft.questions[draftIndex]);$('#question-preview').innerHTML=`<section class="question-preview"><small>MÀN HÌNH NGƯỜI CHƠI · ${QuizzoQuestions.labels[q.type]}</small><h3>${esc(q.text)}</h3>${questionControls(q,{disabled:true,revealed:true,preview:true})}<p>Đáp án đúng: ${esc(QuizzoQuestions.answerLabel(q))}</p></section>`;}catch(error){toast(error.message);}
}

async function createQuiz(id) {
  if (draftSaving) return;
  if (!currentUser) return authDialog();
  const existing = id ? await fullQuiz(id) : null;
  const pending = id ? read(draftKey(id), null) : null;
  openQuizEditor(existing, pending, id);
}

function openQuizEditor(existing, pending, pendingId = existing?.id) {
  draft = existing ? structuredClone(existing) : { id:newQuizId(), title:'', desc:'', category:'Của bạn', status:'draft', questions:[emptyQuestion()] };
  draftIndex = 0; renderEditor();
  if (pending) $('#editor-note').innerHTML = `Có bản soạn chưa lưu trên thiết bị này. <button type="button" class="text-link" data-action="recover-draft" data-id="${esc(pendingId)}">Khôi phục bản soạn</button>`;
}

function renderEditor() {
  draft.questions ||= [emptyQuestion()];
  if (!draft.questions.length) draft.questions.push(emptyQuestion());
  draftIndex = Math.max(0, Math.min(draftIndex, draft.questions.length - 1));
  const question = draft.questions[draftIndex], index = draftIndex;
  if (draft.learningReview) return renderLearningReview(draft,question,index);
  const type=QuizzoQuestions.typeOf(question);
  if(type==='puzzle'&&question.correctOrder){question.answers=question.correctOrder.map(i=>question.answers[i]);question.correctOrder=question.answers.map((_,i)=>i);}
  const image = typeof question.image === 'string' && /^https?:\/\//i.test(question.image) ? question.image : '';
  modal(`<form id="editor-form" novalidate><div class="editor-top"><div><span class="eyebrow">Xưởng soạn quiz</span><h2 id="modal-title">${draft.serverStored ? 'Chỉnh sửa bộ quiz' : 'Một ý tưởng mới'}</h2></div><div><button type="button" class="btn secondary" data-action="save-draft">Lưu bản nháp</button><button type="submit" class="btn">Lưu và sẵn sàng</button><button type="button" class="icon-btn" data-action="close" aria-label="Đóng trình soạn">${icon('close')}</button></div></div>
    <div id="editor-note" class="editor-note" role="status">Lưu để đồng bộ vào tài khoản @${esc(currentUser.username)}. Nội dung đang soạn có bản dự phòng trên thiết bị này.</div>
    <div class="editor-layout"><aside class="question-outline"><div><strong>Câu hỏi</strong><small>${draft.questions.length}/30</small></div>${draft.questions.map((q,i)=>`<button type="button" class="outline-item ${i===index?'active':''}" data-action="select-question" data-id="${i}"><span>${i+1}</span><div><span>${esc(q.text || 'Câu hỏi chưa có nội dung')}</span><small>${esc(QuizzoQuestions.labels[QuizzoQuestions.typeOf(q)])} · ${esc(q.duration || 20)} giây</small></div></button>`).join('')}<button type="button" class="btn secondary" data-action="add-question">${icon('plus')}Thêm câu hỏi</button></aside>
    <section class="editor-content"><div class="quiz-properties"><label for="quiz-title">Tên bộ quiz</label><input class="field" id="quiz-title" maxlength="80" value="${esc(draft.title)}" placeholder="Một cái tên khiến mọi người tò mò…"><div class="answer-edit"><div><label for="quiz-category">Chủ đề</label><input class="field" id="quiz-category" maxlength="40" value="${esc(draft.category || 'Của bạn')}"></div><div><label>Trạng thái đã lưu</label><div class="field">${draft.serverStored ? draft.status === 'ready' ? 'Sẵn sàng · v'+draft.version : 'Bản nháp · v'+draft.version : 'Chưa lưu lên máy chủ'}</div></div></div><label for="quiz-desc">Mô tả</label><textarea class="field" id="quiz-desc" maxlength="500" rows="2" placeholder="Người chơi sẽ khám phá điều gì?">${esc(draft.desc || '')}</textarea></div>
    <div class="question-editor"><div class="editor-heading"><strong>Câu ${index+1}</strong><div><button type="button" data-action="move-question" data-id="${index}" data-direction="-1" ${index===0?'disabled':''} aria-label="Đưa câu lên">↑</button><button type="button" data-action="move-question" data-id="${index}" data-direction="1" ${index===draft.questions.length-1?'disabled':''} aria-label="Đưa câu xuống">↓</button><button type="button" data-action="duplicate-question">Nhân bản</button>${draft.questions.length>1?`<button type="button" data-action="remove-question" data-id="${index}">Xóa câu</button>`:''}</div></div>
      <label for="question-text">Nội dung câu hỏi</label><textarea class="field question-input" id="question-text" data-q="${index}" data-field="text" maxlength="240" rows="2" placeholder="Nhập câu hỏi của bạn…">${esc(question.text)}</textarea>
      <label for="question-type">Loại câu hỏi</label><select class="field" id="question-type">${Object.entries(QuizzoQuestions.labels).map(([key,label])=>`<option value="${key}" ${type===key?'selected':''}>${label}</option>`).join('')}</select>
      ${draft.learningOrigin ? '<button type="button" class="btn secondary" data-action="document-learning-original">Xem học liệu và trích dẫn của bản gốc</button><div class="learning-tools" id="learning-original"></div>' : ''}
      ${question.sourceQuote?`<aside class="editor-source"><strong>Trích từ tài liệu</strong><blockquote>${esc(question.sourceQuote)}</blockquote></aside>`:''}
      ${editorAnswerFields(question,index)}
      <details><summary>Công cụ Teacher Pro</summary><button type="button" class="btn secondary" data-action="teacher-bank">Ngân hàng câu hỏi</button><button type="button" class="btn secondary" data-action="teacher-pdf">Nhập bài giảng PDF</button><div id="studio-tools"></div></details>
      <div><label for="question-duration">Thời gian (5–120 giây)</label><input class="field" id="question-duration" type="number" min="5" max="120" data-q="${index}" data-field="duration" value="${esc(question.duration ?? 20)}"></div>
      <label for="question-image">Địa chỉ ảnh (không bắt buộc)</label><input class="field" id="question-image" data-q="${index}" data-field="image" maxlength="1200" value="${esc(question.image || '')}" placeholder="https://…/hinh-anh.jpg">
      ${image ? `<img class="editor-image" src="${esc(image)}" alt="Xem trước hình minh họa" referrerpolicy="no-referrer">` : ''}
      <label for="question-explanation">Giải thích sau khi công bố đáp án</label><textarea class="field" id="question-explanation" data-q="${index}" data-field="explanation" maxlength="300" rows="2">${esc(question.explanation || '')}</textarea>
      <button type="button" class="btn secondary" data-action="preview-question">Xem trước câu này</button><div id="question-preview" aria-live="polite"></div>
    </div></section></div></form>`,true);
  $('.modal').classList.add('editor-dialog');
}

function collectDraft() {
  if (!draft || !$('#editor-form')) return;
  if (!draft.learningReview && $('#quiz-title')) {
    draft.title = $('#quiz-title').value; draft.desc = $('#quiz-desc').value; draft.category = $('#quiz-category').value;
  }
  document.querySelectorAll('[data-q]').forEach(element=>{
    const q = draft.questions[+element.dataset.q];
    if(element.dataset.pinField){q.target||={x:0.5,y:0.5,radius:0.1};q.target[element.dataset.pinField]=Number(element.value)/100;return;}
    if (element.dataset.accepted !== undefined) q.acceptedAnswers[+element.dataset.accepted]=element.value;
    else if (element.dataset.correctIndex !== undefined) return;
    else if (element.dataset.answer !== undefined) q.answers[+element.dataset.answer]=element.value;
    else q[element.dataset.field]=['correct','duration','min','max','step','target','tolerance'].includes(element.dataset.field)?Number(element.value):element.value;
  });
  const question=draft.questions[draftIndex];
  const selected=document.querySelector('input[name="review-answer"]:checked');
  if(selected)question.correct=Number(selected.value);
  if(QuizzoQuestions.typeOf(question)==='multiple')question.correctAnswers=[...document.querySelectorAll('[data-correct-index]:checked')].map(e=>Number(e.dataset.correctIndex));
}

function backupDraft() {
  if (!draft || !currentUser || draft.learningReview) return;
  write(draftKey(draft.id), draft); write('quizzo-last-draft:' + currentUser.id, draft.id);
}
function resumeDraft(id = read('quizzo-last-draft:' + currentUser.id, null)) {
  const pending = read(draftKey(id), null);
  if (!pending) return toast('Không tìm thấy bản soạn trên thiết bị này.');
  draft = pending; draftIndex = 0; renderEditor(); $('#editor-note').textContent='Đã khôi phục bản soạn trên thiết bị. Bấm lưu để đồng bộ vào tài khoản.';
}
function changeQuestion(index, direction) {
  collectDraft(); const next=index+direction;
  if (next<0 || next>=draft.questions.length) return;
  [draft.questions[index],draft.questions[next]]=[draft.questions[next],draft.questions[index]];
  draftIndex=next; backupDraft(); renderEditor();
}

async function saveQuiz(status = 'ready', asCopy = false) {
  if (draftSaving || !currentUser) return;
  if (draft.learningReview) return saveLearningReview();
  if (draft.learningOrigin && status === 'ready' && !confirm('Bạn đã kiểm tra câu hỏi, đáp án và nguồn của bản quiz này và muốn đánh dấu sẵn sàng?')) return;
  collectDraft(); backupDraft();
  const originalKey=draftKey(draft.id), originalId=draft.id, owner=currentUser.id;
  if (asCopy) draft = {...draft,id:newQuizId(),serverStored:false,version:undefined};
  const body={id:draft.id,version:draft.version,title:draft.title,desc:draft.desc,category:draft.category,status,questions:draft.questions};
  draftSaving=true; modalRoot.querySelectorAll('[data-action="save-draft"],button[type="submit"]').forEach(b=>b.disabled=true);
  if($('#editor-form')) { $('#editor-form').inert=true; $('#editor-form').setAttribute('aria-busy','true'); }
  $('#editor-note').textContent='Đang lưu vào cơ sở dữ liệu…';
  try {
    if(draft.sharedTarget&&!asCopy){const target=draft.sharedTarget;await accountApi('/api/teacher/collections',{operation:'publish',id:target.id,itemId:target.itemId,version:target.version,quiz:body});closeModal();page='teacher';teacherTab='shared';await loadTeacher();toast('Đã cập nhật quiz trong thư viện chung.');return;}
    const savedQuiz = await accountApi('/api/library'+(draft.serverStored?'/'+draft.id:''), body);
    if (currentUser?.id!==owner) throw new Error('Tài khoản vừa thay đổi. Bản soạn vẫn được giữ trên thiết bị.');
    try { localStorage.removeItem(originalKey); if(read('quizzo-last-draft:'+owner,null)===originalId)localStorage.removeItem('quizzo-last-draft:'+owner); } catch {}
    draft=savedQuiz; closeModal(); page='library'; libraryFilter=status==='ready'?'ready':'draft'; search=''; await refreshLibrary(true);
    toast(status==='ready'?'Đã lưu quiz và sẵn sàng chơi!':'Đã lưu bản nháp vào tài khoản.');
  } catch(error) {
    if ($('#editor-note')) $('#editor-note').innerHTML=`<span class="error">${esc(error.message)}</span>${error.code==='VERSION_CONFLICT'?'<button type="button" class="text-link" data-action="save-copy">Lưu nội dung này thành bản sao</button>':error.status===401?'<button type="button" class="text-link" data-action="login">Đăng nhập lại</button>':''}`;
  } finally {
    draftSaving=false;
    if($('#editor-form')) { $('#editor-form').inert=false; $('#editor-form').setAttribute('aria-busy','false'); }
    modalRoot.querySelectorAll('[data-action="save-draft"],button[type="submit"]').forEach(b=>b.disabled=false);
  }
}
function deleteQuiz(id) {
  const quiz=custom.find(q=>q.id===id); if(!quiz)return;
  modal(`${modalHead('Chuyển quiz vào thùng rác?')}<p>“${esc(quiz.title)}” sẽ ngừng xuất hiện trong thư viện đang dùng. Bạn có thể khôi phục trong thùng rác. Các phòng đã tạo vẫn giữ nguyên câu hỏi.</p><div class="modal-actions"><button class="btn secondary" data-action="close">Giữ lại</button><button class="btn danger" data-action="confirm-delete" data-id="${esc(id)}">Chuyển vào thùng rác</button></div>`);
}
async function confirmDeleteQuiz(id) { await libraryOperation('trash',id); }

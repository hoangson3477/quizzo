let draftIndex = 0, draftSaving = false;
function emptyQuestion() { return { text:'', answers:['','','',''], correct:0, explanation:'', duration:20, image:'' }; }
function draftKey(id) { return 'quizzo-draft:' + currentUser.id + ':' + id; }

async function createQuiz(id) {
  if (draftSaving) return;
  if (!currentUser) return authDialog();
  const existing = id ? await fullQuiz(id) : null;
  const pending = id ? read(draftKey(id), null) : null;
  draft = existing ? structuredClone(existing) : { id:newQuizId(), title:'', desc:'', category:'Của bạn', status:'draft', questions:[emptyQuestion()] };
  draftIndex = 0; renderEditor();
  if (pending) $('#editor-note').innerHTML = `Có bản soạn chưa lưu trên thiết bị này. <button type="button" class="text-link" data-action="recover-draft" data-id="${esc(id)}">Khôi phục bản soạn</button>`;
}

function renderEditor() {
  draft.questions ||= [emptyQuestion()];
  if (!draft.questions.length) draft.questions.push(emptyQuestion());
  draftIndex = Math.max(0, Math.min(draftIndex, draft.questions.length - 1));
  const question = draft.questions[draftIndex], index = draftIndex;
  const image = typeof question.image === 'string' && /^https?:\/\//i.test(question.image) ? question.image : '';
  modal(`<form id="editor-form" novalidate><div class="editor-top"><div><span class="eyebrow">QUIZZO STUDIO</span><h2 id="modal-title">${draft.serverStored ? 'Chỉnh sửa bộ quiz' : 'Một ý tưởng mới'}</h2></div><div><button type="button" class="btn secondary" data-action="save-draft">Lưu bản nháp</button><button type="submit" class="btn">Lưu và sẵn sàng</button><button type="button" class="icon-btn" data-action="close" aria-label="Đóng trình soạn">${icon('close')}</button></div></div>
    <div id="editor-note" class="editor-note" role="status">Lưu để đồng bộ vào tài khoản @${esc(currentUser.username)}. Nội dung đang soạn có bản dự phòng trên thiết bị này.</div>
    <div class="editor-layout"><aside class="question-outline"><div><strong>CÂU HỎI</strong><small>${draft.questions.length}/30</small></div>${draft.questions.map((q,i)=>`<button type="button" class="outline-item ${i===index?'active':''}" data-action="select-question" data-id="${i}"><span>${i+1}</span><div>${esc(q.text || 'Câu hỏi chưa có nội dung')}<small>${esc(q.duration || 20)} giây</small></div></button>`).join('')}<button type="button" class="btn secondary" data-action="add-question">${icon('plus')}Thêm câu hỏi</button></aside>
    <section class="editor-content"><div class="quiz-properties"><label for="quiz-title">Tên bộ quiz</label><input class="field" id="quiz-title" maxlength="80" value="${esc(draft.title)}" placeholder="Một cái tên khiến mọi người tò mò…"><div class="answer-edit"><div><label for="quiz-category">Chủ đề</label><input class="field" id="quiz-category" maxlength="40" value="${esc(draft.category || 'Của bạn')}"></div><div><label>Trạng thái đã lưu</label><div class="field">${draft.serverStored ? draft.status === 'ready' ? 'Sẵn sàng · v'+draft.version : 'Bản nháp · v'+draft.version : 'Chưa lưu lên máy chủ'}</div></div></div><label for="quiz-desc">Mô tả</label><textarea class="field" id="quiz-desc" maxlength="500" rows="2" placeholder="Người chơi sẽ khám phá điều gì?">${esc(draft.desc || '')}</textarea></div>
    <div class="question-editor"><div class="editor-heading"><strong>Câu ${index+1}</strong><div><button type="button" data-action="move-question" data-id="${index}" data-direction="-1" ${index===0?'disabled':''} aria-label="Đưa câu lên">↑</button><button type="button" data-action="move-question" data-id="${index}" data-direction="1" ${index===draft.questions.length-1?'disabled':''} aria-label="Đưa câu xuống">↓</button><button type="button" data-action="duplicate-question">Nhân bản</button>${draft.questions.length>1?`<button type="button" data-action="remove-question" data-id="${index}">Xóa câu</button>`:''}</div></div>
      <label for="question-text">Nội dung câu hỏi</label><textarea class="field question-input" id="question-text" data-q="${index}" data-field="text" maxlength="240" rows="2" placeholder="Nhập câu hỏi của bạn…">${esc(question.text)}</textarea>
      <div class="answer-edit">${question.answers.map((a,j)=>`<div class="answer-field answer-field-${j}"><label for="answer-${j}">${['▲','◆','●','■'][j]} Đáp án ${j+1}</label><input class="field" id="answer-${j}" data-q="${index}" data-answer="${j}" maxlength="120" value="${esc(a)}" placeholder="Nhập đáp án"></div>`).join('')}</div>
      <div class="answer-edit"><div><label for="correct-answer">Đáp án đúng</label><select class="field" id="correct-answer" data-q="${index}" data-field="correct">${question.answers.map((_,j)=>`<option value="${j}" ${question.correct===j?'selected':''}>${['▲','◆','●','■'][j]} Đáp án ${j+1}</option>`).join('')}</select></div><div><label for="question-duration">Thời gian (5–120 giây)</label><input class="field" id="question-duration" type="number" min="5" max="120" data-q="${index}" data-field="duration" value="${esc(question.duration ?? 20)}"></div></div>
      <label for="question-image">Địa chỉ ảnh (không bắt buộc)</label><input class="field" id="question-image" data-q="${index}" data-field="image" maxlength="1200" value="${esc(question.image || '')}" placeholder="https://…/hinh-anh.jpg">
      ${image ? `<img class="editor-image" src="${esc(image)}" alt="Xem trước hình minh họa" referrerpolicy="no-referrer">` : ''}
      <label for="question-explanation">Giải thích sau khi công bố đáp án</label><textarea class="field" id="question-explanation" data-q="${index}" data-field="explanation" maxlength="300" rows="2">${esc(question.explanation || '')}</textarea>
    </div></section></div></form>`,true);
  $('.modal').classList.add('editor-dialog');
}

function collectDraft() {
  if (!draft || !$('#quiz-title')) return;
  draft.title = $('#quiz-title').value; draft.desc = $('#quiz-desc').value; draft.category = $('#quiz-category').value;
  document.querySelectorAll('[data-q]').forEach(element=>{
    const q = draft.questions[+element.dataset.q];
    if (element.dataset.answer !== undefined) q.answers[+element.dataset.answer]=element.value;
    else q[element.dataset.field]=['correct','duration'].includes(element.dataset.field)?Number(element.value):element.value;
  });
}

function backupDraft() {
  if (!draft || !currentUser) return;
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
  collectDraft(); backupDraft();
  const originalKey=draftKey(draft.id), originalId=draft.id, owner=currentUser.id;
  if (asCopy) draft = {...draft,id:newQuizId(),serverStored:false,version:undefined};
  const body={id:draft.id,version:draft.version,title:draft.title,desc:draft.desc,category:draft.category,status,questions:draft.questions};
  draftSaving=true; modalRoot.querySelectorAll('[data-action="save-draft"],button[type="submit"]').forEach(b=>b.disabled=true);
  if($('#editor-form')) { $('#editor-form').inert=true; $('#editor-form').setAttribute('aria-busy','true'); }
  $('#editor-note').textContent='Đang lưu vào cơ sở dữ liệu…';
  try {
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

function emptyQuestion() {
  return { text: '', answers: ['', '', '', ''], correct: 0, explanation: '', duration: 20, image: '' };
}

function createQuiz(id) {
  const existing = custom.find(quiz => quiz.id === id);
  draft = existing ? JSON.parse(JSON.stringify(existing)) : { title: '', questions: [emptyQuestion()] };
  renderEditor();
}

function renderEditor() {
  modal(`${modalHead(draft.id ? 'Chỉnh sửa bộ quiz' : 'Một ý tưởng. Một cuộc vui.')}
    <p>Thêm câu hỏi, chọn đáp án đúng và đặt nhịp chơi theo ý bạn.</p>
    <form id="editor-form">
      <label for="quiz-title">Tên bộ quiz</label>
      <input class="field" id="quiz-title" maxlength="80" required placeholder="Ví dụ: Ai hiểu lớp mình nhất?" value="${esc(draft.title)}">
      ${draft.questions.map((question, index) => `
        <div class="question-editor">
          <div class="editor-heading"><strong>Câu hỏi ${index + 1}</strong><div>
            <button type="button" data-action="move-question" data-id="${index}" data-direction="-1" ${index === 0 ? 'disabled' : ''} aria-label="Đưa câu ${index + 1} lên">↑</button>
            <button type="button" data-action="move-question" data-id="${index}" data-direction="1" ${index === draft.questions.length - 1 ? 'disabled' : ''} aria-label="Đưa câu ${index + 1} xuống">↓</button>
            ${draft.questions.length > 1 ? `<button type="button" data-action="remove-question" data-id="${index}">Xóa câu</button>` : ''}
          </div></div>
          <label for="question-${index}">Nội dung câu hỏi</label>
          <input class="field" id="question-${index}" data-q="${index}" data-field="text" value="${esc(question.text)}" placeholder="Nhập câu hỏi của bạn…" maxlength="240" required>
          <div class="answer-edit">${question.answers.map((answer, option) => `
            <div><label for="answer-${index}-${option}">Đáp án ${option + 1}</label>
            <input class="field" id="answer-${index}-${option}" data-q="${index}" data-answer="${option}" value="${esc(answer)}" maxlength="120" required></div>
          `).join('')}</div>
          <div class="answer-edit">
            <div><label for="correct-${index}">Đáp án đúng</label><select id="correct-${index}" class="field" data-q="${index}" data-field="correct">
              ${question.answers.map((_, option) => `<option value="${option}" ${question.correct === option ? 'selected' : ''}>Đáp án ${option + 1}</option>`).join('')}
            </select></div>
            <div><label for="duration-${index}">Thời gian (5–120 giây)</label>
            <input type="number" class="field" id="duration-${index}" data-q="${index}" data-field="duration" value="${question.duration || 20}" min="5" max="120" step="1" required></div>
          </div>
          <label for="image-${index}">Địa chỉ ảnh (không bắt buộc)</label>
          <input type="url" class="field" id="image-${index}" data-q="${index}" data-field="image" value="${esc(question.image || '')}" maxlength="1200" placeholder="https://…/hinh-anh.jpg">
          <label for="explanation-${index}">Giải thích (không bắt buộc)</label>
          <input class="field" id="explanation-${index}" data-q="${index}" data-field="explanation" value="${esc(question.explanation)}" placeholder="Giúp mọi người hiểu thêm sau khi trả lời" maxlength="300">
        </div>
      `).join('')}
      <div class="modal-actions">
        <button type="button" class="btn secondary" data-action="add-question">${icon('plus')}Thêm câu hỏi</button>
        <button class="btn" type="submit">Lưu bộ quiz ${icon('arrow')}</button>
      </div>
    </form>`, true);
}

function collectDraft() {
  draft.title = $('#quiz-title').value;
  document.querySelectorAll('[data-q]').forEach(element => {
    const question = draft.questions[Number(element.dataset.q)];
    if (element.dataset.answer !== undefined) question.answers[Number(element.dataset.answer)] = element.value;
    else question[element.dataset.field] = ['correct', 'duration'].includes(element.dataset.field) ? Number(element.value) : element.value;
  });
}

function changeQuestion(index, direction) {
  collectDraft();
  const next = index + direction;
  if (next < 0 || next >= draft.questions.length) return;
  [draft.questions[index], draft.questions[next]] = [draft.questions[next], draft.questions[index]];
  const scroll = $('.modal').scrollTop;
  renderEditor();
  $('.modal').scrollTop = scroll;
}

function saveQuiz() {
  collectDraft();
  if (!draft.title.trim() || draft.questions.some(question => !question.text.trim() || question.answers.some(answer => !answer.trim()))) return toast('Hãy điền tên, câu hỏi và đủ bốn đáp án.');
  for (const question of draft.questions) {
    if (!Number.isInteger(question.duration) || question.duration < 5 || question.duration > 120) return toast('Thời gian mỗi câu phải từ 5 đến 120 giây.');
    if (question.image) {
      try { const url = new URL(question.image); if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error(); }
      catch { return toast('Địa chỉ ảnh cần bắt đầu bằng http:// hoặc https:// và không chứa thông tin đăng nhập.'); }
    }
  }
  const item = {
    id: draft.id || 'custom-' + makeId(), title: draft.title.trim(), category: 'Của bạn',
    label: 'SÁNG TẠO CỦA BẠN', theme: 'custom', emoji: '✨', author: 'Bạn', avatar: '🧑🏻‍🚀',
    plays: '0', rating: 'Mới', desc: 'Một bộ quiz được tạo bởi bạn.', questions: draft.questions
  };
  const updated = custom.some(quiz => quiz.id === item.id) ? custom.map(quiz => quiz.id === item.id ? item : quiz) : [...custom, item];
  if (!write('quizzo-custom', updated)) return;
  custom = updated;
  closeModal(); page = 'library'; category = 'Tất cả'; search = ''; render();
  toast('Đã lưu bộ quiz. Sẵn sàng chơi rồi!');
}

function deleteQuiz(id) {
  const quiz = custom.find(item => item.id === id);
  if (!quiz) return;
  modal(`${modalHead('Xóa bộ quiz?')}<p>“${esc(quiz.title)}” sẽ được xóa khỏi thư viện trên trình duyệt này. Lịch sử chơi vẫn được giữ lại.</p>
    <div class="modal-actions"><button class="btn secondary" data-action="close">Giữ lại</button>
    <button class="btn danger" data-action="confirm-delete" data-id="${id}">Xóa bộ quiz</button></div>`);
}

function confirmDeleteQuiz(id) {
  const updated = custom.filter(quiz => quiz.id !== id);
  if (!write('quizzo-custom', updated)) return;
  custom = updated; saved = saved.filter(quizId => quizId !== id); write('quizzo-saved', saved);
  closeModal(); render(); toast('Đã xóa bộ quiz.');
}

let notebookChat = null;
let notebookChatRead = 0;
let sharePanel = null;

const documentApi = '/api/documents/';
const notebookPath = id => documentApi + 'notebooks/' + encodeURIComponent(id);
const conversationPath = id => documentApi + 'conversations/' + encodeURIComponent(id);
function documentDate(value) {
  return value ? new Date(value).toLocaleString('vi-VN') : '';
}

function notebookPanel(state) {
  const book = state.notebooks.find(item => item.id === state.selected);
  if (!book) return '<p>Chưa có sổ tài liệu. Tạo sổ để bắt đầu.</p>';
  const owner = book.role === 'owner';
  return `<section class="teacher-card">
    <h2>${esc(book.title)}</h2>
    <p>${owner ? 'Sổ của bạn' : 'Sổ được chia sẻ · chỉ xem nguồn'}${book.description ? ' · ' + esc(book.description) : ''}</p>
    ${owner ? `<details><summary>Đổi tên và mô tả</summary>
      <form id="notebook-rename-form">
        <label for="notebook-title">Tên sổ</label><input class="field" id="notebook-title" maxlength="80" value="${esc(book.title)}" required>
        <label for="notebook-description">Mô tả</label><textarea class="field" id="notebook-description" maxlength="300" rows="2">${esc(book.description || '')}</textarea>
        <button class="btn secondary" type="submit">Lưu thông tin</button>
      </form></details>
      ${documentButton('sharing', book.id, 'Chia sẻ với lớp hoặc học sinh')}` : ''}
  </section>`;
}

function notebookChatPanel(state) {
  if (!state.selected) return '';
  const chat = notebookChat?.owner === currentUser?.id && notebookChat?.book === state.selected ? notebookChat : null;
  if (!chat || chat.loading) return '<section class="teacher-card"><p role="status">Đang tải hội thoại…</p></section>';
  if (chat.error) return `<section class="teacher-card"><p role="alert">${esc(chat.error)}</p>${documentButton('chat-refresh', '', 'Tải lại hội thoại')}</section>`;
  const conversation = chat.conversation;
  const turns = conversation?.turns ?? [];
  const ready = state.sources.filter(source => source.status === 'ready');
  const messages = turns.map((turn, index) => `<li class="notebook-turn">
    <div class="notebook-user"><strong>Bạn</strong><small>${esc(documentDate(turn.created_at))}</small><p>${esc(turn.question)}</p></div>
    <div class="notebook-assistant"><strong>Quizzo</strong><small>${esc(documentDate(turn.finished_at))}</small>
    ${turn.status === 'ready' && turn.response ? formatDocumentAnswer(turn.response) :
      turn.status === 'pending' ? '<p role="status">Đang tìm trong tài liệu…</p>' :
        '<p class="error">Chưa nhận được câu trả lời.</p>' +
          (index === turns.length - 1 ? documentButton('chat-retry', turn.id, 'Thử lại') : '')}</div>
  </li>`).join('');
  const pending = turns.at(-1)?.status === 'pending';
  return `<section class="teacher-card notebook-chat">
    <div class="notebook-chat-bar"><h2>Hội thoại riêng</h2>${documentButton('chat-refresh', '', 'Làm mới')}</div>
    <form id="notebook-conversation-form">
      <label for="notebook-chat-title">Tên hội thoại mới</label>
      <input class="field" id="notebook-chat-title" maxlength="100" placeholder="Ví dụ: Ôn chương 2">
      <button class="btn secondary" type="submit">Tạo hội thoại</button>
    </form>
    ${chat.conversations.length ? `<label for="notebook-conversation">Hội thoại đã lưu</label>
      <select class="field" id="notebook-conversation">${chat.conversations.map(item =>
        `<option value="${esc(item.id)}" ${conversation?.id === item.id ? 'selected' : ''}>${esc(item.title)}</option>`).join('')}</select>` :
      '<p>Chưa có hội thoại. Tạo hội thoại để đặt câu hỏi từ tài liệu.</p>'}
    ${conversation ? `<h3>${esc(conversation.title)}</h3>
    <ol class="notebook-chat-history">${messages}</ol>
    ${turns.length ? '' : '<p>Chưa có tin nhắn.</p>'}
    ${ready.length ? `<form id="notebook-turn-form">
      <label for="document-question">Hỏi từ tài liệu</label>
      <textarea class="field" id="document-question" maxlength="600" rows="3" required></textarea>
      <details><summary>Chọn nguồn tham chiếu</summary>
        <p>Bỏ chọn tất cả để tìm trong các nguồn sẵn sàng của sổ.</p>
        ${ready.map(source => `<label><input type="checkbox" name="document-question-source" value="${esc(source.id)}"> ${esc(source.name)}</label>`).join('<br>')}
      </details>
      <label><input type="checkbox" id="notebook-consent" ${chat.consent ? 'checked' : ''} required> Tôi đồng ý gửi câu hỏi và các đoạn liên quan đến dịch vụ AI.</label>
      <div><button class="btn" type="submit" ${pending ? 'disabled' : ''}>Gửi câu hỏi</button></div>
    </form>` : '<p id="chat-source-wait">Chờ ít nhất một nguồn sẵn sàng trước khi đặt câu hỏi.</p>'}` : ''}
    <p id="notebook-chat-notice" aria-live="polite"></p>
  </section>`;
}

async function loadNotebookChat(book, conversationId) {
  const owner = currentUser?.id;
  if (!owner || !book) return;
  const prior = notebookChat?.owner === owner && notebookChat?.book === book ? notebookChat : null;
  const generation = ++notebookChatRead;
  const active = () => currentUser?.id === owner && documentState?.selected === book && notebookChatRead === generation;
  notebookChat = { owner, book, loading: true };
  if (page === 'documents' && active()) render();
  try {
    const list = await accountApi(notebookPath(book) + '/conversations');
    if (!active()) return;
    const desired = conversationId || prior?.conversation?.id;
    const selected = list.conversations.find(item => item.id === desired)?.id ?? list.conversations[0]?.id;
    const conversation = selected ? await accountApi(conversationPath(selected)) : null;
    if (!active()) return;
    notebookChat = { owner, book, conversations: list.conversations, conversation, consent: prior?.consent ?? false };
  } catch (error) {
    if (!active()) return;
    notebookChat = { owner, book, error: error.message };
  }
  if (page === 'documents') render();
}

async function sendNotebookTurn(input) {
  const chat = notebookChat;
  if (!chat?.conversation || chat.busy || currentUser?.id !== chat.owner) return;
  chat.busy = true;
  chat.consent = true;
  const notice = $('#notebook-chat-notice');
  notice.textContent = 'Đang tìm trong tài liệu…';
  try {
    await accountApi(conversationPath(chat.conversation.id) + '/turns', { ...input, consent: true });
    if (notebookChat !== chat || currentUser?.id !== chat.owner || page !== 'documents') return;
    const form = $('#notebook-turn-form');
    if (form) delete form.dataset.requestId;
    await loadNotebookChat(chat.book, chat.conversation.id);
  } catch (error) {
    if (notebookChat === chat && currentUser?.id === chat.owner && page === 'documents') {
      await loadNotebookChat(chat.book, chat.conversation.id);
      const message = $('#notebook-chat-notice');
      if (message) message.textContent = error.message;
    }
  } finally {
    chat.busy = false;
  }
}

function renderSharing() {
  const state = sharePanel;
  const current = state.data.classes.find(item => item.id === state.classId) ?? state.data.classes[0];
  state.classId = current?.id;
  const list = state.data.shares.map(share => {
    const room = state.data.classes.find(item => item.id === share.classId);
    const student = room?.students.find(item => item.id === share.studentId);
    return `<li>${esc(room?.name || 'Lớp đã lưu')}${share.studentId ? ' · ' + esc(student?.name || 'Học sinh đã lưu') : ' · cả lớp'}
      ${documentButton('share-revoke', share.id, 'Thu hồi')}</li>`;
  }).join('');
  modal(`<div class="modal-head"><h2>Chia sẻ sổ tài liệu</h2></div>
    ${current ? `<label for="notebook-share-class">Lớp trong Không gian giáo viên</label>
    <select class="field" id="notebook-share-class">${state.data.classes.map(item =>
      `<option value="${esc(item.id)}" ${item.id === current.id ? 'selected' : ''}>${esc(item.name)}</option>`).join('')}</select>
    <form id="notebook-sharing-form">
      <label for="notebook-share-student">Học sinh</label>
      <select class="field" id="notebook-share-student"><option value="">Cả lớp</option>${current.students.map(student =>
        `<option value="${esc(student.id)}">${esc(student.name)}${student.email ? ' · ' + esc(student.email) : ''}</option>`).join('')}</select>
      <label for="notebook-share-email">Email tài khoản đã xác minh để liên kết học sinh</label>
      <input class="field" id="notebook-share-email" type="email" maxlength="254">
      <div class="modal-actions">
        <button class="btn" type="submit" value="grant">Chia sẻ nguồn</button>
        <button class="btn secondary" type="submit" value="link">Liên kết email với học sinh</button>
        <button class="btn secondary" type="submit" value="unlink">Gỡ liên kết khỏi lớp</button>
      </div>
      <p>Chỉ tài khoản đã liên kết được xem. Gỡ liên kết sẽ thu hồi quyền từ lớp trên các sổ đã chia sẻ.</p>
      <p id="notebook-share-error" role="alert"></p>
    </form>` : '<p>Tạo hoặc cập nhật lớp trong Không gian giáo viên để chia sẻ theo roster.</p>'}
    <h3>Đang chia sẻ</h3>${list ? '<ul>' + list + '</ul>' : '<p>Chưa chia sẻ sổ này.</p>'}
    <button class="btn secondary" data-action="close">Đóng</button>`);
}

async function openNotebookSharing(book, classId) {
  const owner = currentUser?.id;
  const data = await accountApi(notebookPath(book) + '/sharing');
  if (currentUser?.id !== owner || documentState?.selected !== book || page !== 'documents') return;
  sharePanel = { book, owner, data, classId };
  renderSharing();
}

async function notebookAction(action, id) {
  if (action === 'document-chat-refresh') return loadNotebookChat(documentState.selected);
  if (action === 'document-sharing') return openNotebookSharing(id);
  if (action === 'document-share-revoke' && sharePanel?.owner === currentUser?.id && sharePanel.book === documentState?.selected) {
    const { book, classId } = sharePanel;
    await accountApi(notebookPath(book) + '/sharing', { action: 'revoke', shareId: id });
    return openNotebookSharing(book, classId);
  }
  if (action === 'document-chat-retry') {
    const turn = notebookChat?.conversation?.turns.at(-1);
    if (turn?.id !== id || turn.status !== 'failed') return;
    if (!confirm('Gửi lại câu hỏi và các đoạn tham chiếu đến dịch vụ AI?')) return;
    return sendNotebookTurn({ requestId: turn.id, question: turn.question, ...(turn.sourceIds ? { sourceIds: turn.sourceIds } : {}) });
  }
}

document.addEventListener('change', event => {
  if (event.target.id === 'notebook-conversation') void loadNotebookChat(documentState.selected, event.target.value);
  if (event.target.id === 'document-question') delete event.target.form.dataset.requestId;
  if (event.target.id === 'notebook-share-class' && sharePanel?.owner === currentUser?.id) {
    sharePanel.classId = event.target.value;
    renderSharing();
  }
});

document.addEventListener('submit', async event => {
  const form = event.target;
  if (!['notebook-conversation-form','notebook-turn-form','notebook-rename-form','notebook-sharing-form'].includes(form.id)) return;
  event.preventDefault();
  const owner = currentUser?.id;
  const book = documentState?.selected;
  const button = event.submitter ?? form.querySelector('button[type="submit"]');
  if (button.disabled) return;
  button.disabled = true;
  try {
    if (form.id === 'notebook-conversation-form') {
      const title = $('#notebook-chat-title').value.trim() || 'Hội thoại mới';
      const conversation = await accountApi(notebookPath(book) + '/conversations', { title });
      if (form.isConnected && currentUser?.id === owner) await loadNotebookChat(book, conversation.id);
    } else if (form.id === 'notebook-turn-form') {
      const sourceIds = [...form.querySelectorAll('[name="document-question-source"]:checked')].map(input => input.value);
      await sendNotebookTurn({
        requestId: form.dataset.requestId ||= crypto.randomUUID(), question: $('#document-question').value,
        ...(sourceIds.length ? { sourceIds } : {})
      });
    } else if (form.id === 'notebook-rename-form') {
      await accountApi(notebookPath(book) + '/rename', { title: $('#notebook-title').value, description: $('#notebook-description').value });
      if (form.isConnected && currentUser?.id === owner) await loadDocuments(book);
    } else {
      const action = button.value || 'grant';
      const classId = $('#notebook-share-class').value, studentId = $('#notebook-share-student').value;
      if (action !== 'grant' && !studentId) throw new Error('Chọn một học sinh trong roster.');
      await accountApi(notebookPath(book) + '/sharing', { action, classId,
        ...(studentId ? { studentId } : {}), ...(action === 'link' ? { email: $('#notebook-share-email').value } : {})
      });
      if (form.isConnected && currentUser?.id === owner) await openNotebookSharing(book, classId);
    }
  } catch (error) {
    if (form.isConnected && currentUser?.id === owner) {
      const notice = $(form.id === 'notebook-sharing-form' ? '#notebook-share-error' :
        form.id === 'notebook-rename-form' ? '#document-notice' : '#notebook-chat-notice');
      if (notice) notice.textContent = error.message;
      else toast(error.message);
    }
  } finally { button.disabled = false; }
});

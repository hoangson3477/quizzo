let currentUser = null, libraryFilter = 'all', librarySort = 'updated', libraryLoading = false, libraryError = '', libraryGeneration = 0;
let authProvider='legacy',legacySource='online';
const legacyQuizzes = read('quizzo-custom', []);
const newQuizId = () => 'q_' + makeId().replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');

let sessionRevision = 0;

function setCurrentUser(user) {
  sessionRevision++;
  if (currentUser?.id !== user?.id) {
    libraryGeneration++;
    libraryLoading = false;
    libraryError = '';
    custom = [];
    draft = null;
    teacherState = null;
    teacherOwner = null;
    teacherReportOffset = 0;
    teacherReports = [];
    teacherCollection = null;
    teacherReport = null;
    if (typeof studyState !== 'undefined') studyState = null;
    if (typeof documentLoadGeneration !== 'undefined') { documentLoadGeneration++; documentState = null; }
    if (typeof notebookChatRead !== 'undefined') { notebookChatRead++; notebookChat = null; sharePanel = null; }
  }
  currentUser = user;
}

async function confirmSession() {
  const { user } = await accountApi('/api/auth/me');
  if (user !== null && (typeof user?.id !== 'string' || !user.id)) {
    throw new Error('Máy chủ chưa xác nhận được tài khoản.');
  }
  return user;
}

async function reconcileSession(revision) {
  if (revision !== sessionRevision) return;
  let user;
  try { user = await confirmSession(); }
  catch { return; } // A temporary check failure cannot establish that the session ended.
  if (revision !== sessionRevision || user?.id === currentUser?.id) return;
  setCurrentUser(user);
  closeModal();
  if (!room && !game && !homeworkState?.active) render();
}

function quizzoLogCode(code, fallback) {
  return typeof code === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(code) ? code : fallback;
}

async function accountApi(path, body) {
  const started = performance.now();
  const label = {
    "/api/auth/login": "Login API", "/api/auth/me": "Session",
    "/api/auth/register": "Register API", "/api/auth/logout": "Logout API",
    "/api/library": "Library API"
  }[path];
  const log = (state, status, code) => {
    if (!label) return;
    const prefix = "[" + label + "] " + state + (code ? " - " + code : "");
    const message = prefix + (status ? " - HTTP " + status : "") +
      " (" + Math.round(performance.now() - started) + "ms)";
    if (state === "Error") console.warn(message);
    else console.info(message);
  };
  const revision = sessionRevision;
  const headers = { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) };
  if (currentUser) headers['X-Quizzo-User'] = currentUser.id;
  let response;
  try { response = await fetch(path, { method: body === undefined ? 'GET' : 'POST', headers, credentials: 'same-origin', body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store', signal: AbortSignal.timeout((path==='/api/documents/ask'||path==='/api/documents/learning/generate'||path==='/api/documents/study/generate'||/^\/api\/documents\/notebooks\/[^/]+\/learning\/[^/]+\/edit$/.test(path)||/^\/api\/documents\/conversations\/[^/]+\/turns$/.test(path))?58000:path.startsWith('/api/migration/')||path.startsWith('/api/teacher/ai/')?60000:20000) }); }
  catch { throw new Error('Chưa kết nối được máy chủ. Nội dung đang soạn vẫn được giữ trên thiết bị này.'); }
  let data;
  try { data = await response.json(); } catch { log("Error", response.status, "INVALID_JSON"); throw new Error('Máy chủ trả về dữ liệu không hợp lệ.'); }
  if (!response.ok) {
    const error = new Error(data.error || data.message || 'Chưa thực hiện được thao tác.');
    error.status = response.status;
    error.code = data.code;
    log("Error", response.status, quizzoLogCode(error.code, "HTTP_ERROR"));
    if (currentUser && !path.startsWith('/api/auth/') &&
        (response.status === 401 || error.code === 'ACCOUNT_CHANGED')) {
      await reconcileSession(revision);
    }
    throw error;
  }
  if (path === "/api/auth/me" && data.user === null) {
    log("Guest", response.status, "NO_ACTIVE_SESSION");
  } else {
    log("Success", response.status);
  }
  return data;
}

async function refreshLibrary(show = false) {
  const generation = ++libraryGeneration, owner = currentUser?.id;
  if (!owner) { custom = []; return; }
  libraryLoading = true; libraryError = '';
  if (show && page === 'library') render();
  try {
    const result = await accountApi('/api/library');
    if (generation === libraryGeneration && currentUser?.id === owner) custom = result.quizzes;
  } catch (error) {
    if (generation === libraryGeneration) {
      libraryError = error.message;
    }
  } finally {
    if (generation === libraryGeneration) { libraryLoading = false; if (page === 'library' && !$('#editor-form')) render(); }
  }
}

function authDialog(register = false) {
  modal(`${modalHead(register ? 'Tạo không gian của bạn' : 'Chào mừng bạn trở lại')}
    <p>Quiz của bạn được lưu trên máy chủ và đồng bộ khi đăng nhập cùng tài khoản.</p>
    <form id="auth-form" data-register="${register}">
      ${register ? '<label for="auth-name">Tên hiển thị</label><input class="field" id="auth-name" maxlength="50" required autocomplete="name" placeholder="Tên mọi người gọi bạn">' : ''}
      ${authProvider==='supabase'?'<label for="auth-email">Email</label><input class="field" type="email" id="auth-email" maxlength="254" required autocomplete="email" placeholder="ban@example.com">':'<label for="auth-username">Tên đăng nhập</label><input class="field" id="auth-username" pattern="[a-zA-Z0-9_]{3,30}" minlength="3" maxlength="30" required autocomplete="username" placeholder="Ví dụ: minh_anh">'}
      <label for="auth-password">Mật khẩu${register ? ' (ít nhất 12 ký tự)' : ''}</label><input class="field" id="auth-password" type="password" ${register ? 'minlength="12"' : ''} maxlength="128" required autocomplete="${register ? 'new-password' : 'current-password'}">
      ${register ? `<p class="sample-note">${authProvider==='supabase'?'Supabase có thể gửi email xác nhận. Xác nhận xong, quay lại trang này để đăng nhập.':'Dùng tên đăng nhập thay cho email. Bản này chưa có khôi phục mật khẩu qua email.'}</p>` : ''}
      <p id="auth-error" class="error" role="alert"></p><button class="btn auth-submit" type="submit">${register ? 'Tạo tài khoản' : 'Đăng nhập'}</button>
    </form>${authProvider==='supabase'?'<p class="auth-alternate"><button class="text-link" data-action="forgot-password">Quên mật khẩu?</button></p>':''}<p class="auth-alternate">${register ? 'Đã có tài khoản?' : 'Chưa có tài khoản?'} <button class="text-link" data-action="${register ? 'login' : 'register'}">${register ? 'Đăng nhập' : 'Đăng ký'}</button></p>`);
}

async function submitAuth() {
  const form = $('#auth-form'), button = form.querySelector('button[type="submit"]');
  if (button.disabled) return;
  const register = form.dataset.register === 'true';
  if (!register) console.info('[Login] Click');
  button.disabled = true; button.textContent = 'Đang kết nối…';
  try {
    const result = await accountApi('/api/auth/' + (register ? 'register' : 'login'), { ...(authProvider==='supabase'?{email:$('#auth-email').value}:{username:$('#auth-username').value}), password: $('#auth-password').value, ...(register ? { displayName: $('#auth-name').value } : {}) });
    if(result.confirmationRequired){$('#auth-error').textContent='Kiểm tra email để xác nhận tài khoản (nếu email đã đăng ký, hãy đăng nhập). Xác nhận xong quay lại trang này đăng nhập.';return;}
    const user = await confirmSession();
    if (!user || user.id !== result.user?.id) {
      console.warn("[Login] Error - " + (user ? "SESSION_ACCOUNT_MISMATCH" : "SESSION_NOT_CONFIRMED"));
      throw new Error('Chưa xác nhận được phiên đăng nhập. Hãy thử đăng nhập lại.');
    }
    setCurrentUser(user);
    closeModal();
    render();
    toast('Đã đăng nhập.');
    if (page === 'teacher') {
      try { await loadTeacher(); }
      catch (error) { toast(error.message); }
    }
    if (page === 'documents') await loadDocuments();
    if (page === 'study') await loadStudy();
    await refreshLibrary(true);
  } catch (error) { if ($('#auth-error')) $('#auth-error').textContent = error.message; }
  finally { if (button.isConnected) { button.disabled = false; button.textContent = register ? 'Tạo tài khoản' : 'Đăng nhập'; } }
}

function accountPanel() {
  if (!currentUser) return authDialog();
  modal(`${modalHead('Không gian cá nhân')}<p><strong>${esc(currentUser.displayName)}</strong><br>@${esc(currentUser.username)}</p><p>Thư viện được lưu riêng theo tài khoản. Lịch sử chơi và mục yêu thích vẫn lưu trên thiết bị này.</p><div class="modal-actions"><button class="btn secondary" data-action="close">Quay lại</button><button class="btn" data-action="logout">Đăng xuất</button></div>`);
}

async function logoutAccount() {
  try { await accountApi('/api/auth/logout', {}); }
  catch (error) {
    if (await confirmSession() !== null) throw error;
  }
  setCurrentUser(null);
  closeModal();
  render();
  toast('Đã đăng xuất. Dữ liệu trên máy chủ vẫn được giữ.');
}

function libraryPage() {
  if (!currentUser) return `<section class="library-welcome"><div class="library-welcome-mark">${icon('book')}</div><h2>Thư viện của bạn. Không gian của bạn.</h2><p>Đăng nhập để tạo và lưu quiz, mở lại trên thiết bị khác<br>và quản lý thư viện riêng của mình.</p><div class="modal-actions"><button class="btn" data-action="login">Đăng nhập</button><button class="btn secondary" data-action="register">Tạo tài khoản</button></div></section>`;
  const active = custom.filter(q => !q.deletedAt), trash = custom.filter(q => q.deletedAt);
  const pending = read('quizzo-last-draft:' + currentUser.id, null);
  const ready = active.filter(q => q.status === 'ready').length;
  const draft = active.filter(q => q.status === 'draft').length;
  return `<div class="library-summary"><div class="library-summary-copy"><span class="kicker">Bộ sưu tập</span><h2>Thư viện của ${esc(currentUser.displayName)}</h2><p>${ready} sẵn sàng chơi · ${draft} bản nháp</p></div>
    <div class="library-summary-stats"><div class="library-summary-stat"><strong>${active.length}</strong><small>Tổng bộ quiz</small></div><div class="library-summary-stat"><strong>${ready}</strong><small>Sẵn sàng chơi</small></div><div class="library-summary-stat"><strong>${draft}</strong><small>Bản nháp</small></div></div>
    <button class="btn" data-action="create">${icon('plus')}Tạo bộ quiz</button></div>
    ${libraryError ? `<div class="library-notice error" role="alert">${esc(libraryError)} <button class="text-link" data-action="refresh-library">Thử tải lại</button></div>` : ''}
    ${pending ? `<div class="library-notice">Có nội dung đang soạn trên thiết bị này. <button class="text-link" data-action="resume-draft">Tiếp tục soạn</button></div>` : ''}
    ${legacyQuizzes.length ? `<div class="library-notice">Có ${legacyQuizzes.length} quiz từ phiên bản cũ trên trình duyệt. <button class="text-link" data-action="migrate-local">Chọn quiz để chuyển vào tài khoản</button></div>` : ''}
    ${authProvider==='supabase'&&legacySource!=='none'?'<div class="library-notice">Đã có thư viện trước khi chuyển sang Supabase? <button class="text-link" data-action="legacy-account">Chuyển quiz từ tài khoản cũ</button></div>':''}
    <div class="library-toolbar"><div class="uv-tab-group" data-group="library-filter">
${[['all',quizzoVi.libraryFilters.all,active.length],['ready',quizzoVi.libraryFilters.ready,active.filter(q => q.status === 'ready').length],['draft',quizzoVi.libraryFilters.draft,active.filter(q => q.status === 'draft').length],['trash',quizzoVi.libraryFilters.trash,trash.length]].map(([key,label,count]) => `<input type="radio" name="uv-lib-filter" id="uv-lib-${key}" class="uv-tab" value="${key}" ${libraryFilter === key ? 'checked' : ''} data-action="library-filter" data-id="${key}" /><label class="uv-tab-label" for="uv-lib-${key}"><span>${label}</span><span class="library-tab-count">${count}</span></label>`).join('')}
<div class="uv-tab-indicator"></div>
</div>
      <button class="text-link" data-action="refresh-library">Làm mới</button></div>
    <div class="library-search-row"><label class="search">${icon('search')}<input id="search-input" placeholder="Tìm theo tên hoặc chủ đề…" aria-label="Tìm bộ câu hỏi" value="${esc(search)}"></label><select class="field" id="library-sort" aria-label="Sắp xếp quiz"><option value="updated" ${librarySort === 'updated' ? 'selected' : ''}>Sửa gần nhất</option><option value="created" ${librarySort === 'created' ? 'selected' : ''}>Tạo gần nhất</option><option value="title" ${librarySort === 'title' ? 'selected' : ''}>Tên A → Z</option></select><button class="btn secondary" data-action="import-json">Nhập JSON</button><input type="file" id="quiz-import-file" accept="application/json,.json" hidden></div>
    <div class="quiz-grid management-grid" id="library-grid">${libraryLoading ? '<div class="empty">Đang tải thư viện…</div>' : libraryCards()}</div>
    <p class="sample-note">Chỉ tài khoản của bạn truy cập được thư viện này. Thùng rác giữ quiz đến khi bạn khôi phục; bản này chưa có xóa vĩnh viễn.</p>`;
}

function libraryCards() {
  const normalize = v => String(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g,'d').toLowerCase();
  let items = custom.filter(q => libraryFilter === 'trash' ? q.deletedAt : !q.deletedAt && (libraryFilter === 'all' || q.status === libraryFilter));
  items = items.filter(q => normalize(q.title + ' ' + q.category).includes(normalize(search)));
  items.sort((a,b) => librarySort === 'title' ? a.title.localeCompare(b.title,'vi') : librarySort === 'created' ? b.createdAt - a.createdAt : b.updatedAt - a.updatedAt);
  if (!items.length) return `<div class="empty">${search ? 'Không tìm thấy quiz phù hợp.' : libraryFilter === 'trash' ? 'Thùng rác đang trống.' : 'Chưa có quiz ở mục này. Bắt đầu bằng một ý tưởng của bạn nhé!'}${libraryFilter !== 'trash' && !search ? '<br><br><button class="btn" data-action="create">Tạo quiz đầu tiên</button>' : ''}</div>`;
  return items.map(q => `<article class="management-card ${q.deletedAt ? 'is-trash' : q.status}"><div class="management-card-top"><span class="quiz-symbol">${q.deletedAt ? icon('trash') : q.status === 'ready' ? icon('bolt') : icon('edit')}</span><span class="quiz-status ${q.deletedAt ? 'trash' : q.status}">${q.deletedAt ? 'Trong thùng rác' : q.status === 'ready' ? 'Sẵn sàng' : 'Bản nháp'}</span></div><h3>${esc(q.title)}</h3><p>${esc(q.desc || 'Thêm một chút mô tả cho ý tưởng này.')}</p><div class="quiz-meta"><span>${q.questionCount ?? q.questions.length} câu hỏi</span><span>${esc(q.category)}</span></div><small>Sửa ${new Date(q.updatedAt).toLocaleString('vi-VN',{day:'numeric',month:'numeric',hour:'2-digit',minute:'2-digit'})} · v${q.version}</small><div class="management-actions">${q.deletedAt ? `<button class="btn secondary" data-action="restore-quiz" data-id="${q.id}">Khôi phục</button>` : `<button class="btn" data-action="edit" data-id="${q.id}">Chỉnh sửa</button><button class="btn secondary" data-action="detail" data-id="${q.id}">${q.status === 'ready' ? 'Chơi' : 'Chi tiết'}</button>`}</div>${!q.deletedAt ? `<div class="management-more"><button data-action="duplicate-quiz" data-id="${q.id}">Nhân bản</button><button data-action="export-quiz" data-id="${q.id}">Xuất JSON</button><button data-action="delete" data-id="${q.id}">Vào thùng rác</button></div>` : ''}</article>`).join('');
}

async function libraryOperation(action, id) {
  const item = custom.find(q => q.id === id);
  if (!item) return;
  const operation = action === 'restore-quiz' ? 'restore' : action === 'duplicate-quiz' ? 'duplicate' : 'trash';
  await accountApi('/api/library/' + id + '/' + operation, operation === 'duplicate' ? { id: newQuizId() } : { version: item.version });
  closeModal(); await refreshLibrary(true); toast(operation === 'restore' ? 'Đã khôi phục quiz.' : operation === 'duplicate' ? 'Đã tạo bản sao trong mục bản nháp.' : 'Đã chuyển vào thùng rác. Bạn có thể khôi phục lại.');
}

async function fullQuiz(id) {
  const item = getQuiz(id);
  return item?.serverStored ? accountApi('/api/library/' + id) : item;
}

function downloadQuiz(document) {
  const blob = new Blob([JSON.stringify({ format: 'quizzo', version: 2, quiz: document }, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob), link = documentNode('a');
  link.href = url; link.download = 'quizzo-' + (document.title || 'quiz').replace(/[^\p{L}\p{N} _-]/gu, '').slice(0,60) + '.json';
  link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const documentNode = tag => document.createElement(tag);
async function exportQuiz(id) { downloadQuiz(await fullQuiz(id)); }

function migrateLocalDialog() {
  if (!currentUser) return authDialog();
  modal(`${modalHead('Chọn quiz muốn chuyển')}<p>Chỉ các quiz bạn chọn được gửi vào tài khoản <strong>@${esc(currentUser.username)}</strong>. Dữ liệu cũ vẫn giữ trên trình duyệt. Chuyển lại cùng quiz không tạo bản trùng.</p><form id="migration-form">${legacyQuizzes.map((q,i) => `<label class="setting-row"><span><strong>${esc(q.title)}</strong><small>${q.questions?.length || 0} câu hỏi</small></span><input type="checkbox" name="legacy-quiz" value="${i}"></label>`).join('')}<p class="error" id="migration-error" role="alert"></p><button class="btn auth-submit" type="submit">Chuyển các quiz đã chọn</button></form>`);
}

async function migrateSelected() {
  const selected = [...modalRoot.querySelectorAll('input[name="legacy-quiz"]:checked')].map(input => legacyQuizzes[+input.value]);
  if (!selected.length) return toast('Chọn ít nhất một bộ quiz để chuyển.');
  const button = $('#migration-form button[type="submit"]'); button.disabled = true;
  try {
    for (const item of selected) await accountApi('/api/library', { ...item, id: newQuizId(), status:'ready', originKey: 'legacy:' + item.id });
    closeModal(); await refreshLibrary(true); toast('Đã chuyển quiz vào tài khoản. Bản cũ vẫn được giữ trên thiết bị.');
  } catch(error) { if ($('#migration-error')) $('#migration-error').textContent = error.message + ' Các quiz đã chuyển thành công vẫn được giữ, có thể thử lại.'; }
  finally { if (button.isConnected) button.disabled = false; }
}

async function importQuizFile(file) {
  if (!currentUser) return authDialog();
  if (!file || file.size > 100000) throw new Error('Chọn một tệp JSON nhỏ hơn 100 KB.');
  let data;
  try { data = JSON.parse(await file.text()); } catch { throw new Error('Tệp JSON không hợp lệ.'); }
  if (data.format !== 'quizzo' || ![1,2].includes(data.version) || !data.quiz) throw new Error('Cần tệp Quizzo JSON phiên bản 1 hoặc 2.');
  // Opening an import creates a local draft first. Nothing is uploaded until Save is clicked.
  draft = { ...data.quiz, id: newQuizId(), version: undefined, serverStored: false, status: 'draft' };
  if(typeof draft.title!=='string'||draft.title.length>80||!Array.isArray(draft.questions)||draft.questions.length>30)throw new Error('Tệp quiz không hợp lệ.');
  draft.questions=draft.questions.map(q=>QuizzoQuestions.normalizeQuestion(q,false));
  draftIndex = 0; renderEditor(); backupDraft();
}

function legacyAccountDialog(){
  if(legacySource==='none')return toast('Mở bản local hoặc địa chỉ Quizzo cũ để chuyển thư viện, rồi đăng nhập cùng email tại đây.');
  modal(`${modalHead('Chuyển thư viện tài khoản cũ')}<p>Đăng nhập cũ được xác minh tại máy chủ cũ, không chuyển mật khẩu sang Supabase. Quiz sẽ được sao chép vào tài khoản email hiện tại; dữ liệu gốc không bị xóa.</p><form id="legacy-account-form"><input type="hidden" id="legacy-source" value="${legacySource}"><p>Đang chuyển thư viện từ bản <strong>${legacySource==='local'?'local':'online'}</strong> trước Supabase. Mở địa chỉ tương ứng nếu muốn chuyển nguồn còn lại.</p><label for="legacy-username">Tên đăng nhập cũ</label><input class="field" id="legacy-username" required maxlength="30" autocomplete="off"><label for="legacy-password">Mật khẩu cũ</label><input class="field" type="password" id="legacy-password" required maxlength="128" autocomplete="off"><p id="legacy-progress" class="sample-note" role="status"></p><button class="btn auth-submit" type="submit">Xác minh và chuyển quiz</button></form>`);
}

async function transferLegacyAccount(){
  const button=$('#legacy-account-form button[type="submit"]');if(button.disabled)return;
  button.disabled=true;
  const body={source:$('#legacy-source').value,username:$('#legacy-username').value,password:$('#legacy-password').value};
  let offset=0;
  try{
    while(true){
      const result=await accountApi('/api/migration/legacy',{...body,offset});
      if($('#legacy-progress'))$('#legacy-progress').textContent=`Đã xử lý ${result.nextOffset}/${result.total} quiz…`;
      if(result.complete)break;offset=result.nextOffset;
    }
    closeModal();await refreshLibrary(true);toast('Đã chuyển thư viện. Quiz trong thùng rác cũ vẫn ở thùng rác.');
  }catch(error){if($('#legacy-progress'))$('#legacy-progress').textContent=error.message+' Bạn có thể thử lại mà không tạo bản trùng.';}
  finally{if(button.isConnected)button.disabled=false;}
}

let documentState = null;
let documentLoadGeneration = 0;

const documentStatuses = {
  uploading: 'Đang chờ tải tệp', pending: 'Chờ xử lý', processing: 'Đang xử lý',
  ready: 'Sẵn sàng', failed: 'Xử lý thất bại'
};
const documentErrors = {
  document_requires_ocr: 'PDF cần OCR trước khi xử lý.',
  document_upload_missing: 'Chưa tìm thấy tệp đã tải.',
  document_size_mismatch: 'Kích thước tệp đã tải không khớp.',
  document_mime_mismatch: 'Định dạng tệp trong kho không khớp.',
  document_corrupt: 'Tệp hỏng hoặc không đọc được.',
  document_empty: 'Tài liệu không có nội dung.',
  document_encoding: 'Hãy lưu tệp ở UTF-8 hoặc UTF-16 có BOM.',
  embedding_quota_exhausted: 'Dịch vụ tạo embedding đã hết hạn mức.'
};

function documentSourceCards(sources,canEdit){
  return sources.map(source => `
    <article class="teacher-card document-source">
      <h3>${esc(source.name)}</h3>
      <p class="document-status">${esc(documentStatuses[source.status] || source.status)}${source.metadata?.chunkCount ? ' · ' + esc(source.metadata.chunkCount) + ' đoạn' : ''}</p>
      ${source.status==='ready' && source.metadata?.embeddingModel && source.metadata.embeddingModel!=='quizzo-lexical-v1' ? '<p>Nguồn dùng chỉ mục cũ. Bạn có thể chọn cùng tài liệu mới hoặc xử lý lại để cập nhật chỉ mục. Trích dẫn theo phiên bản cũ có thể cần tạo lại.</p>' : ''}
      ${source.status==='pending'&&Date.now()-Date.parse(source.createdAt)>120000?'<p>Tệp đã tải xong và đang đợi máy chủ nhận xử lý. Bạn có thể quay lại sau.</p>':''}
      <small>${esc(source.mime || '')} · ${esc(documentDate(source.createdAt))}</small>
      ${source.metadata?.embeddingModel ? '<details><summary>Thông tin xử lý</summary><p>' +
        esc(source.metadata.embeddingModel) + ' · ' + esc(source.metadata.embeddingDimensions) + ' chiều</p></details>' : ''}
      ${source.error ? '<p class="error">' + esc(documentErrors[source.error] || 'Chưa xử lý được tài liệu.') + '</p>' : ''}
      ${source.metadata?.warnings?.length ? '<p>Một phần tài liệu không trích xuất được. Kiểm tra tệp gốc trước khi sử dụng.</p>' : ''}
      <div class="modal-actions">
        ${source.status === 'ready' ? documentButton('download', source.id, 'Tải tệp gốc') : ''}
        ${canEdit && source.status === 'uploading' ? documentButton('finalize', source.id, 'Xác nhận đã tải') : ''}
        ${canEdit && ['ready', 'failed'].includes(source.status) ? documentButton('reprocess', source.id, 'Xử lý lại') : ''}
        ${canEdit ? documentButton('delete', source.id, 'Xóa') : ''}
      </div>
    </article>`).join('');
}

function documentsPage() {
  if (!currentUser) return '<section class="teacher-card"><p>Đăng nhập để mở tài liệu riêng.</p><button class="btn" data-action="login">Đăng nhập</button></section>';
  if (authProvider !== 'supabase') return '<section class="teacher-card"><p>Kho tài liệu cần kết nối Supabase.</p></section>';
  const state = documentState?.owner === currentUser.id ? documentState : null;
  if (!state || state.loading) return '<p role="status">Đang tải tài liệu…</p>';
  const canEdit = state.notebooks.find(book => book.id === state.selected)?.role === 'owner';
  const sources = documentSourceCards(state.sources,canEdit);
  return `<section class="teacher-card document-controls">
    <form id="document-notebook-form">
      <label for="document-notebook-name">Tên sổ tài liệu riêng</label>
      <input class="field" id="document-notebook-name" maxlength="80" required>
      <button class="btn secondary" type="submit">Tạo sổ</button>
    </form>
    ${state.notebooks.length ? `<label for="document-notebook">Sổ đang mở</label>
    <select class="field" id="document-notebook">${state.notebooks.map(n => `<option value="${esc(n.id)}" ${state.selected === n.id ? 'selected' : ''}>${esc(n.title)}</option>`).join('')}</select>
    ${canEdit ? `<form id="document-upload-form">
      <label for="document-file">Tệp PDF, DOCX, PPTX, TXT, CSV hoặc XLSX · tối đa 2 MiB</label>
      <input class="field" id="document-file" type="file" accept=".pdf,.docx,.pptx,.txt,.csv,.xlsx" required>
      <label><input type="checkbox" required> Tôi đồng ý để dịch vụ AI tạo vector từ nội dung của tệp này.</label>
      <div><button class="btn" type="submit">Tải tài liệu lên</button></div>
    </form>` : ''}` : ''}
    <p id="document-notice" role="status"></p>
    ${state.error ? '<p class="error" role="alert">' + esc(state.error) + '</p>' : ''}
    ${documentButton('refresh', '', 'Làm mới trạng thái')}
  </section>
  ${notebookPanel(state)}
  ${state.selected ? '<h2>Nguồn tài liệu</h2>' + (sources ? '<div id="document-sources" class="teacher-grid" aria-live="polite">' + sources + '</div>' :
    '<p>Chưa có nguồn trong sổ này.</p>') : ''}
  ${learningPanel(state)}
  ${notebookChatPanel(state)}`;
}

function formatDocumentAnswer(result) {
  const answer = result.answer.split(/\n\n+/).map(part => '<p>' + esc(part) + '</p>').join('');
  if (!result.citations.length) return answer;
  const citations = result.citations.map(citation => {
    const location = [
      citation.pageNumber && 'Trang ' + citation.pageNumber,
      citation.slideNumber && 'Slide ' + citation.slideNumber,
      citation.sheetName,
      citation.sectionTitle
    ].filter(Boolean).join(' · ');
    return '<li><strong>' + (citation.sourceNumber ? 'Nguồn ' + esc(citation.sourceNumber) + ' · ' : '') + esc(citation.sourceName) + '</strong>' +
      (location ? ' · ' + esc(location) : '') + '<blockquote>' + esc(citation.quote) + '</blockquote>' +
      (citation.sourceId ? documentButton('download', citation.sourceId, 'Mở tệp nguồn') : '') + '</li>';
  }).join('');
  return answer + '<ol>' + citations + '</ol>';
}

function documentButton(action, id, label) {
  return `<button type="button" class="btn secondary" data-action="document-${action}" data-id="${esc(id)}">${label}</button>`;
}

function logDocumentStates(sources, previous = []) {
  for (const source of sources) {
    const old = previous.find(item => item.id === source.id);
    if (old && old.status === source.status && old.attempts === source.attempts && old.error === source.error) continue;
    const unclaimed = source.status === 'pending' && source.attempts === 0;
    const level = source.status === 'failed' ? 'error' : unclaimed ? 'warn' : 'info';
    console[level]('[Quizzo Documents]', unclaimed ? 'Đã xếp hàng, worker chưa nhận tệp' : documentStatuses[source.status], {
      sourceId: source.id, status: source.status, attempts: source.attempts, errorCode: source.error || null
    });
  }
}
let documentPollTimer;
function refreshReadySources(state) {
  for (const [markup, id, selector, waiting] of [
    [learningPanel(state), 'learning-form', 'fieldset', 'learning-source-wait'],
    [notebookChatPanel(state), 'notebook-turn-form', 'details', 'chat-source-wait']
  ]) {
    const fragment = document.createElement('template');
    fragment.innerHTML = markup;
    const next = fragment.content.getElementById(id);
    if (!next) continue;
    const form = document.getElementById(id);
    if (!form) {
      document.getElementById(waiting)?.replaceWith(next);
      continue;
    }
    const before = form.querySelector(selector);
    const after = next.querySelector(selector);
    const selected = new Set([...before.querySelectorAll('input:checked')].map(el => el.value));
    for (const input of after.querySelectorAll('input')) input.checked = selected.has(input.value);
    if (selector === 'details') after.open = before.open;
    before.replaceWith(after);
  }
}
function watchDocumentQueue(state) {
  clearTimeout(documentPollTimer);
  const active=()=>page==='documents' && state===documentState && currentUser?.id===state.owner;
  if(!active() || !state.sources.some(s=>['pending','processing'].includes(s.status)))return;
  documentPollTimer=setTimeout(async()=>{
    if(!active())return;
    try{
      const {sources}=await accountApi('/api/documents/sources?notebook='+encodeURIComponent(state.selected));
      if(!active())return;
      const changed=sources.some(s=>state.sources.find(old=>old.id===s.id)?.status!==s.status);
      logDocumentStates(sources,state.sources);
      state.sources=sources;
      const container=$('#document-sources');
      if(container){
        const canEdit=state.notebooks.find(n=>n.id===state.selected)?.role==='owner';
        const html=documentSourceCards(sources,canEdit);
        if(container.innerHTML!==html)container.innerHTML=html;
      }
      if(changed && sources.some(s=>s.status==='ready')){
        const notice=$('#document-notice');
        refreshReadySources(state);
        if(notice)notice.textContent='Đã cập nhật nguồn sẵn sàng.';
      }
    }catch(error){
      if(!active())return;
      console.warn('[Quizzo Documents] Không đọc được hàng đợi',{httpStatus:error.status,code:error.code});
      const notice=$('#document-notice');if(notice)notice.textContent=error.message;
      if([401,403,404].includes(error.status))return;
    }
    watchDocumentQueue(state);
  },8000);
}
async function loadDocuments(selected) {
  const owner = currentUser?.id;
  if (!owner || authProvider !== 'supabase') return;
  const generation = ++documentLoadGeneration;
  const previous = documentState?.owner === owner ? documentState : null;
  documentState = { owner, loading: true, notebooks: [], sources: [] };
  if (page === 'documents') render();
  try {
    const { notebooks } = await accountApi('/api/documents/notebooks');
    if (currentUser?.id !== owner || documentLoadGeneration !== generation) return;
    const preferred = selected || previous?.selected;
    const choice = notebooks.find(n => n.id === preferred)?.id ?? notebooks[0]?.id;
    const { sources } = choice ? await accountApi('/api/documents/sources?notebook=' + encodeURIComponent(choice)) : { sources: [] };
    if (currentUser?.id !== owner || documentLoadGeneration !== generation) return;
    logDocumentStates(sources);
    documentState = { owner, notebooks, selected: choice, sources };
    if (choice) await loadNotebookChat(choice);
  } catch (error) {
    if (currentUser?.id !== owner || documentLoadGeneration !== generation) return;
    const recoverable = ![401,403,404,409].includes(error.status);
    documentState = { ...((recoverable && previous) || { owner, notebooks: [], sources: [] }), error: error.message };
  }
  if (page === 'documents') {render();watchDocumentQueue(documentState);}
}

async function handleDocumentAction(action, id) {
  if (action.startsWith('document-learning-')) return learningAction(action.slice('document-learning-'.length), id);
  if (action === 'document-refresh') return loadDocuments();
  if (['document-chat-refresh','document-sharing','document-share-revoke','document-chat-retry'].includes(action)) return notebookAction(action, id);
  const owner = currentUser?.id;
  const operation = action.slice('document-'.length);
  if (operation === 'delete' && !confirm('Xóa tài liệu này khỏi sổ?')) return;
  const result = await accountApi('/api/documents/sources/' + encodeURIComponent(id) + '/' + operation, {});
  if (currentUser?.id !== owner || (page !== 'documents' && !(operation === 'download' && draft?.learningOrigin && $('#editor-form')))) return;
  if (operation === 'download') location.assign(result.url);
  else await loadDocuments();
}

document.addEventListener('change', event => {
  if (event.target.id === 'document-notebook') void loadDocuments(event.target.value);
  if (event.target.id === 'document-file') delete event.target.form.dataset.requestId;
});

document.addEventListener('submit', async event => {
  const form = event.target;
  if (!['document-notebook-form', 'document-upload-form'].includes(form.id)) return;
  event.preventDefault();
  const owner = currentUser?.id;
  const active = () => currentUser?.id === owner && page === 'documents' && form.isConnected;
  const button = form.querySelector('button[type="submit"]');
  if (button.disabled) return;
  button.disabled = true;
  const notice = $('#document-notice');
  let stage = form.id === 'document-upload-form' ? 'reserve-upload' : 'create-notebook';
  try {
    if (form.id === 'document-notebook-form') {
      const notebook = await accountApi('/api/documents/notebooks', { title: $('#document-notebook-name').value });
      if (active()) await loadDocuments(notebook.id);
      return;
    }
    const notebookId = documentState.selected, file = $('#document-file').files[0];
    if (!file) throw new Error('Chọn tài liệu trước khi tải.');
    notice.textContent = 'Đang tải tài liệu…';
    const target = await accountApi('/api/documents/uploads', {
      requestId: form.dataset.requestId ||= crypto.randomUUID(), notebookId,
      name: file.name, mime: file.type, size: file.size, consent: true
    });
    if (!active()) return;
    if (target.uploadUrl) {
      stage = 'upload-storage';
      const response = await fetch(target.uploadUrl, {
        method: 'PUT', headers: { 'Content-Type': target.source.mime }, body: file,
        signal: AbortSignal.timeout(30_000), redirect: 'error'
      });
      if (!response.ok) throw new Error('Tải tệp chưa thành công. Hãy thử lại.');
    }
    if (!active()) return;
    stage = 'finalize-upload';
    await accountApi('/api/documents/sources/' + target.source.id + '/finalize', {});
    console.info('[Quizzo Documents] Máy chủ đã xác nhận tệp tải lên',{sourceId:target.source.id});
    if (active()) await loadDocuments(notebookId);
  } catch (error) {
    console.error('[Quizzo Documents] Thao tác thất bại',{stage,httpStatus:error.status,code:error.code});
    if (active()) notice.textContent = error.message;
  } finally { button.disabled = false; }
});

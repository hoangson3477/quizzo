import { GameError } from './errors.mjs';

export const documentBucket = 'quizzo-documents';
export const documentMaxBytes = 2 * 1024 * 1024;
export const documentTypes = Object.freeze({
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain',
  csv: 'text/csv',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
});

export const documentId = id => typeof id === 'string' && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id);
export const documentExtension = name => /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase() ?? '';
export const cleanMime = value => typeof value === 'string' ? value.split(';')[0].trim().toLowerCase() : '';

export function validateDocumentUpload(input) {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name || name.length > 180 || /[\\/\u0000-\u001f\u007f]/.test(name)) {
    throw new GameError('Tên tài liệu không hợp lệ.', 400, 'INVALID_FILENAME');
  }
  const extension = documentExtension(name);
  if (!Object.hasOwn(documentTypes, extension)) throw new GameError('Định dạng tài liệu không được hỗ trợ.', 415, 'UNSUPPORTED_DOCUMENT');
  const mime = documentTypes[extension];
  const supplied = cleanMime(input.mime);
  if (supplied && supplied !== mime && supplied !== 'application/octet-stream' &&
      !(extension === 'csv' && ['text/plain', 'application/csv', 'application/vnd.ms-excel'].includes(supplied))) {
    throw new GameError('Định dạng và loại tệp không khớp.', 415, 'DOCUMENT_MIME_MISMATCH');
  }
  if (!Number.isInteger(input.size) || input.size < 1) throw new GameError('Tài liệu trống hoặc thiếu kích thước.', 400, 'DOCUMENT_EMPTY');
  if (input.size > documentMaxBytes) throw new GameError('Tài liệu tối đa 2 MiB.', 413, 'DOCUMENT_TOO_LARGE');
  return { original_name: name, mime_type: mime, file_size: input.size };
}

function sourceView(row) {
  return {
    id: row.id, notebookId: row.notebook_id, name: row.original_name, mime: row.mime_type,
    size: row.file_size, status: row.status, attempts: row.attempts, version: row.processing_version,
    startedAt: row.started_at, completedAt: row.completed_at, lastAttemptAt: row.last_attempt_at,
    nextAttemptAt: row.status === 'pending' ? row.next_attempt_at : null,
    createdAt: row.created_at, error: row.error_code, metadata: row.status === 'ready' ? row.processing_metadata : null
  };
}

export class DocumentStorage {
  constructor(client) { this.client = client; }

  async send(path, options = {}) {
    const { client } = this;
    const key = client.secretKey;
    if (!key) throw new GameError('Kho tài liệu chưa được cấu hình.', 503, 'DOCUMENT_STORAGE_UNAVAILABLE');
    try {
      return await client.fetcher(client.url + '/storage/v1' + path, {
        ...options, redirect: 'error', signal: AbortSignal.timeout(12_000),
        headers: { apikey: key, ...(key.startsWith('eyJ') ? { Authorization: 'Bearer ' + key } : {}), ...options.headers }
      });
    } catch {
      throw new GameError('Chưa kết nối được kho tài liệu.', 503, 'DOCUMENT_STORAGE_UNAVAILABLE');
    }
  }

  async signed(path, upload, name) {
    const action = upload ? 'upload/sign' : 'sign';
    const target = '/object/' + action + '/' + documentBucket + '/' + path;
    const response = await this.send(target, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(upload ? { 'x-upsert': 'false' } : {}) },
      body: JSON.stringify(upload ? {} : { expiresIn: 60 })
    });
    if (!response.ok) {
      if (upload && [400, 409].includes(response.status)) {
        const detail = await response.json().catch(() => ({}));
        if (response.status === 409 || ['Duplicate', 'ResourceAlreadyExists', '409'].includes(detail.code) ||
            ['Duplicate', 'ResourceAlreadyExists', '409'].includes(String(detail.statusCode)) ||
            /already exists/i.test(String(detail.message ?? ''))) return null;
      }
      throw new GameError('Không tạo được liên kết tài liệu.', 503, 'DOCUMENT_STORAGE_UNAVAILABLE');
    }
    const data = await response.json().catch(() => ({}));
    const value = upload ? data.url : data.signedURL;
    try {
      if (typeof value !== 'string' || !value.startsWith('/')) throw new Error();
      const url = new URL(value, this.client.url);
      if (url.origin !== this.client.url || ![target, '/storage/v1' + target].includes(url.pathname) ||
          !url.searchParams.get('token')) throw new Error();
      url.pathname = '/storage/v1' + target;
      if (name) url.searchParams.set('download', name);
      return url.href;
    } catch {
      throw new GameError('Kho tài liệu trả liên kết không hợp lệ.', 503, 'DOCUMENT_STORAGE_UNAVAILABLE');
    }
  }

  async read(source) {
    const response = await this.send('/object/authenticated/' + documentBucket + '/' + source.storage_path);
    if (response.status === 404 || response.status === 400) throw new GameError('Tệp chưa có trong kho.', 404, 'DOCUMENT_UPLOAD_MISSING');
    if (!response.ok || !response.body) throw new GameError('Chưa đọc được kho tài liệu.', 503, 'DOCUMENT_STORAGE_UNAVAILABLE');
    const mime = cleanMime(response.headers.get('content-type'));
    const reader = response.body.getReader();
    const bytes = new Uint8Array(source.file_size);
    let length = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (length + value.length > bytes.length) throw new GameError('Kích thước tải lên không khớp.', 400, 'DOCUMENT_SIZE_MISMATCH');
        bytes.set(value, length);
        length += value.length;
      }
      if (length !== bytes.length) throw new GameError('Kích thước tải lên không khớp.', 400, 'DOCUMENT_SIZE_MISMATCH');
      return { bytes, mime };
    } catch (error) {
      void reader.cancel().catch(() => {});
      if (error instanceof GameError) throw error;
      throw new GameError('Tải tài liệu bị gián đoạn.', 503, 'DOCUMENT_STORAGE_UNAVAILABLE');
    } finally {
      reader.releaseLock();
    }
  }

  async remove(path) {
    const response = await this.send('/object/' + documentBucket, {
      method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: [path] })
    });
    if (!response.ok) throw new GameError('Chưa xóa được tệp trong kho.', 503, 'DOCUMENT_STORAGE_UNAVAILABLE');
  }
}

export class DocumentService {
  constructor(client, storage = new DocumentStorage(client)) {
    this.client = client;
    this.storage = storage;
  }

  async action(actor, action, id, data = {}) {
    return this.client.request('/rest/v1/rpc/quizzo_document_action', {
      method: 'POST', admin: true, body: { p_actor: actor, p_action: action, p_id: id, p_data: data }
    });
  }

  async authorized(actor, action, target = null) {
    try {
      return await this.client.request('/rest/v1/rpc/quizzo_notebook_read', {
        method: 'POST', admin: true, body: { p_actor: actor, p_action: action, p_id: target }
      });
    } catch (error) {
      if (error.status === 404) throw new GameError('Không tìm thấy sổ hoặc tài liệu.', 404, 'DOCUMENT_NOT_FOUND');
      throw error;
    }
  }

  async notebooks(actor) {
    return this.authorized(actor, 'notebooks');
  }

  async createNotebook(actor, input) {
    const title = typeof input.title === 'string' ? input.title.trim() : '';
    if (!title || title.length > 80 || /[\u0000-\u001f]/.test(title)) throw new GameError('Tên sổ tài liệu cần từ 1 đến 80 ký tự.');
    const row = await this.action(actor, 'notebook', null, { title });
    return { id: row.id, title: row.title, created_at: row.created_at };
  }

  async list(actor, notebook) {
    if (!documentId(notebook)) throw new GameError('Mã sổ tài liệu không hợp lệ.');
    const rows = await this.authorized(actor, 'sources', notebook);
    return rows.map(sourceView);
  }

  async get(actor, id) {
    return this.authorized(actor, 'source', id);
  }

  async begin(actor, input) {
    if (input.consent !== true) throw new GameError('Xác nhận xử lý nội dung bằng AI trước khi tải.', 400, 'DOCUMENT_CONSENT_REQUIRED');
    if (!documentId(input.notebookId) || !documentId(input.requestId)) throw new GameError('Mã sổ hoặc yêu cầu không hợp lệ.');
    const source = await this.action(actor, 'begin', input.requestId, {
      notebook_id: input.notebookId, ...validateDocumentUpload(input)
    });
    const uploadUrl = source.status === 'uploading' ? await this.storage.signed(source.storage_path, true) : null;
    return { source: sourceView(source), uploadUrl };
  }

  async change(actor, id, action) {
    if (action === 'download') {
      const source = await this.get(actor, id);
      if (source.status !== 'ready') throw new GameError('Tài liệu chưa sẵn sàng để tải.', 409, 'DOCUMENT_NOT_READY');
      return { url: await this.storage.signed(source.storage_path, false, source.original_name), expiresIn: 60 };
    }
    return sourceView(await this.action(actor, action, id));
  }
}

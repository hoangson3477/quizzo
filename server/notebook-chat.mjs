import { documentId } from './document-service.mjs';
import { GameError } from './errors.mjs';

function text(value, max, required = true) {
  if (typeof value !== 'string' || value.length > max || (required && !value.trim()) ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)) {
    throw new GameError('Nội dung không hợp lệ hoặc vượt giới hạn.');
  }
  return value.trim();
}

function id(value) {
  if (!documentId(value)) throw new GameError('Mã tài liệu hoặc hội thoại không hợp lệ.');
  return value.toLowerCase();
}

export class NotebookChatService {
  constructor(client, rag, logger = console.warn) {
    this.client = client;
    this.rag = rag;
    this.logger = logger;
  }

  async rpc(name, body) {
    try {
      return await this.client.request('/rest/v1/rpc/' + name, { method: 'POST', admin: true, body });
    } catch (error) {
      if (error.status === 404) throw new GameError('Không tìm thấy sổ, tài khoản hoặc hội thoại được phép truy cập.', 404, 'NOTEBOOK_NOT_FOUND');
      if (error.status === 409) throw new GameError('Thao tác chưa thể thực hiện. Hãy kiểm tra liên kết hoặc làm mới lịch sử rồi thử lại.', 409, 'NOTEBOOK_CONFLICT');
      if (error.status === 402) throw new GameError('Đã đạt giới hạn hội thoại hoặc lượt nhắn.', 402, 'CHAT_LIMIT');
      throw error;
    }
  }

  manage(actor, notebook, action, body = {}) {
    let data = {};
    if (action === 'rename') {
      data.title = text(body.title, 80);
      if (body.description !== undefined) data.description = text(body.description, 300, false);
    } else if (['link', 'unlink', 'grant'].includes(action)) {
      data.classId = id(body.classId);
      if (action !== 'grant' || body.studentId !== undefined) data.studentId = id(body.studentId);
      if (action === 'link') {
        data.email = text(body.email, 254).toLowerCase();
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/u.test(data.email)) throw new GameError('Email học sinh không hợp lệ.');
      }
    } else if (action === 'revoke') data.shareId = id(body.shareId);
    else if (action !== 'sharing') throw new GameError('Thao tác chia sẻ không hợp lệ.');
    return this.rpc('quizzo_notebook_manage', { p_actor: actor, p_book: id(notebook), p_action: action, p_data: data });
  }

  action(actor, action, target, data = {}) {
    return this.rpc('quizzo_chat_action', { p_actor: actor, p_action: action, p_id: id(target), p_data: data });
  }

  conversations(actor, notebook, input) {
    return input === undefined ? this.action(actor, 'list', notebook) :
      this.action(actor, 'create', notebook, { title: text(input.title, 100) });
  }

  history(actor, conversation) {
    return this.action(actor, 'history', conversation);
  }

  async send(actor, conversation, input) {
    if (input.consent !== true) throw new GameError('Cần xác nhận gửi nội dung tham chiếu tới AI.');
    const requestId = id(input.requestId);
    const question = text(input.question, 600).normalize('NFC').replace(/\s+/gu, ' ').trim();
    let sourceIds = null;
    if (input.sourceIds !== undefined) {
      if (!Array.isArray(input.sourceIds) || input.sourceIds.length < 1 || input.sourceIds.length > 50) throw new GameError('Bộ lọc nguồn không hợp lệ.');
      sourceIds = [...new Set(input.sourceIds.map(id))].sort();
    }
    const turn = await this.action(actor, 'reserve', conversation, { requestId, question, sourceIds });
    if (turn.cached) return { requestId, response: turn.response, cached: true };
    const lease = { requestId, lease: turn.lease };
    try {
      const { response, provenance } = await this.rag.answer(actor, {
        notebookId: turn.notebookId, question: turn.question, consent: true,
        ...(turn.sourceIds ? { sourceIds: turn.sourceIds } : {})
      }, { history: turn.history, persist: true });
      const saved = await this.action(actor, 'finish', conversation, { ...lease, response, provenance });
      return { requestId, response: saved };
    } catch (error) {
      try { await this.action(actor, 'fail', conversation, lease); }
      catch { this.logger('Quizzo chat lease could not be marked failed'); }
      throw error;
    }
  }
}

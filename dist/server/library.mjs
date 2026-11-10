import { GameError, validateQuiz } from './rooms.mjs';

function text(value, max, label) {
  if (value === undefined) return '';
  if (typeof value !== 'string' || value.trim().length > max) throw new GameError(`${label} vượt giới hạn ${max} ký tự.`);
  return value.trim();
}
export function validateDocument(input) {
  if (!input || typeof input !== 'object') throw new GameError('Bộ quiz không hợp lệ.');
  const status = input.status ?? 'draft';
  if (!['draft', 'ready'].includes(status)) throw new GameError('Trạng thái quiz không hợp lệ.');
  const title = text(input.title, 80, 'Tên quiz') || 'Quiz chưa đặt tên';
  const description = text(input.desc, 500, 'Mô tả');
  const category = text(input.category, 40, 'Chủ đề') || 'Của bạn';
  if (!Array.isArray(input.questions) || input.questions.length > 30) throw new GameError('Bộ quiz có tối đa 30 câu hỏi.');
  const questions = input.questions.map((q, i) => {
    if (!q || !Array.isArray(q.answers) || q.answers.length !== 4) throw new GameError(`Câu ${i + 1} cần bốn ô đáp án.`);
    const duration = q.duration ?? 20, correct = q.correct ?? 0;
    if (!Number.isInteger(duration) || duration < 5 || duration > 120 || !Number.isInteger(correct) || correct < 0 || correct > 3) throw new GameError(`Câu ${i + 1}: kiểm tra thời gian và đáp án đúng.`);
    const image = text(q.image, 1200, 'Địa chỉ ảnh');
    if (image) {
      try { const url = new URL(image); if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error(); }
      catch { throw new GameError(`Câu ${i + 1}: địa chỉ ảnh không hợp lệ.`); }
    }
    return { text: text(q.text, 240, 'Câu hỏi'), answers: q.answers.map(a => text(a, 120, 'Đáp án')), duration, correct, image, explanation: text(q.explanation, 300, 'Giải thích') };
  });
  if (status === 'ready') {
    if (!input.title?.trim()) throw new GameError('Hãy đặt tên cho quiz trước khi đánh dấu sẵn sàng.');
    validateQuiz({ title, questions });
  }
  return { title, description, category, status, questions };
}

export function present(row, questions) {
  return { id: row.id, title: row.title, desc: row.description, category: row.category, status: row.status,
    version: row.version, createdAt: row.created_at, updatedAt: row.updated_at, deletedAt: row.deleted_at,
    questions, questionCount: row.question_count ?? questions.length, serverStored: true,
    label: row.status === 'ready' ? 'SẴN SÀNG CHƠI' : 'BẢN NHÁP', theme: 'custom', emoji: '✨', author: 'Bạn', avatar: '🧑🏻‍🚀' };
}

export class LibraryService {
  constructor(db, now = Date.now) { this.db = db; this.now = now; }
  statement(sql, ...values) { return this.db.prepare(sql).bind(...values); }
  async list(owner) {
    const result = await this.statement(`SELECT q.*, (SELECT COUNT(*) FROM quiz_questions WHERE quiz_id=q.id) AS question_count
      FROM quizzes q WHERE owner_id=? ORDER BY updated_at DESC,id DESC LIMIT 500`, owner).all();
    return result.results.map(row => present(row, Array.from({ length: row.question_count }, () => ({}))));
  }
  async get(owner, id, allowDeleted = false) {
    if (typeof id !== 'string' || !/^q_[a-f0-9-]{36}$/.test(id)) throw new GameError('Mã bộ quiz không hợp lệ.');
    const results = await this.db.batch([
      this.statement('SELECT * FROM quizzes WHERE id=? AND owner_id=?', id, owner),
      this.statement('SELECT payload FROM quiz_questions WHERE quiz_id=? AND EXISTS(SELECT 1 FROM quizzes WHERE id=? AND owner_id=?) ORDER BY position', id, id, owner)
    ]);
    const row = results[0].results[0];
    if (!row || (row.deleted_at !== null && !allowDeleted)) throw new GameError('Không tìm thấy bộ quiz trong thư viện của bạn.', 404, 'QUIZ_NOT_FOUND');
    return present(row, results[1].results.map(q => JSON.parse(q.payload)));
  }
  async save(owner, input, id = null) {
    const quiz = validateDocument(input), now = this.now(), writer = crypto.randomUUID();
    const creating = !id;
    id ||= input.id || 'q_' + crypto.randomUUID();
    if (!/^q_[a-f0-9-]{36}$/.test(id)) throw new GameError('Mã bộ quiz không hợp lệ.');
    if (!creating) {
      const current = await this.get(owner, id);
      if (!Number.isInteger(input.version) || input.version !== current.version) throw new GameError('Quiz đã được sửa ở một tab khác. Bản đang soạn được giữ lại; hãy mở bản mới hoặc lưu thành bản sao.', 409, 'VERSION_CONFLICT');
    }
    const origin = creating && input.originKey ? text(input.originKey, 150, 'Nguồn nhập') : null;
    if (origin) {
      const previous = await this.statement('SELECT id FROM quizzes WHERE owner_id=? AND origin_key=?', owner, origin).first();
      if (previous) return this.get(owner, previous.id, true);
    }
    const statements = [creating ? this.statement(`INSERT OR IGNORE INTO quizzes
      (id,owner_id,title,description,category,status,version,writer,origin_key,created_at,updated_at)
      SELECT ?,?,?,?,?,?,1,?,?,?,? WHERE (SELECT COUNT(*) FROM quizzes WHERE owner_id=?)<500`,
      id, owner, quiz.title, quiz.description, quiz.category, quiz.status, writer, origin, now, now, owner)
      : this.statement(`UPDATE quizzes SET title=?,description=?,category=?,status=?,version=version+1,writer=?,updated_at=?
        WHERE id=? AND owner_id=? AND version=? AND deleted_at IS NULL`, quiz.title, quiz.description, quiz.category, quiz.status, writer, now, id, owner, input.version)];
    // Every child write is gated by this operation's successful CAS inside one transaction.
    statements.push(this.statement('DELETE FROM quiz_questions WHERE quiz_id=? AND EXISTS(SELECT 1 FROM quizzes WHERE id=? AND owner_id=? AND writer=?)', id, id, owner, writer));
    quiz.questions.forEach((question, position) => statements.push(this.statement(`INSERT INTO quiz_questions(quiz_id,position,payload)
      SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM quizzes WHERE id=? AND owner_id=? AND writer=?)`, id, position, JSON.stringify(question), id, owner, writer)));
    const result = await this.db.batch(statements);
    if (!result[0].meta.changes) {
      if (origin) {
        const previous = await this.statement('SELECT id FROM quizzes WHERE owner_id=? AND origin_key=?', owner, origin).first();
        if (previous) return this.get(owner, previous.id, true);
      }
      throw new GameError(creating ? 'Chưa tạo được quiz (mã đã tồn tại hoặc thư viện đủ 500 bộ). Hãy tải lại thư viện trước khi thử lại.' : 'Quiz vừa được thay đổi ở nơi khác. Hãy tải bản mới hoặc lưu thành bản sao.', 409, 'VERSION_CONFLICT');
    }
    return this.get(owner, id);
  }
  async trash(owner, id, version, restore = false) {
    if (!Number.isInteger(version) || version < 1) throw new GameError('Phiên bản quiz không hợp lệ.');
    await this.get(owner, id, true);
    const result = await this.statement(`UPDATE quizzes SET deleted_at=?,version=version+1,updated_at=?
      WHERE id=? AND owner_id=? AND version=? AND deleted_at IS ${restore ? 'NOT NULL' : 'NULL'}`, restore ? null : this.now(), this.now(), id, owner, version).run();
    if (!result.meta.changes) throw new GameError('Quiz đã thay đổi. Hãy tải lại thư viện.', 409, 'VERSION_CONFLICT');
    return this.get(owner, id, true);
  }
  async playable(owner, id) {
    const quiz = await this.get(owner, id);
    if (quiz.status !== 'ready') throw new GameError('Quiz còn là bản nháp. Hoàn thiện và đánh dấu sẵn sàng trước khi chơi.', 409, 'QUIZ_DRAFT');
    return quiz;
  }
}

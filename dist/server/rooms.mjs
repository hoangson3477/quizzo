// The same game rules run locally and in the hosted Worker. Clients never submit scores.
export class GameError extends Error {
  constructor(message, status = 400, code = 'INVALID_REQUEST') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const fail = (message, status = 400, code) => { throw new GameError(message, status, code); };
const clean = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const token = () => Array.from(crypto.getRandomValues(new Uint8Array(24)), b => b.toString(16).padStart(2, '0')).join('');
const TTL = 4 * 60 * 60 * 1000;
const nameKey = name => name.normalize('NFKC').toLocaleLowerCase('vi-VN');

export function validateSettings(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('Cài đặt phòng không hợp lệ.');
  for (const key of ['shuffleQuestions', 'shuffleAnswers', 'speedBonus']) {
    if (input[key] !== undefined && typeof input[key] !== 'boolean') fail('Cài đặt phòng cần giá trị bật hoặc tắt.');
  }
  return { shuffleQuestions: input.shuffleQuestions ?? false, shuffleAnswers: input.shuffleAnswers ?? false, speedBonus: input.speedBonus ?? true };
}

function shuffled(items) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const limit = Math.floor(0x100000000 / (i + 1)) * (i + 1);
    let random;
    do { random = crypto.getRandomValues(new Uint32Array(1))[0]; } while (random >= limit);
    const j = random % (i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function prepareQuiz(source, settings) {
  const quiz = structuredClone(source);
  if (settings.shuffleQuestions) quiz.questions = shuffled(quiz.questions);
  if (settings.shuffleAnswers) {
    quiz.questions = quiz.questions.map(question => {
      const order = shuffled([0, 1, 2, 3]);
      return { ...question, answers: order.map(i => question.answers[i]), correct: order.indexOf(question.correct) };
    });
  }
  return quiz;
}

export function validateQuiz(input) {
  if (!input || !Array.isArray(input.questions) || input.questions.length < 1 || input.questions.length > 30) {
    fail('Bộ quiz cần có từ 1 đến 30 câu hỏi.');
  }
  const title = clean(input.title, 80);
  if (!title) fail('Hãy đặt tên cho bộ quiz.');
  return {
    id: clean(input.id, 80) || 'custom', title,
    emoji: clean(input.emoji, 12) || '✨',
    questions: input.questions.map((question, index) => {
      const text = clean(question.text, 240);
      const answers = Array.isArray(question.answers) ? question.answers.map(a => clean(a, 120)) : [];
      const duration = Number(question.duration ?? 20);
      if (!text || answers.length !== 4 || answers.some(a => !a) || !Number.isInteger(question.correct) || question.correct < 0 || question.correct > 3) {
        fail(`Câu ${index + 1}: cần nội dung, bốn đáp án và một đáp án đúng.`);
      }
      if (!Number.isInteger(duration) || duration < 5 || duration > 120) fail(`Câu ${index + 1}: thời gian phải từ 5 đến 120 giây.`);
      let image = clean(question.image, 1200);
      if (image) {
        try {
          const url = new URL(image);
          if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error();
        } catch { fail(`Câu ${index + 1}: ảnh phải là địa chỉ http hoặc https hợp lệ.`); }
      }
      return { text, answers, correct: question.correct, duration, image, explanation: clean(question.explanation, 300) };
    })
  };
}

function advanceClock(room, now) {
  if (room.status !== 'closed' && now >= room.expiresAt) {
    room.status = 'closed';
    room.closeReason = 'Phòng đã hết thời gian hoạt động (4 giờ).';
    return true;
  }
  let changed = false;
  if (room.status === 'countdown' && now >= room.startsAt) {
    room.status = 'question';
    changed = true;
  }
  if (room.status === 'question' && now >= room.deadline) {
    room.status = 'reveal';
    changed = true;
  }
  return changed;
}

function ranking(room, now) {
  return Object.values(room.players)
    .map(player => {
      const pending = room.status === 'question' ? room.answers[room.questionIndex]?.[player.id] : null;
      return {
        ...player,
        score: player.score - (pending?.points || 0),
        correct: player.correct - (pending && pending.choice === room.quiz.questions[room.questionIndex].correct ? 1 : 0)
      };
    })
    .sort((a, b) => b.score - a.score || a.joinedAt - b.joinedAt || a.id.localeCompare(b.id))
    .map((p, index) => ({
      id: p.id, name: p.name, score: p.score, correct: p.correct, rank: index + 1,
      online: !p.left && now - p.lastSeen < 12000,
      answered: !!room.answers[room.questionIndex]?.[p.id], left: !!p.left
    }));
}

function view(room, auth, now) {
  const isHost = auth === room.hostToken;
  const player = isHost ? null : Object.values(room.players).find(p => p.token === auth);
  if (!isHost && !player) fail('Phiên tham gia không còn hợp lệ. Hãy nhập lại mã phòng.', 401, 'INVALID_SESSION');
  const players = ranking(room, now);
  const current = room.quiz.questions[room.questionIndex];
  const revealed = ['reveal', 'leaderboard', 'finished'].includes(room.status);
  const answers = room.answers[room.questionIndex] || {};
  const ownAnswer = player ? answers[player.id] : null;
  const result = {
    pin: room.pin, role: isHost ? 'host' : 'player', status: room.status,
    title: room.quiz.title, emoji: room.quiz.emoji, total: room.quiz.questions.length,
    questionIndex: room.questionIndex, startsAt: room.startsAt, deadline: room.deadline,
    serverNow: now, players, answeredCount: Object.keys(answers).length,
    playerCount: players.filter(p => !p.left).length,
    me: player ? players.find(p => p.id === player.id) : null,
    revision: room.version, closeReason: room.closeReason || '',
    settings: room.settings || validateSettings(),
    question: null, myAnswer: ownAnswer ? { choice: ownAnswer.choice } : null
  };
  if (current && ['question', 'reveal', 'leaderboard', 'finished'].includes(room.status)) {
    result.question = { text: current.text, answers: current.answers, image: current.image, duration: current.duration };
    if (revealed) {
      result.question.correct = current.correct;
      result.question.explanation = current.explanation;
      result.distribution = [0, 1, 2, 3].map(choice => Object.values(answers).filter(a => a.choice === choice).length);
      if (ownAnswer) result.myAnswer = { ...ownAnswer, correct: ownAnswer.choice === current.correct };
    }
  }
  if (room.status === 'finished') {
    result.review = room.quiz.questions.map((question, i) => ({
      text: question.text, correctAnswer: question.answers[question.correct], explanation: question.explanation,
      choice: player ? room.answers[i]?.[player.id]?.choice ?? null : null,
      correct: player ? room.answers[i]?.[player.id]?.choice === question.correct : null
    }));
    result.gameId = room.gameId;
    result.quizId = room.quiz.id;
  }
  return result;
}

export class RoomService {
  constructor(repository, catalog = [], now = Date.now) {
    this.repository = repository;
    this.catalog = catalog;
    this.now = now;
  }

  async create(input) {
    const quiz = validateQuiz(input.quizId ? this.catalog.find(q => q.id === input.quizId) : input.quiz);
    const settings = validateSettings(input.settings);
    for (let attempt = 0; attempt < 20; attempt++) {
      const random = crypto.getRandomValues(new Uint32Array(1))[0];
      const pin = String(100000 + random % 900000);
      const now = this.now();
      const room = {
        pin, quiz: prepareQuiz(quiz, settings), sourceQuiz: quiz, settings, hostToken: token(), version: 0, status: 'lobby', gameId: token(),
        createdAt: now, expiresAt: now + TTL, questionIndex: -1,
        startsAt: null, deadline: null, players: {}, answers: {}
      };
      if (await this.repository.insert(room)) return { session: { pin, token: room.hostToken, role: 'host' }, room: view(room, room.hostToken, now) };
    }
    fail('Chưa tạo được mã phòng. Hãy thử lại.', 503);
  }

  // Optimistic locking also protects simultaneous requests from different Worker instances.
  async mutate(pin, operation) {
    if (!/^\d{6}$/.test(pin)) fail('Mã PIN phải có 6 chữ số.');
    for (let attempt = 0; attempt < 64; attempt++) {
      const room = await this.repository.get(pin);
      if (!room) fail('Không tìm thấy phòng. Kiểm tra mã PIN nhé.', 404, 'ROOM_NOT_FOUND');
      const now = this.now();
      const changedByClock = advanceClock(room, now);
      const outcome = operation(room, now) || {};
      if (!changedByClock && !outcome.changed) return { room, now, value: outcome.value };
      const expected = room.version;
      room.version++;
      if (await this.repository.replace(room, expected)) return { room, now, value: outcome.value };
    }
    fail('Phòng đang bận cập nhật. Hãy thử lại.', 409, 'RETRY');
  }

  async join(pin, name) {
    name = clean(name, 22);
    if (!name) fail('Hãy nhập biệt danh của bạn.');
    const playerToken = token(), id = token();
    const result = await this.mutate(pin, (room, now) => {
      if (room.status !== 'lobby') fail('Phòng đã bắt đầu hoặc đã đóng. Hãy chờ một trận mới.', 409);
      if (Object.keys(room.players).length >= 50) fail('Phòng đã đủ 50 người chơi.', 409);
      if (Object.values(room.players).some(p => nameKey(p.name) === nameKey(name))) fail('Biệt danh này đã có người dùng. Chọn tên khác nhé.', 409, 'NAME_TAKEN');
      room.players[id] = { id, token: playerToken, name, score: 0, correct: 0, joinedAt: now, lastSeen: now, left: false };
      return { changed: true };
    });
    return { session: { pin, token: playerToken, role: 'player' }, room: view(result.room, playerToken, result.now) };
  }

  async get(pin, auth) {
    const result = await this.mutate(pin, (room, now) => {
      view(room, auth, now); // Authenticate before a heartbeat is allowed to modify state.
      const player = Object.values(room.players).find(p => p.token === auth);
      if (player && !player.left && now - player.lastSeen > 4000) {
        player.lastSeen = now;
        return { changed: true };
      }
    });
    return view(result.room, auth, result.now);
  }

  async act(pin, auth, input) {
    const result = await this.mutate(pin, (room, now) => {
      const isHost = auth === room.hostToken;
      const player = Object.values(room.players).find(p => p.token === auth);
      if (!isHost && !player) fail('Phiên tham gia không hợp lệ.', 401, 'INVALID_SESSION');
      if (input.action === 'leave') {
        if (isHost) { room.status = 'closed'; room.closeReason = 'Người dẫn trò đã đóng phòng.'; }
        else if (room.status === 'lobby') delete room.players[player.id];
        else {
          player.left = true; player.lastSeen = 0;
          // A departing player must not keep everyone else waiting for the timer.
          if (room.status === 'question' && Object.values(room.players).every(p => p.left || room.answers[room.questionIndex]?.[p.id])) {
            room.status = 'reveal';
          }
        }
        return { changed: true };
      }
      if (room.status === 'closed') fail(room.closeReason || 'Phòng đã đóng.', 410, 'ROOM_CLOSED');
      if (input.action === 'resume') {
        if (player) { player.left = false; player.lastSeen = now; }
        return { changed: !!player };
      }
      if (input.action === 'answer') {
        if (!player || player.left) fail('Chỉ người chơi trong phòng mới được trả lời.', 403);
        // Include the question index to reject delayed requests from the previous question.
        if (room.status !== 'question' || input.questionIndex !== room.questionIndex || now >= room.deadline) {
          fail('Câu hỏi này đã kết thúc hoặc chưa bắt đầu.', 409, 'QUESTION_ENDED');
        }
        if (!Number.isInteger(input.choice) || input.choice < 0 || input.choice > 3) fail('Đáp án không hợp lệ.');
        const answers = room.answers[room.questionIndex] ||= {};
        if (answers[player.id]) return { changed: false }; // Retrying the same submission never scores twice.
        const question = room.quiz.questions[room.questionIndex];
        const correct = input.choice === question.correct;
        const points = correct ? (room.settings?.speedBonus === false ? 1000 : Math.round(500 + 500 * Math.max(0, room.deadline - now) / (question.duration * 1000))) : 0;
        answers[player.id] = { choice: input.choice, points, receivedAt: now };
        player.score += points;
        player.correct += correct ? 1 : 0;
        player.lastSeen = now;
        if (Object.values(room.players).every(p => p.left || answers[p.id])) room.status = 'reveal';
        return { changed: true };
      }
      if (!isHost) fail('Chỉ người dẫn trò mới được điều khiển trận đấu.', 403);
      if (input.action === 'kick') {
        if (room.status !== 'lobby') fail('Chỉ có thể bỏ người chơi khi đang ở phòng chờ.', 409);
        delete room.players[input.playerId];
        return { changed: true };
      }
      if (input.action === 'rematch') {
        if (room.status !== 'finished') fail('Hãy hoàn thành trận hiện tại trước.', 409);
        room.quiz = prepareQuiz(room.sourceQuiz || room.quiz, room.settings || validateSettings());
        room.status = 'lobby'; room.gameId = token(); room.questionIndex = -1;
        room.answers = {}; room.startsAt = null; room.deadline = null;
        for (const p of Object.values(room.players)) {
          if (p.left) delete room.players[p.id];
          else { p.score = 0; p.correct = 0; }
        }
        return { changed: true };
      }
      if (input.expectedStatus !== room.status || input.questionIndex !== room.questionIndex) {
        fail('Trạng thái phòng vừa thay đổi. Màn hình sẽ cập nhật ngay.', 409, 'STATE_CHANGED');
      }
      if (input.action === 'start' && room.status === 'lobby') {
        if (!Object.values(room.players).some(p => !p.left && now - p.lastSeen < 12000)) fail('Cần ít nhất một người chơi đang kết nối.', 409);
        this.startQuestion(room, 0, now);
      } else if (input.action === 'reveal' && room.status === 'question') {
        room.status = 'reveal';
      } else if (input.action === 'next' && room.status === 'reveal') {
        room.status = 'leaderboard';
      } else if (input.action === 'next' && room.status === 'leaderboard') {
        if (room.questionIndex === room.quiz.questions.length - 1) room.status = 'finished';
        else this.startQuestion(room, room.questionIndex + 1, now);
      } else fail('Không thể thực hiện thao tác ở bước này.', 409);
      return { changed: true };
    });
    // A player leaving the lobby has been removed, so no authenticated room view remains.
    if (input.action === 'leave') return { left: true };
    return view(result.room, auth, result.now);
  }

  startQuestion(room, index, now) {
    room.questionIndex = index;
    room.status = 'countdown';
    room.startsAt = now + 3000;
    room.deadline = room.startsAt + room.quiz.questions[index].duration * 1000;
  }
}

import { typeOf, isGraded, normalizeText, normalizeQuestion, submission, isCorrect, answerLabel, publicQuestion } from './question-types.mjs';
// The same game rules run locally and in the hosted Worker. Clients never submit scores.
import { GameError } from './errors.mjs';
export { GameError } from './errors.mjs';
import { isArcade, arcadeClock, arcadeView, arcadeAction, initializeArcadePlayer } from './arcade.mjs';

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
  const mode=input.mode??'classic',gameDuration=input.gameDuration??180;
  if(!['classic','treasure','fishing','race','cipher'].includes(mode))fail('Chế độ chơi không hợp lệ.');
  if(!Number.isInteger(gameDuration)||gameDuration<30||gameDuration>900)fail('Thời lượng trò chơi từ 30 đến 900 giây.');
  return { shuffleQuestions: input.shuffleQuestions ?? false, shuffleAnswers: input.shuffleAnswers ?? false, speedBonus: input.speedBonus ?? true,mode,gameDuration };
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
  quiz.questions=quiz.questions.map(question=>{
    const type=typeOf(question);
    if(type==='puzzle'){
      const order=shuffled(question.answers.map((_,i)=>i));return {...question,answers:order.map(i=>question.answers[i]),correctOrder:question.correctOrder.map(i=>order.indexOf(i))};
    }
    if(!settings.shuffleAnswers||!['single','multiple','poll'].includes(type))return question;
    const order=shuffled(question.answers.map((_,i)=>i));
    return {...question,answers:order.map(i=>question.answers[i]),...(type==='multiple'?{correctAnswers:question.correctAnswers.map(i=>order.indexOf(i)).sort((a,b)=>a-b)}:type==='poll'?{}:{correct:order.indexOf(question.correct)})};
  });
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
      try { return normalizeQuestion(question); } catch(error) { fail(`Câu ${index+1}: ${error.message}`); }
    })
  };
}

function advanceClock(room, now) {
  if (room.status !== 'closed' && now >= room.expiresAt) {
    room.status = 'closed';
    room.closeReason = 'Phòng đã hết thời gian hoạt động (4 giờ).';
    return true;
  }
  if(isArcade(room))return arcadeClock(room,now);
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
        correct: player.correct - (isCorrect(room.quiz.questions[room.questionIndex],pending) ? 1 : 0)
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
  if(isArcade(room))return arcadeView(room,auth,now);
  const players = ranking(room, now);
  const current = room.quiz.questions[room.questionIndex];
  const revealed = ['reveal', 'leaderboard', 'finished'].includes(room.status);
  const answers = room.answers[room.questionIndex] || {};
  const ownAnswer = player ? answers[player.id] : null;
  const result = {
    pin: room.pin, role: isHost ? 'host' : 'player', status: room.status,
    title: room.quiz.title, emoji: room.quiz.emoji, total: room.quiz.questions.length, scoredTotal:room.quiz.questions.filter(isGraded).length,
    questionIndex: room.questionIndex, startsAt: room.startsAt, deadline: room.deadline,
    serverNow: now, players, answeredCount: Object.keys(answers).length,
    playerCount: players.filter(p => !p.left).length,
    me: player ? players.find(p => p.id === player.id) : null,
    revision: room.version, closeReason: room.closeReason || '',
    settings: room.settings || validateSettings(),
    question: null, myAnswer: ownAnswer ? Object.fromEntries(Object.entries(ownAnswer).filter(([k])=>!['points','receivedAt'].includes(k))) : null
  };
  if (current && ['question', 'reveal', 'leaderboard', 'finished'].includes(room.status)) {
    result.question=publicQuestion(current,revealed);
    if (revealed) {
      if(typeOf(current)==='word_cloud'){
        const words=new Map();for(const a of Object.values(answers)){const k=normalizeText(a.textAnswer);const old=words.get(k);if(old)old.count++;else words.set(k,{text:a.textAnswer,count:1});}
        result.activityResults={words:[...words.values()].sort((a,b)=>b.count-a.count||a.text.localeCompare(b.text,'vi'))};
      }
      result.distribution = current.answers.map((_,choice) => Object.values(answers).filter(a => a.choice === choice || a.choices?.includes(choice)).length);
      if (ownAnswer) result.myAnswer = { ...ownAnswer, correct: isGraded(current)?isCorrect(current,ownAnswer):null };
    }
  }
  if (room.status === 'finished') {
    result.review = room.quiz.questions.map((question, i) => ({
      text: question.text, correctAnswer: answerLabel(question), explanation: question.explanation,
      choice: player ? room.answers[i]?.[player.id]?.choice ?? null : null,
      graded:isGraded(question), correct: player&&isGraded(question) ? isCorrect(question,room.answers[i]?.[player.id]) : null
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

  async create(input,teacher={}) {
    const quiz = validateQuiz(input.quizId ? this.catalog.find(q => q.id === input.quizId) : input.quiz);
    const settings = validateSettings(input.settings);
    for (let attempt = 0; attempt < 20; attempt++) {
      const random = crypto.getRandomValues(new Uint32Array(1))[0];
      const pin = String(100000 + random % 900000);
      if(settings.mode!=='classic'&&!quiz.questions.some(isGraded))fail('Chế độ này cần ít nhất một câu hỏi có chấm điểm.');
      const now = this.now();
      const room = {
        pin, quiz: prepareQuiz(quiz, settings), sourceQuiz: quiz, settings, hostToken: token(), version: 0, status: 'lobby', gameId: token(),
        teacherOwner:teacher.owner||null,teacherClassId:teacher.classId||null,roster:teacher.roster||null,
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

  async join(pin, name, studentCode) {
    name = clean(name, 22);
    if (!name) fail('Hãy nhập biệt danh của bạn.');
    const playerToken = token(), id = token();
    const result = await this.mutate(pin, (room, now) => {
      let student=null;
      if(room.roster){student=room.roster.find(s=>s.code===String(studentCode||'').trim().toUpperCase());if(!student)fail('Nhập mã học sinh do giáo viên cung cấp.',403);if(Object.values(room.players).some(p=>p.studentId===student.id))fail('Học sinh này đã tham gia. Hãy mở lại tab cũ.',409);name=student.name;}
      if (room.status !== 'lobby') fail('Phòng đã bắt đầu hoặc đã đóng. Hãy chờ một trận mới.', 409);
      if (Object.keys(room.players).length >= 50) fail('Phòng đã đủ 50 người chơi.', 409);
      if (Object.values(room.players).some(p => nameKey(p.name) === nameKey(name))) fail('Biệt danh này đã có người dùng. Chọn tên khác nhé.', 409, 'NAME_TAKEN');
      room.players[id] = { id, studentId:student?.id||null, token: playerToken, name, score: 0, correct: 0, joinedAt: now, lastSeen: now, left: false };
      if(isArcade(room))initializeArcadePlayer(room,room.players[id]);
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
          if (!isArcade(room) && room.status === 'question' && Object.values(room.players).every(p => p.left || room.answers[room.questionIndex]?.[p.id])) {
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
      if(isArcade(room))return arcadeAction(room,player,isHost,input,now);
      if (input.action === 'answer') {
        if (!player || player.left) fail('Chỉ người chơi trong phòng mới được trả lời.', 403);
        // Include the question index to reject delayed requests from the previous question.
        if (room.status !== 'question' || input.questionIndex !== room.questionIndex || now >= room.deadline) {
          fail('Câu hỏi này đã kết thúc hoặc chưa bắt đầu.', 409, 'QUESTION_ENDED');
        }
        const question = room.quiz.questions[room.questionIndex];
        let answer;try { answer=submission(question,input); } catch(error) { fail(error.message); }
        const answers = room.answers[room.questionIndex] ||= {};
        if (answers[player.id]) return { changed: false }; // Retrying the same submission never scores twice.
        const correct = isCorrect(question,answer);
        const points = correct ? (room.settings?.speedBonus === false ? 1000 : Math.round(500 + 500 * Math.max(0, room.deadline - now) / (question.duration * 1000))) : 0;
        answers[player.id] = { ...answer, points, receivedAt: now };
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

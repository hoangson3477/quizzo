import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { RoomService, validateQuiz } from '../server/rooms.mjs';
import { SqliteRoomRepository } from '../server/repository.mjs';
import { handleApi } from '../server/api.mjs';

const sample = {
  id: 'test', title: 'Kiểm thử trận đấu', emoji: '🧪',
  questions: [
    { text: '2 + 2 = ?', answers: ['3', '4', '5', '6'], correct: 1, duration: 5, explanation: 'Hai cộng hai bằng bốn.' },
    { text: '3 + 3 = ?', answers: ['3', '4', '5', '6'], correct: 3, duration: 10, explanation: 'Ba cộng ba bằng sáu.' }
  ]
};

function setup() {
  let now = Date.now();
  const db = new DatabaseSync(':memory:');
  const repository = new SqliteRoomRepository(db);
  return { db, repository, service: new RoomService(repository, [sample], () => now), tick: ms => { now += ms; } };
}

async function populated(context, count = 2) {
  const host = await context.service.create({ quizId: 'test' });
  const players = [];
  for (let index = 0; index < count; index++) players.push(await context.service.join(host.session.pin, 'Người chơi ' + index));
  return { host, players, pin: host.session.pin };
}

async function act(context, session, action, extra = {}) {
  const state = await context.service.get(session.pin, session.token);
  return context.service.act(session.pin, session.token, { action, expectedStatus: state.status, questionIndex: state.questionIndex, ...extra });
}

test('complete two-question match: host controls phases, scores come from server', async () => {
  const context = setup();
  const { host, players, pin } = await populated(context);
  const hostSession = host.session;
  assert.equal((await act(context, hostSession, 'start')).status, 'countdown');
  context.tick(3000);
  let state = await context.service.get(pin, players[0].session.token);
  assert.equal(state.status, 'question');
  assert.equal(state.question.correct, undefined);
  assert.equal(state.question.explanation, undefined);
  context.tick(1000);
  state = await act(context, players[0].session, 'answer', { choice: 1, score: 999999 });
  assert.equal(state.myAnswer.points, undefined, 'Do not reveal correctness through a score before reveal');
  assert.equal(state.me.score, 0);
  state = await act(context, players[1].session, 'answer', { choice: 0 });
  assert.equal(state.status, 'reveal');
  assert.equal(state.question.correct, 1);
  assert.equal(state.players[0].score, 900, 'Scoring uses the server clock, not user-supplied score');
  assert.deepEqual(state.distribution, [1, 1, 0, 0]);
  assert.equal((await act(context, hostSession, 'next')).status, 'leaderboard');
  assert.equal((await act(context, hostSession, 'next')).status, 'countdown');
  context.tick(3000);
  await act(context, players[0].session, 'answer', { choice: 3 });
  await act(context, players[1].session, 'answer', { choice: 3 });
  await act(context, hostSession, 'next');
  state = await act(context, hostSession, 'next');
  assert.equal(state.status, 'finished');
  assert.equal(state.players[0].score, 1900);
  assert.equal(state.players[0].correct, 2);
  assert.equal(state.review.length, 2);
  const playerResult = await context.service.get(pin, players[0].session.token);
  assert.equal(playerResult.review[0].correct, true);
  const gameId = playerResult.gameId;
  state = await act(context, hostSession, 'rematch');
  assert.equal(state.status, 'lobby');
  assert.equal(state.players[0].score, 0);
  assert.notEqual((await context.repository.get(pin)).gameId, gameId);
  context.db.close();
});

test('reject unauthorized control, missing auth, early answers, old-question answers and invalid choices', async () => {
  const context = setup();
  const { host, players, pin } = await populated(context);
  await assert.rejects(context.service.get(pin, ''), { status: 401 });
  await assert.rejects(act(context, players[0].session, 'start'), { status: 403 });
  await act(context, host.session, 'start');
  await assert.rejects(act(context, players[0].session, 'answer', { choice: 1 }), { code: 'QUESTION_ENDED' });
  context.tick(3000);
  await assert.rejects(act(context, players[0].session, 'answer', { choice: -1 }), { status: 400 });
  await assert.rejects(act(context, players[0].session, 'answer', { choice: 1, questionIndex: 9 }), { code: 'QUESTION_ENDED' });
  await assert.rejects(act(context, host.session, 'answer', { choice: 1 }), { status: 403 });
  context.db.close();
});

test('repeated answers are idempotent and simultaneous writes do not lose scores', async () => {
  const context = setup();
  const { host, players, pin } = await populated(context, 3);
  await act(context, host.session, 'start'); context.tick(3000);
  const body = { action: 'answer', questionIndex: 0, choice: 1 };
  await Promise.all([
    context.service.act(pin, players[0].session.token, body),
    context.service.act(pin, players[0].session.token, body),
    context.service.act(pin, players[1].session.token, body)
  ]);
  let stored = await context.repository.get(pin);
  assert.equal(Object.values(stored.players).reduce((sum, player) => sum + player.score, 0), 2000);
  assert.equal(Object.keys(stored.answers[0]).length, 2);
  await context.service.act(pin, players[2].session.token, body);
  assert.equal((await context.service.get(pin, host.session.token)).status, 'reveal');
  stored = await context.repository.get(pin);
  assert.equal(Object.values(stored.players).reduce((sum, player) => sum + player.score, 0), 3000);
  context.db.close();
});

test('server deadline rejects late answers even when the client claims an earlier time', async () => {
  const context = setup();
  const { host, players, pin } = await populated(context);
  await act(context, host.session, 'start'); context.tick(8000);
  await assert.rejects(context.service.act(pin, players[0].session.token, {
    action: 'answer', questionIndex: 0, choice: 1, receivedAt: 0
  }), { code: 'QUESTION_ENDED' });
  const state = await context.service.get(pin, host.session.token);
  assert.equal(state.status, 'reveal');
  assert.equal(state.answeredCount, 0);
  assert.equal(state.players[0].score, 0);
  context.db.close();
});

test('duplicate host clicks cannot skip phases', async () => {
  const context = setup();
  const { host, pin } = await populated(context);
  const body = { action: 'start', expectedStatus: 'lobby', questionIndex: -1 };
  const outcomes = await Promise.allSettled([
    context.service.act(pin, host.session.token, body), context.service.act(pin, host.session.token, body)
  ]);
  assert.equal(outcomes.filter(outcome => outcome.status === 'fulfilled').length, 1);
  assert.equal((await context.service.get(pin, host.session.token)).questionIndex, 0);
  context.db.close();
});

test('same token restores a session across service restart and late joining is blocked', async () => {
  const context = setup();
  const { host, players, pin } = await populated(context);
  await act(context, host.session, 'start');
  const restarted = new RoomService(context.repository, [sample], () => Date.now());
  assert.equal((await restarted.get(pin, host.session.token)).role, 'host');
  assert.equal((await restarted.get(pin, players[0].session.token)).me.name, 'Người chơi 0');
  await assert.rejects(context.service.join(pin, 'Người đến muộn'), { status: 409 });
  context.db.close();
});

test('unique names, room capacity, kick and player removal in lobby', async () => {
  const context = setup();
  const { host, players, pin } = await populated(context, 1);
  await assert.rejects(context.service.join(pin, '  NGƯỜI CHƠI 0  '), { code: 'NAME_TAKEN' });
  const id = players[0].room.me.id;
  await act(context, host.session, 'kick', { playerId: id });
  await assert.rejects(context.service.get(pin, players[0].session.token), { status: 401 });
  await Promise.all(Array.from({ length: 50 }, (_, index) => context.service.join(pin, 'Tên ' + index)));
  await assert.rejects(context.service.join(pin, 'Người thứ 51'), { status: 409 });
  assert.equal((await context.service.get(pin, host.session.token)).players.length, 50);
  context.db.close();
});

test('host closes the room for everyone; expiry and invalid PIN are handled', async () => {
  const context = setup();
  const { host, players, pin } = await populated(context);
  await act(context, host.session, 'leave');
  assert.equal((await context.service.get(pin, players[0].session.token)).status, 'closed');
  const second = await context.service.create({ quizId: 'test' });
  context.tick(4 * 60 * 60 * 1000 + 1);
  assert.equal((await context.service.get(second.session.pin, second.session.token)).status, 'closed');
  await assert.rejects(context.service.get('abc', 'bad'), { status: 400 });
  await assert.rejects(context.service.get('000000', 'bad'), { status: 404 });
  context.db.close();
});

test('departing last unanswered player reveals results without waiting for the deadline', async () => {
  const context = setup();
  try {
    const { host, players, pin } = await populated(context);
    await act(context, host.session, 'start');
    context.tick(3000);
    await act(context, players[0].session, 'answer', { choice: 1 });
    assert.equal((await context.service.get(pin, host.session.token)).status, 'question');
    await act(context, players[1].session, 'leave');
    const result = await context.service.get(pin, host.session.token);
    assert.equal(result.status, 'reveal');
    assert.equal(result.players.find(p => p.id === players[0].room.me.id).score, 1000);
  } finally { context.db.close(); }
});

test('rematch frees departed players and their nicknames while preserving remaining players', async () => {
  const context = setup();
  try {
    const { host, players, pin } = await populated(context);
    await act(context, host.session, 'start');
    context.tick(3000);
    await act(context, players[1].session, 'leave');
    await act(context, players[0].session, 'answer', { choice: 1 });
    await act(context, host.session, 'next');
    await act(context, host.session, 'next');
    context.tick(3000);
    await act(context, players[0].session, 'answer', { choice: 3 });
    await act(context, host.session, 'next');
    await act(context, host.session, 'next');
    const nextMatch = await act(context, host.session, 'rematch');
    assert.equal(nextMatch.status, 'lobby');
    assert.equal(nextMatch.players.length, 1);
    assert.equal(nextMatch.players[0].score, 0);
    assert.equal(nextMatch.players[0].correct, 0);
    const rejoined = await context.service.join(pin, 'Người chơi 1');
    assert.equal(rejoined.room.players.length, 2);
    await assert.rejects(context.service.get(pin, players[1].session.token), { status: 401 });
  } finally { context.db.close(); }
});

test('quiz validation covers duration, image URL, missing answers and limits', () => {
  assert.equal(validateQuiz(sample).questions[0].duration, 5);
  assert.throws(() => validateQuiz({ ...sample, questions: [] }), /1 đến 30/);
  assert.throws(() => validateQuiz({ ...sample, questions: [{ ...sample.questions[0], duration: 0 }] }), /thời gian/);
  assert.throws(() => validateQuiz({ ...sample, questions: [{ ...sample.questions[0], image: 'javascript:alert(1)' }] }), /ảnh/);
  assert.throws(() => validateQuiz({ ...sample, questions: [{ ...sample.questions[0], answers: ['a'] }] }), /bốn đáp án/);
});

test('API enforces auth and origin, returns metadata without answers, rejects malformed input', async () => {
  const context = setup();
  const request = (path, body, extra = {}) => new Request('http://localhost' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...extra },
    body: body === undefined ? undefined : body
  });
  const call = req => handleApi(req, context.service, [sample]);
  let response = await call(request('/api/quizzes'));
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json())[0].questions, [{}, {}]);
  response = await call(request('/api/rooms', JSON.stringify({ quizId: 'test' }), { Origin: 'http://other-site' }));
  assert.equal(response.status, 403);
  response = await call(request('/api/rooms', '{broken'));
  assert.equal(response.status, 400);
  response = await call(request('/api/rooms', JSON.stringify({ quizId: 'test' })));
  assert.equal(response.status, 201);
  const created = await response.json();
  assert.equal((await call(request('/api/rooms/' + created.session.pin))).status, 401);
  assert.equal((await call(request('/api/quizzes/missing/practice'))).status, 404);
  context.db.close();
});

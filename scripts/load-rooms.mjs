import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { performance } from 'node:perf_hooks';
import { RoomService } from '../server/rooms.mjs';
import { SqliteRoomRepository } from '../server/repository.mjs';
import { handleApi } from '../server/api.mjs';

// Isolated database and direct HTTP Request/Response handlers: no live user rooms are touched.
const quiz = { id: 'load', title: 'Load test', questions: [{ text: '1 + 1?', answers: ['1', '2', '3', '4'], correct: 1, duration: 20 }] };
console.log('Local API handler + in-memory SQLite. Excludes network, polling delay, browser rendering and hosted D1.');
for (const count of [10, 25, 50]) {
  const db = new DatabaseSync(':memory:');
  let now = Date.now();
  const service = new RoomService(new SqliteRoomRepository(db), [quiz], () => now);
  const times = [];
  async function request(path, body, auth) {
    const started = performance.now();
    const response = await handleApi(new Request('http://quizzo.test' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: 'Bearer ' + auth } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body)
    }), service, [quiz]);
    times.push(performance.now() - started);
    const data = await response.json();
    assert.ok(response.ok, JSON.stringify(data));
    return data;
  }
  try {
    const host = await request('/api/rooms', { quizId: quiz.id });
    const base = '/api/rooms/' + host.session.pin;
    const players = await Promise.all(Array.from({ length: count }, (_, i) => request(base + '/join', { name: 'Player ' + i })));
    await request(base + '/actions', { action: 'start', expectedStatus: 'lobby', questionIndex: -1 }, host.session.token);
    now += 3000;
    for (let cycle = 0; cycle < 3; cycle++) await Promise.all([host, ...players].map(p => request(base, undefined, p.session.token)));
    const submitted = await Promise.all(players.map(p => request(base + '/actions', { action: 'answer', questionIndex: 0, choice: 1 }, p.session.token)));
    assert.equal(submitted.length, count);
    const final = await request(base, undefined, host.session.token);
    assert.equal(final.status, 'reveal');
    assert.equal(final.answeredCount, count);
    assert.ok(final.players.every(p => p.score === 1000 && p.correct === 1));
    times.sort((a, b) => a - b);
    console.log(JSON.stringify({ players: count, requests: times.length, failures: 0, p95HandlerMs: +times[Math.ceil(times.length * .95) - 1].toFixed(2), maxHandlerMs: +times.at(-1).toFixed(2), confirmedAnswers: final.answeredCount }));
  } finally { db.close(); }
}

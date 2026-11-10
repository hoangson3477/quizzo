import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../dist/server/index.js';

const db = new DatabaseSync(':memory:');
db.exec(readFileSync(new URL('../drizzle/0000_quizzo_rooms.sql', import.meta.url), 'utf8'));
// Match D1's prepared-statement interface against a real SQLite engine.
const DB = {
  prepare(sql) {
    const statement = db.prepare(sql);
    return { bind(...values) { return {
      async first() { return statement.get(...values) || null; },
      async run() { return { meta: { changes: statement.run(...values).changes } }; }
    }; } };
  }
};
const request = (path, body, token) => new Request('https://quizzo.test' + path, {
  method: body ? 'POST' : 'GET',
  headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
  body: body ? JSON.stringify(body) : undefined
});
let response = await worker.fetch(request('/'), { DB });
assert.equal(response.status, 200);
assert.ok((await response.text()).includes('/js/rooms.js'));
response = await worker.fetch(request('/js/rooms.js'), { DB });
assert.ok(response.headers.get('Content-Type').includes('javascript'));
response = await worker.fetch(request('/vendor/qrcode.js'), { DB });
assert.equal(response.status, 200);
assert.ok((await response.text()).includes('QR Code Generator'));
response = await worker.fetch(request('/js/presentation.js'), { DB });
assert.equal(response.status, 200);
response = await worker.fetch(request('/api/rooms', { quizId: 'space', settings: { shuffleQuestions: true, shuffleAnswers: true, speedBonus: false } }), { DB });
assert.equal(response.status, 201);
const host = await response.json();
assert.equal(host.room.settings.speedBonus, false);
response = await worker.fetch(request(`/api/rooms/${host.session.pin}/join`, { name: 'Kiểm tra Worker' }), { DB });
assert.equal(response.status, 200);
const player = await response.json();
response = await worker.fetch(request(`/api/rooms/${host.session.pin}/actions`, {
  action: 'start', expectedStatus: 'lobby', questionIndex: -1
}, host.session.token), { DB });
assert.equal((await response.json()).status, 'countdown');
response = await worker.fetch(request(`/api/rooms/${host.session.pin}`, undefined, player.session.token), { DB });
assert.equal((await response.json()).status, 'countdown');
response = await worker.fetch(request(`/api/rooms/${host.session.pin}`, undefined, 'wrong-token'), { DB });
assert.equal(response.status, 401);
db.close();
console.log('Worker smoke check passed: assets, migration, D1, create/join/start/auth.');

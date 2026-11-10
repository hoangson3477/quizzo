import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../dist/server/index.js';
import { sqliteAdapter } from '../server/sqlite-adapter.mjs';

const db = new DatabaseSync(':memory:');
db.exec(readFileSync(new URL('../drizzle/0000_quizzo_rooms.sql', import.meta.url), 'utf8'));
db.exec(readFileSync(new URL('../drizzle/0001_accounts_library.sql', import.meta.url), 'utf8'));
// Match D1's prepared-statement interface against a real SQLite engine.
const DB = sqliteAdapter(db);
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
response = await worker.fetch(request('/api/auth/register', { username:'worker_test', displayName:'Worker Test', password:'worker-test-password-2026' }), { DB });
assert.equal(response.status, 201);
const cookie=response.headers.get('set-cookie').split(';')[0];
const ownedRequest=(path,body)=>new Request('https://quizzo.test'+path,{method:body?'POST':'GET',headers:{Cookie:cookie,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
response=await worker.fetch(ownedRequest('/api/library',{title:'Worker saved quiz',status:'ready',questions:[{text:'One?',answers:['a','b','c','d'],correct:0,duration:10}]}),{DB});
assert.equal(response.status,201);
const stored=await response.json();
response=await worker.fetch(ownedRequest('/api/library/'+stored.id),{DB});
assert.equal((await response.json()).questions[0].text,'One?');
response=await worker.fetch(ownedRequest('/api/rooms',{libraryQuizId:stored.id}),{DB});
assert.equal(response.status,201);
db.close();
console.log('Worker smoke check passed: assets, migration, D1, create/join/start/auth.');

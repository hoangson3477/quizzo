import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

function frontend() {
  const nodes = new Map(), storage = new Map();
  let now = Date.now();
  class TestDate extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  const node = () => ({ innerHTML: '', textContent: '', value: '', style: {}, classList: { add() {}, remove() {}, toggle() {} }, focus() {}, append() {}, setAttribute() {}, querySelector() { return node(); }, querySelectorAll() { return []; } });
  const context = {
    console, crypto, URL, location: new URL('http://localhost:4173/'), window: {}, Date: TestDate, Math, JSON, Number, String, Array, Set, Intl,
    document: { querySelector(selector) { if (!nodes.has(selector)) nodes.set(selector, node()); return nodes.get(selector); }, querySelectorAll() { return []; }, addEventListener() {}, createElement: node, body: node() },
    localStorage: { getItem: key => storage.get(key) || null, setItem: (key, value) => storage.set(key, value) },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    setTimeout() {}, clearTimeout() {}, setInterval() {}, clearInterval() {}, matchMedia: () => ({ matches: true })
  };
  vm.createContext(context);
  vm.runInContext(readFileSync(new URL('../public/vendor/qrcode.js', import.meta.url), 'utf8'), context);
  for (const name of ['utils', 'state', 'library', 'dashboard', 'solo', 'editor', 'presentation', 'rooms']) vm.runInContext(readFileSync(new URL(`../public/js/${name}.js`, import.meta.url), 'utf8'), context);
  const run = source => vm.runInContext(source, context);
  run(`custom = [{id:'local',title:'Quiz local',emoji:'🧪',questions:[{text:'2+2?',answers:['4','5','6','7'],correct:0,duration:5}]}]`);
  return { nodes, storage, run, tick: milliseconds => { now += milliseconds; } };
}

test('solo scoring, custom duration, repeated submissions and one-time history', async () => {
  const { run, nodes, storage } = frontend();
  await run("startGame('local')");
  assert.equal(run('game.duration'), 5000);
  run('answer(0);answer(0)');
  assert.equal(run('game.correct'), 1);
  assert.equal(run('game.score'), 1000);
  run('finish();finish()');
  assert.equal(JSON.parse(storage.get('quizzo-history')).length, 1);
  assert.ok(nodes.get('#app').innerHTML.includes('Bạn là bậc thầy'));
});

test('solo rejects late clicks even when browser interval has not fired', async () => {
  const { run, tick } = frontend();
  await run("startGame('local')");
  tick(5000);
  run('answer(0)');
  assert.equal(run('game.score'), 0);
  assert.equal(run('game.answers[0].index'), -1);
});

test('dashboard escaping prevents stored quiz content being interpreted as markup', () => {
  const { run } = frontend();
  const html = run("card({...custom[0],title:'<img src=x onerror=alert(1)>',theme:'custom',label:'TEST',avatar:'✨'})");
  assert.ok(html.includes('&lt;img'));
  assert.ok(!html.includes('<img src=x'));
});

test('room QR follows selected LAN address and keeps selection across live updates', () => {
  const { run } = frontend();
  run("room={pin:'123456',role:'host'};networkAddresses=['http://192.168.1.5:4173','http://10.0.0.5:4173']");
  assert.equal(run('roomShareUrl()'), 'http://192.168.1.5:4173/?pin=123456');
  const first = run('roomQr(roomShareUrl())');
  assert.ok(first.includes('<svg'));
  run("selectedRoomBase=networkAddresses[1]");
  assert.equal(run('roomShareUrl()'), 'http://10.0.0.5:4173/?pin=123456');
  assert.notEqual(run('roomQr(roomShareUrl())'), first);
  assert.equal(run('cachedQrUrl'), 'http://10.0.0.5:4173/?pin=123456');
  run('clearLive()');
  assert.equal(run('selectedRoomBase'), '');
});

test('phase audio runs once per transition and countdown tick, not per heartbeat', () => {
  const { run } = frontend();
  run("let notes=[];playLiveTone=(...args)=>notes.push(args);room={role:'host'};liveRoom={pin:'123456',startsAt:100,status:'countdown'}");
  run('countdownAudio(3);countdownAudio(3);countdownAudio(2)');
  assert.equal(run('notes.length'), 2);
  run("liveRoom.status='reveal';updatePhaseAudio();updatePhaseAudio()");
  assert.equal(run('notes.length'), 4);
});

test('room controls distinguish pending answers and server acknowledgement', () => {
  const { run, nodes } = frontend();
  run(`room={pin:'123456',role:'player'};liveRoom={status:'question',pin:'123456',startsAt:100,title:'Test',emoji:'✨',players:[],questionIndex:0,total:1,question:{text:'Test?',answers:['A','B','C','D'],duration:20},myAnswer:null,me:{name:'Bạn'},answeredCount:0,playerCount:1,deadline:Date.now()+20000};pendingChoice=0;renderLive(true)`);
  assert.ok(nodes.get('#app').innerHTML.includes('Đang gửi đáp án'));
  assert.ok(!nodes.get('#app').innerHTML.includes('Máy chủ đã nhận đáp án'));
  run('liveRoom.myAnswer={choice:0};pendingChoice=null;renderLive(true)');
  assert.ok(nodes.get('#app').innerHTML.includes('Máy chủ đã nhận đáp án'));
});

test('lost answer response is reconciled by polling without resubmitting an answer', async () => {
  const { run, nodes } = frontend();
  run(`room={pin:'123456',role:'player',token:'test'};liveRoom={revision:1,status:'question',pin:'123456',startsAt:100,title:'Test',emoji:'✨',players:[],questionIndex:0,total:1,question:{text:'Test?',answers:['A','B','C','D'],duration:20},myAnswer:null,me:{name:'Bạn'},answeredCount:0,playerCount:1,deadline:Date.now()+20000};let submissions=0;api=async()=>{submissions++;const error=new Error('Mất kết nối');error.network=true;throw error}`);
  await run("liveAction('answer',{choice:0})");
  assert.equal(run('connectionLost'), true);
  assert.equal(run('pendingChoice'), null);
  assert.ok(!nodes.get('#app').innerHTML.includes('Máy chủ đã nhận đáp án'));
  run("api=async()=>({...liveRoom,revision:2,serverNow:Date.now(),myAnswer:{choice:0}})");
  await run('pollLive(liveGeneration)');
  assert.equal(run('connectionLost'), false);
  assert.equal(run('submissions'), 1);
  assert.ok(nodes.get('#app').innerHTML.includes('Máy chủ đã nhận đáp án'));
});

test('unavailable audio gracefully remains muted', async () => {
  const { run, nodes } = frontend();
  await run('toggleLiveSound()');
  assert.equal(run('sound'), false);
  assert.ok(nodes.get('#toast').textContent.includes('Chưa bật được âm thanh'));
});

test('management library filters draft, ready and trash without rendering user HTML',()=>{
  const {run}=frontend();
  run(`custom=[{id:'one',title:'<img src=x>',desc:'<script>x</script>',category:'Toán học',status:'ready',version:1,questionCount:1,questions:[{}],updatedAt:1,createdAt:1,deletedAt:null},{id:'two',title:'Draft',desc:'',category:'Của bạn',status:'draft',version:1,questions:[],updatedAt:2,createdAt:2,deletedAt:null},{id:'three',title:'Trash',desc:'',category:'Của bạn',status:'ready',version:1,questions:[],updatedAt:3,createdAt:3,deletedAt:3}];libraryFilter='all'`);
  const html=run('libraryCards()');assert.ok(html.includes('&lt;img'));assert.ok(!html.includes('<script>'));assert.ok(html.includes('Draft'));assert.ok(!html.includes('<h3>Trash</h3>'));
  run("libraryFilter='trash'");assert.ok(run('libraryCards()').includes('<h3>Trash</h3>'));
  run("libraryFilter='ready'");assert.ok(!run('libraryCards()').includes('<h3>Draft</h3>'));
});

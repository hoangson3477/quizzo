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
  const node = () => ({ innerHTML: '', textContent: '', value: '', style: {}, classList: { add() {}, remove() {}, toggle() {} }, focus() {}, append() {}, querySelector() { return node(); }, querySelectorAll() { return []; } });
  const context = {
    console, crypto, Date: TestDate, Math, JSON, Number, String, Array, Set, Intl,
    document: { querySelector(selector) { if (!nodes.has(selector)) nodes.set(selector, node()); return nodes.get(selector); }, querySelectorAll() { return []; }, addEventListener() {}, createElement: node, body: node() },
    localStorage: { getItem: key => storage.get(key) || null, setItem: (key, value) => storage.set(key, value) },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    setTimeout() {}, clearTimeout() {}, setInterval() {}, clearInterval() {}, matchMedia: () => ({ matches: true })
  };
  vm.createContext(context);
  for (const name of ['utils', 'state', 'dashboard', 'solo', 'editor']) vm.runInContext(readFileSync(new URL(`../public/js/${name}.js`, import.meta.url), 'utf8'), context);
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

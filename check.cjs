const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const nodes=new Map(),storage=new Map(),intervals=new Map();let seq=0;
function node(){return {innerHTML:'',textContent:'',value:'',style:{},classList:{add(){},remove(){},toggle(){}},focus(){},scrollIntoView(){},querySelector(){return node()},querySelectorAll(){return []},append(){}}}
const sandbox={console,crypto:require('node:crypto').webcrypto,Intl,Date,Math,JSON,Number,String,Array,Set,document:{querySelector(s){if(!nodes.has(s))nodes.set(s,node());return nodes.get(s)},querySelectorAll(){return []},addEventListener(){},createElement:node,body:node()},localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},sessionStorage:{getItem:()=>null,setItem(){}},setTimeout(){},clearInterval:id=>intervals.delete(id),setInterval:f=>{intervals.set(++seq,f);return seq},matchMedia:()=>({matches:true})};
vm.createContext(sandbox);vm.runInContext(fs.readFileSync(__dirname+'/dist/app.js','utf8'),sandbox);
function run(code){return vm.runInContext(code,sandbox)}
assert.ok(nodes.get('#app').innerHTML.includes('Hôm nay, mình chơi gì?'));
assert.ok(nodes.get('#quiz-grid').innerHTML.includes('Vũ trụ có gì thú vị?'));
run("search='không tồn tại';renderCards()");assert.ok(nodes.get('#quiz-grid').innerHTML.includes('Chưa tìm thấy'));
run("startGame('space');answer(1)");assert.equal(run('game.correct'),1);assert.ok(run('game.score')>=990);run('answer(1)');assert.equal(run('game.correct'),1,'Cannot score same question twice');
run("while(game.index<game.quiz.questions.length-1){game.index++;showQuestion();answer(game.quiz.questions[game.index].correct)}finish()");assert.equal(run('history[0].correct'),6);assert.equal(JSON.parse(storage.get('quizzo-history'))[0].total,6);assert.ok(nodes.get('#app').innerHTML.includes('Bạn là bậc thầy'));
run("startGame('math');answer(-1)");assert.equal(run('game.score'),0);assert.equal(run('game.answers[0].index'),-1);
assert.equal(run("esc('<script>')"),'&lt;script&gt;');
assert.equal(run('all().every(x=>x.questions.every(q=>q.answers.length===4&&q.correct>=0&&q.correct<4))'),true);
run("host('space')");assert.match(run('room.pin'),/^\d{6}$/);assert.equal(JSON.parse(storage.get('quizzo-room-'+run('room.pin'))).status,'waiting');run('leave()');
console.log('Passed: home, search, scoring, double-answer prevention, full game, history, timeout, escaping, question integrity, local room.');

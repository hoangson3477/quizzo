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
    console, performance, requestAnimationFrame() {}, crypto, URL, location: new URL('http://localhost:4173/'), window: { addEventListener() {} }, Date: TestDate, Math, JSON, Number, String, Array, Set, Intl,
    document: { querySelector(selector) { if (!nodes.has(selector)) nodes.set(selector, node()); return nodes.get(selector); }, querySelectorAll() { return []; }, addEventListener() {}, createElement: node, body: node() },
    localStorage: { getItem: key => storage.get(key) || null, setItem: (key, value) => storage.set(key, value) },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    setTimeout() {}, clearTimeout() {}, setInterval() {}, clearInterval() {}, matchMedia: () => ({ matches: true })
  };
  vm.createContext(context);
  vm.runInContext(readFileSync(new URL('../public/vendor/qrcode.js', import.meta.url), 'utf8'), context);
  for (const name of ['utils', 'i18n/vi', 'state', 'question-types', 'advanced-questions', 'question-ui', 'arcade-ui', 'library', 'dashboard', 'solo', 'editor', 'presentation', 'rooms', 'teacher', 'notebook-chat', 'learning-tools', 'documents','personal-study']) vm.runInContext(readFileSync(new URL(`../public/js/${name}.js`, import.meta.url), 'utf8'), context);
  const run = source => vm.runInContext(source, context);
  run(`custom = [{id:'local',title:'Quiz local',emoji:'🧪',questions:[{text:'2+2?',answers:['4','5','6','7'],correct:0,duration:5}]}]`);
  return { nodes, storage, run, tick: milliseconds => { now += milliseconds; } };
}

test('solo opinions and slides do not inflate correctness; advanced controls render and score typed submissions',async()=>{
 const {run,nodes}=frontend();
 run(`custom=[{id:'activities',title:'Activities',questions:[{type:'slide',text:'Intro',body:'Hello',answers:[],duration:30},{type:'poll',text:'Vote',answers:['A','B'],duration:30},{type:'word_cloud',text:'Word',answers:[],duration:30},{type:'puzzle',text:'Order',answers:['A','B'],correctOrder:[0,1],duration:30},{type:'slider',text:'Number',answers:[],min:0,max:100,step:5,target:50,tolerance:5,duration:30},{type:'pin',text:'Point',answers:[],image:'https://example.com/map.png',target:{x:.5,y:.5,radius:.1},duration:30}]}]`);
 await run("startGame('activities')");run('answerSoloSubmission({ack:true})');assert.equal(run('game.correct'),0);assert.match(nodes.get('#feedback').innerHTML,/Không chấm điểm/);
 run("game.index=1;showQuestion();answer(0);game.index=2;showQuestion();answerSoloSubmission({textAnswer:'Tò mò'});game.index=3;showQuestion();answerSoloSubmission({order:[0,1]});game.index=4;showQuestion();answerSoloSubmission({value:55});game.index=5;showQuestion();answerSoloSubmission({x:.5,y:.5});finish()");
 assert.equal(run('game.correct'),3);assert.equal(run('game.scoredTotal'),3);assert.ok(nodes.get('#app').innerHTML.includes('3/3'));assert.ok(!nodes.get('#app').innerHTML.includes('NaN'));
});

test('arcade puzzle moves only during an unanswered personal question',()=>{
 const {run,nodes}=frontend();
 run(`room={role:'player'};liveRoom={settings:{mode:'treasure'},status:'arcade',question:{type:'puzzle',text:'Order',answers:['A','B'],duration:30},myAnswer:null,arcade:{phase:'question'}};prepareAnswerDraft('puzzle');answerDraft.order=[1,0];reorderPuzzleAnswer(0,1)`);
 assert.equal(run('JSON.stringify(answerDraft.order)'),'[0,1]');assert.match(nodes.get('#answer-controls').outerHTML,/puzzle-controls/);
 run(`liveRoom.arcade.phase='reward';reorderPuzzleAnswer(0,1)`);assert.equal(run('JSON.stringify(answerDraft.order)'),'[0,1]');
 run(`liveRoom.arcade.phase='question';liveRoom.myAnswer={order:[0,1]};reorderPuzzleAnswer(0,1)`);assert.equal(run('JSON.stringify(answerDraft.order)'),'[0,1]');
});

test('arcade renderer keeps per-player question state, hides reward contents and displays mode-specific units',()=>{
 const {run,nodes}=frontend();
 run(`room={pin:'123456',role:'player'};liveRoom={settings:{mode:'cipher',gameDuration:180},status:'arcade',pin:'123456',startsAt:100,deadline:Date.now()+10000,serverNow:Date.now(),title:'Game',emoji:'💻',questionIndex:1,total:1,question:{type:'single',text:'A?',answers:['A','B'],duration:20},myAnswer:null,players:[{id:'me',name:'QA',score:20,correct:1,rank:1,attempts:1,streak:1,online:true}],me:{id:'me',name:'QA',score:20,correct:1,rank:1,attempts:1,streak:1,online:true},arcade:{phase:'reward',round:1,turnNonce:'abc',feedback:{correct:true,text:'Ready'},rewardChoices:['ORBIT','NOVA','PIXEL']}};renderLive(true)`);
 const html=nodes.get('#app').innerHTML;assert.match(html,/ORBIT/);assert.match(html,/Kho mã ảo/);assert.ok(!html.includes('winning'));assert.match(html,/20/);
 run("liveRoom.arcade.phase='feedback';liveRoom.arcade.feedback={correct:true,text:'Mã chưa đúng.'};renderLive(true)");
 const reward = nodes.get('#app').innerHTML;
 assert.match(reward, /Kết quả câu hỏi<\/p><h2>Chính xác!/);
 assert.match(reward, /Kết quả mở khóa<\/h3><p>Mã chưa đúng\./);
 assert.match(reward, /class="arcade-next"/);
 run("liveRoom.arcade.feedback={correct:false,text:'Đáp án sai'};renderLive(true)");
 const wrong = nodes.get('#app').innerHTML;
 assert.match(wrong, /<h2>Chưa đúng<\/h2>/);
 assert.doesNotMatch(wrong, /Kết quả mở khóa|Chính xác!/);
 run("liveRoom.status='finished';liveRoom.gameId='arcade-qa';liveRoom.quizId='local';renderLive(true);renderLive(true)");assert.equal(run('history.length'),1);assert.equal(run('history[0].mode'),'arcade');
});

test('solo plays true/false, exact multi-select and normalized typed answers using the shared scoring rules',async()=>{
  const {run}=frontend();
  run(`custom=[{id:'mixed',title:'Mixed',questions:[{type:'true_false',text:'True?',answers:['Đúng','Sai'],correct:0,duration:20},{type:'multiple',text:'Even?',answers:['1','2','3','4'],correctAnswers:[1,3],duration:20},{type:'short_answer',text:'Capital?',answers:[],acceptedAnswers:['Hà Nội'],duration:20}]}]`);
  await run("startGame('mixed')");run('answer(0)');assert.equal(run('game.correct'),1);
  run('game.index=1;showQuestion();toggleAnswerChoice(1)');assert.equal(run('game.selected'),null);
  run('toggleAnswerChoice(3);answerSoloSubmission({choices:answerDraft.choices})');assert.equal(run('game.correct'),2);
  run("game.index=2;showQuestion();answerSoloSubmission({textAnswer:'  HÀ   NỘI  '})");assert.equal(run('game.correct'),3);assert.equal(run('game.score'),3000);
});

test('live typed answer text and multi-select choices survive player updates without revealing accepted answers',()=>{
  const {run,nodes}=frontend();
  run(`room={pin:'123456',role:'player'};liveRoom={status:'question',pin:'123456',startsAt:100,title:'Test',emoji:'✨',players:[],questionIndex:0,total:1,question:{type:'short_answer',text:'Capital?',answers:[],duration:20},myAnswer:null,me:{name:'Bạn'},answeredCount:0,playerCount:2,deadline:Date.now()+20000};renderLive(true)`);
  run("document.activeElement={id:'typed-answer',value:'Hà <Nội>',selectionStart:4,selectionEnd:4};liveRoom.answeredCount=1;renderLive(true)");
  assert.equal(run('answerDraft.text'),'Hà <Nội>');assert.match(nodes.get('#app').innerHTML,/Hà &lt;Nội&gt;/);
  assert.doesNotMatch(nodes.get('#app').innerHTML,/acceptedAnswers/);
  run("document.activeElement=null;liveRoom.question={type:'multiple',text:'Even?',answers:['1','2','3','4'],duration:20};answerDraft.choices=[1,3];renderLive(true);liveRoom.answeredCount=0;renderLive(true)");
  assert.equal(run('answerDraft.choices.join()'),'1,3');assert.match(nodes.get('#app').innerHTML,/Gửi 2 đáp án/);
});

test('JSON v2 imports mixed question types and v1 still opens as a new single-choice draft',async()=>{
  const {run}=frontend();run("currentUser={id:'qa',username:'qa'}");
  await run(`importQuizFile({size:500,text:async()=>JSON.stringify({format:'quizzo',version:2,quiz:{title:'Typed',questions:[{type:'short_answer',text:'Capital?',acceptedAnswers:['Hà Nội']}]}})})`);
  assert.equal(run('draft.questions[0].type'),'short_answer');assert.equal(run('draft.serverStored'),false);
  await run(`importQuizFile({size:500,text:async()=>JSON.stringify({format:'quizzo',version:1,quiz:{title:'Old',questions:[{text:'A?',answers:['A','B','C','D'],correct:0}]}})})`);
  assert.equal(run('draft.questions[0].type'),'single');assert.equal(run('draft.questions[0].answers.length'),4);
});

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


test('teacher pages escape names, preserve Free games and prevent spreadsheet formula injection',()=>{
 const {run,nodes}=frontend();run(`currentUser={id:'teacher',email:'teacher@example.invalid',displayName:'Teacher'};teacherOwner='teacher';teacherState={plan:'free',version:0,workspace:{classes:[{id:'c',name:'<img src=x onerror=alert(1)>',students:[]}],folders:[]},limits:{classes:1},assignments:[],orders:[],aiUsage:{generate:0,analyze:0,limit:3},admin:false};page='teacher';render()`);
 assert.ok(nodes.get('#app').innerHTML.includes('&lt;img'));assert.ok(!nodes.get('#app').innerHTML.includes('<img src=x'));assert.match(run('teacherBilling()'),/50 người/);assert.match(run('teacherBilling()'),/59.000/);
 assert.match(run('teacherBilling()'),/Đăng ký Pro không kích hoạt AI/);assert.match(run('teacherAI()'),/disabled/);
 assert.ok(run(`teacherCSVCell('=HYPERLINK("bad")')`).charCodeAt(1)===39);assert.ok(run(`teacherCSVCell('  =1+1')`).includes("'  =1+1"));
 run("teacherClassDialog('c')");assert.ok(!nodes.get('#modal-root').innerHTML.includes('<img src=x'));
 run(`teacherReportDialog({title:'Report <img src=x onerror=alert(1)>',mode:'race',questions:[{text:'Question <img src=x>',graded:true,correct:0,attempts:0},{text:'Poll',graded:false,correct:0,attempts:2}],players:[{name:'Student <img src=x>',correct:0,attempts:0,accuracy:null,gameScore:10}],detailed:false},'room')`);
 const report=nodes.get('#modal-root').innerHTML;assert.ok(!report.includes('<img src=x'));assert.equal(report.split('Report &lt;img').length-1,1);assert.match(report,/Chưa trả lời/);assert.match(report,/Không chấm điểm/);assert.match(report,/Chưa có dữ liệu/);assert.ok(!report.includes('NaN'));assert.match(report,/10 <span>m/);
});

test('bank QR matches the published VietQR vector and encodes exact order details without external images',()=>{
 const {run,nodes}=frontend();
 // Official response example: https://www.vietqr.io/danh-sach-api/link-tao-ma-nhanh/api-tao-ma-qr
 assert.equal(run(`teacherVietQR({bankBin:'970415',account:'113366668888',amount:79000,reference:'Ung Ho Quy Vac Xin'})`),'00020101021238560010A0000007270126000697041501121133666688880208QRIBFTTA53037045405790005802VN62220818Ung Ho Quy Vac Xin63043ACF');
 const data=run(`teacherVietQR({bankBin:'970436',account:'1906690134',amount:59000,reference:'QZ8BEE85CD3C8E'})`);
 const fields=value=>{const result={};for(let i=0;i<value.length;){const id=value.slice(i,i+2),length=Number(value.slice(i+2,i+4));assert.ok(Number.isInteger(length)&&length>0&&i+4+length<=value.length);result[id]=value.slice(i+4,i+4+length);i+=4+length;}return result;};
 const root=fields(data),recipient=fields(fields(root['38'])['01']);assert.equal(recipient['00'],'970436');assert.equal(recipient['01'],'1906690134');assert.equal(root['54'],'59000');assert.equal(fields(root['62'])['08'],'QZ8BEE85CD3C8E');assert.equal(root['53'],'704');
 assert.notEqual(data,run(`teacherVietQR({bankBin:'970436',account:'1906690134',amount:599000,reference:'QZSECONDORDER'})`));
 for(const input of [{amount:-1},{amount:59000.5},{account:'<bad>'},{reference:'<img>'},{bankBin:'unknown'}])assert.throws(()=>run(`teacherVietQR(${JSON.stringify({bankBin:'970436',account:'1906690134',amount:59000,reference:'QZORDER',...input})})`));
 run(`teacherState={bank:{bank:'Vietcombank',account:'1906690134',holder:'LE THAI HOANG SON'}};teacherOrder({reference:'QZ8BEE85CD3C8E',amount:59000,status:'pending'})`);
 let html=nodes.get('#modal-root').innerHTML;assert.match(html,/Mã QR chuyển khoản/);assert.match(html,/<svg/);assert.ok(!html.includes('https://'));assert.match(html,/59.000đ/);
 run(`teacherOrder({reference:'QZ8BEE85CD3C8E',amount:59000,status:'approved'})`);assert.ok(!nodes.get('#modal-root').innerHTML.includes('class="bank-qr-image"'));
 run(`teacherOrder({reference:'<img src=x>',amount:59000,status:'pending'})`);html=nodes.get('#modal-root').innerHTML;assert.ok(!html.includes('<img src=x>'));assert.match(html,/Chưa hiển thị được QR/);
});

test('homework controls send canonical answers and never submit client-calculated scores',async()=>{
 const {run,nodes}=frontend();run(`homeworkState={active:true,id:'homework',student:'Learner',code:'CODE',questions:[{type:'single',text:'2+2?',answers:['4','5'],duration:30}],answers:[]};game={quiz:{questions:homeworkState.questions},index:0,selected:null};let sentHomework=null;accountApi=async(path,body)=>{sentHomework=body;return {result:{correct:1,total:1,accuracy:100,score:1000,review:[]}}};`);
 await run('homeworkAnswer(0)');assert.equal(run('sentHomework.answers[0].choice'),0);assert.equal(run('sentHomework.score'),undefined);assert.equal(run('homeworkState.active'),false);assert.ok(nodes.get('#app').innerHTML.includes('1/1'));
});

test('AI review displays escaped evidence and keeps a teacher-selected answer in the draft backup',()=>{
 const {run,nodes}=frontend();
 run("currentUser={id:'teacher',username:'Teacher'}; draft={id:'draft',questions:[{...emptyQuestion(),text:'Choose',answers:['a','b','c','d'],correct:2,sourceQuote:'A < B'}]};renderEditor()");
 const markup=run('modalRoot.innerHTML');
 assert.match(markup,/A &lt; B/);
 assert.match(markup,/name="review-answer" value="2" checked/);
 run("document.querySelector('input[name=\"review-answer\"]:checked').value='1';collectDraft();backupDraft()");
 assert.equal(run("read(draftKey('draft'),null).questions[0].correct"),1);
});

test('question bank filters by tag and question text and excludes ordinary shared quizzes',()=>{
 const {run}=frontend();
 run("studioCollection={items:[{id:'1',bankTags:'Sinh · 10',quiz:{questions:[{text:'Quang hợp'}]}},{id:'2',quiz:{questions:[{text:'Không hiển thị'}]}}]}");
 assert.match(run("studioBankItems('SINH')"),/Quang hợp/);
 assert.match(run("studioBankItems('quang')"),/Chèn sau câu hiện tại/);
 assert.doesNotMatch(run("studioBankItems('')"),/Không hiển thị/);
});

test('private document page renders escaped filenames and avoids showing the previous account’s data', () => {
  const { run, nodes } = frontend();
  assert.match(run('documentsPage()'), /Đăng nhập/);
  run(`authProvider = 'supabase'; currentUser = { id: 'second' }; page = 'documents';
    documentState = { owner: 'first', notebooks: [], sources: [{ name: 'PRIVATE TITLE', status: 'ready' }] };
    render();`);
  assert.doesNotMatch(nodes.get('#app').innerHTML, /PRIVATE TITLE/);
  run(`documentState = { owner: 'second', selected:'draft', notebooks: [{id:'draft',title:'<b>Sổ riêng</b>',role:'owner'}],
    sources: [{ id:'a', name: '<img src=x onerror=test>.txt', status:'failed', error:'document_requires_ocr' }] };
    render();`);
  const page = nodes.get('#app').innerHTML;
  assert.match(page, /document-upload-form/);
  assert.match(page, /&lt;img src=x onerror=test&gt;/);
  assert.match(page, /PDF cần OCR/);
  assert.doesNotMatch(page, /<img src=x onerror/);
});

test('document Q&A is available for ready sources and escapes answer text and citation metadata', () => {
  const { run } = frontend();
  run(`currentUser={id:'actor'}; notebookChat={owner:'actor',book:'book',conversations:[{id:'chat',title:'Opened'}],
    conversation:{id:'chat',title:'Opened',turns:[]}}`);
  assert.match(run("notebookChatPanel({selected:'book',sources:[{status:'pending'}]})"), /Chờ ít nhất một nguồn/);
  const form = run(`notebookChatPanel({selected:'book',sources:[
    {id:'one',name:'<b>Lecture</b>',status:'ready'}, {id:'two',name:'Draft lecture',status:'pending'}
  ]})`);
  assert.match(form, /notebook-turn-form/);
  assert.match(form, /&lt;b&gt;Lecture&lt;\/b&gt;/);
  assert.doesNotMatch(form, /Draft lecture/);
  const html = run(`formatDocumentAnswer({answer:'<img src=x> [1]',citations:[
    {sourceName:'<svg>',pageNumber:5,sectionTitle:'<b>Heading</b>',quote:'<script>quote</script>'}
  ]})`);
  assert.match(html, /Trang 5/);
  assert.match(html, /&lt;script&gt;quote&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<img|<svg|<script/);
});

test('viewer sees shared source status and private chat states without source editing controls', () => {
  const { run, nodes } = frontend();
  run(`authProvider='supabase'; currentUser={id:'viewer'}; page='documents';
    documentState={owner:'viewer',selected:'book',notebooks:[{id:'book',title:'Teacher',role:'viewer'}],
      sources:[{id:'ready',name:'Vật lý',status:'ready',mime:'text/plain'}]};
    notebookChat={owner:'viewer',book:'book',conversations:[{id:'chat',title:'Private chat'}],
      conversation:{id:'chat',title:'Private chat',turns:[
        {id:'a',question:'Scope?',status:'ready',response:{answer:'Tài liệu chưa đủ bằng chứng.',citations:[]}},
        {id:'b',question:'Older?',status:'ready',response:{answer:'Nguồn đã thay đổi.',citations:[]}},
        {id:'c',question:'Retry?',status:'failed'}
      ]}};
    render();`);
  const html = nodes.get('#app').innerHTML;
  assert.match(html, /chỉ xem nguồn/);
  assert.match(html, /Private chat/);
  assert.match(html, /chưa đủ bằng chứng/);
  assert.match(html, /Nguồn đã thay đổi/);
  assert.match(html, /document-chat-retry/);
  assert.match(html, /document-download/);
  assert.doesNotMatch(html, /document-delete|document-upload-form|document-sharing|notebook-rename-form/);
  run("notebookChat.conversation.turns.at(-1).status='pending'; render();");
  assert.match(nodes.get('#app').innerHTML, /Đang tìm trong tài liệu/);
});

test('notebook learning form, saved shelf, flashcards and citations render escaped source data',()=>{
  const {run}=frontend();
  run("currentUser={id:'student'};documentState={owner:'student',selected:'book',sources:[{id:'source',status:'ready',name:'<Source>'}]}");
  const html=run("learningPanel(documentState)");
  assert.match(html,/Công cụ học tập/);assert.match(html,/&lt;Source&gt;/);assert.doesNotMatch(html,/<Source>/);
  const result=run(`learningResult({item:{title:'Cards',kind:'flashcards',saved:true,id:'card',config:{mode:'cards'},
    material:{coverage:{used:1,total:64},items:[{front:'<Front>',back:'Back',topic:'Velocity',difficulty:'medium',
      citations:[{sourceId:'src',sourceName:'Motion',quote:'Distance < length',pageNumber:3}]}]}}})`);
  assert.match(result,/1 \/ 64/);assert.match(result,/&lt;Front&gt;/);assert.match(result,/Trang 3/);
  assert.match(result,/Distance &lt; length/);assert.doesNotMatch(result,/learning-studio/);
  assert.match(run("learningResult({list:[{title:'Học liệu cũ',kind:'quiz',id:'x',available:false}]})"),/Nguồn đã thay đổi/);
  assert.match(run("learningFields('explanation','passage')"),/name="passage"/);
  assert.match(run("learningPanel({selected:'book',sources:[]})"),/Cần ít nhất một nguồn/);
});

test('login waits for the verified session and a library error preserves a valid account', async () => {
  const {run} = frontend();
  run(`
    let notices = [], sessionUser = null, libraryStatus = 200;
    const fixtureUser = {id:'user-a',displayName:'Quizzo QA',username:'quizzo_qa'};
    toast = message => notices.push(message);
    const authForm = {dataset:{register:'false'},button:{isConnected:true},querySelector(){return this.button;}};
    const originalQuery = document.querySelector;
    document.querySelector = id => id === '#auth-form' ? authForm : originalQuery(id);
    const response = (status, data) => ({ok:status===200,status,json:async()=>data});
    const AbortSignal = {timeout(){}};
    const fetch = async path => {
      if (path === '/api/auth/login') return response(200,{user:fixtureUser});
      if (path === '/api/auth/me') return response(200,{user:sessionUser});
      if (path === '/api/auth/logout') { sessionUser = null; return response(200,{}); }
      return libraryStatus === 200 ? response(200,{quizzes:[]}) : response(libraryStatus,{error:'Library unavailable'});
    };
  `);
  await run('submitAuth()');
  assert.equal(run('currentUser'), null);
  assert.equal(run('notices.length'), 0);
  assert.match(run("$('#auth-error').textContent"), /Chưa xác nhận/);
  run('sessionUser = fixtureUser; libraryStatus = 401');
  await run('submitAuth()');
  assert.equal(run('currentUser.id'), 'user-a');
  assert.equal(run('page'), 'home');
  assert.match(run('sidebar()'), /Quizzo QA/);
  assert.match(run('sidebar()'), /data-id="library"/);
  assert.doesNotMatch(run('sidebar()'), /data-action="register"/);
  run('sessionUser = null');
  await run('refreshLibrary()');
  assert.equal(run('currentUser'), null);
  assert.doesNotMatch(run('sidebar()'), /data-id="documents"/);
  assert.match(run('sidebar()'), /Đăng nhập để lưu quiz/);
});

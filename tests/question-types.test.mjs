import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {normalizeQuestion,submission,isCorrect,answerLabel} from '../server/question-types.mjs';
import {RoomService} from '../server/rooms.mjs';
import {SqliteRoomRepository} from '../server/repository.mjs';
import {LibraryService,validateDocument} from '../server/library.mjs';
import {sqliteAdapter} from '../server/sqlite-adapter.mjs';
import {AccountService} from '../server/accounts.mjs';

const questions=[
  {text:'Chọn F',answers:['A','B','C','D','E','F'],correct:5,duration:10},
  {type:'true_false',text:'2+2=4?',correct:0,duration:10},
  {type:'multiple',text:'Số chẵn?',answers:['1','2','3','4'],correctAnswers:[1,3],duration:10},
  {type:'short_answer',text:'Thủ đô Việt Nam?',acceptedAnswers:['Hà Nội','Hanoi'],duration:10}
];
test('question variants validate ready/draft, normalize legacy, reject malformed answer keys and preserve Vietnamese accents',()=>{
  assert.equal(normalizeQuestion(questions[0]).type,'single');
  assert.deepEqual(normalizeQuestion(questions[1]).answers,['Đúng','Sai']);
  assert.equal(normalizeQuestion({...questions[3],text:'',acceptedAnswers:['']},false).text,'');
  assert.throws(()=>normalizeQuestion({...questions[3],acceptedAnswers:['Hà Nội',' hà   nội ']}),/trùng/);
  for(const q of [ {...questions[0],type:['single']},{...questions[0],correct:6},{...questions[2],correctAnswers:[1,1]},{...questions[2],correctAnswers:[1]},{...questions[3],acceptedAnswers:[]},{...questions[0],duration:5.5} ])assert.throws(()=>normalizeQuestion(q));
  assert.equal(isCorrect(questions[3],{textAnswer:'  HÀ   NỘI  '.normalize('NFD')}),true);
  assert.equal(isCorrect(questions[3],{textAnswer:'Ha Noi'}),false);
  assert.equal(isCorrect(questions[3],{textAnswer:'hanoi'}),true);
});
test('multi-select requires the exact set and rejects duplicate, empty, non-integer or extra choices',()=>{
  const q=questions[2];
  assert.equal(isCorrect(q,submission(q,{choices:[3,1]})),true);
  for(const choices of [[1],[1,2,3],[0,1,2,3]])assert.equal(isCorrect(q,submission(q,{choices})),false);
  for(const choices of [[],[1,1],[1,4],['1',3],null])assert.throws(()=>submission(q,{choices}));
  assert.throws(()=>submission(questions[3],{textAnswer:' '.repeat(10)}));
  assert.throws(()=>submission(questions[3],{textAnswer:'a'.repeat(121)}));
});
test('mixed multiplayer quiz hides all answer keys until reveal, scores once, survives repository recreation and rematches',async()=>{
  const db=new DatabaseSync(':memory:');let now=Date.now();const repo=new SqliteRoomRepository(db);
  let service=new RoomService(repo,[],()=>now);
  try{
    const host=await service.create({quiz:{title:'Mixed',questions},settings:{shuffleAnswers:true,speedBonus:false}}),pin=host.session.pin;
    const a=await service.join(pin,'A'),b=await service.join(pin,'B');
    const act=async(session,action,extra={})=>{const state=await service.get(pin,session.token);return service.act(pin,session.token,{action,questionIndex:state.questionIndex,expectedStatus:state.status,...extra});};
    await act(host.session,'start');
    for(let i=0;i<4;i++){
      now+=3000;
      const state=await service.get(pin,a.session.token);
      assert.equal(state.question.correct,undefined);assert.equal(state.question.correctAnswers,undefined);assert.equal(state.question.acceptedAnswers,undefined);assert.equal(state.question.correctLabel,undefined);
      if(i===3)assert.deepEqual(state.question.answers,[]);
      const stored=(await repo.get(pin)).quiz.questions[i];
      const payload=i===3?{textAnswer:' hà   NỘI '}:i===2?{choices:[...stored.correctAnswers].reverse()}:{choice:stored.correct};
      const first=await act(a.session,'answer',payload);assert.equal(first.me.score,i*1000);assert.equal(first.me.correct,i);assert.equal(first.myAnswer.points,undefined);
      await act(a.session,'answer',payload);
      service=new RoomService(new SqliteRoomRepository(db),[],()=>now);
      const revealed=await act(b.session,'answer',payload);
      assert.equal(revealed.myAnswer.correct,true);assert.equal(revealed.me.score,(i+1)*1000);
      assert.equal(revealed.question.correctLabel,answerLabel(stored));
      if(i===2)assert.equal(revealed.distribution.reduce((a,b)=>a+b,0),4);
      await act(host.session,'next');const next=await act(host.session,'next');
      if(i===3){assert.equal(next.status,'finished');assert.ok(next.review.every(q=>typeof q.correctAnswer==='string'));}
    }
    assert.equal((await service.get(pin,a.session.token)).me.correct,4);
    assert.equal((await act(host.session,'rematch')).status,'lobby');
  }finally{db.close();}
});
test('typed library documents round trip all variants, drafts, trash, and version conflicts through the existing database',async()=>{
  const db=new DatabaseSync(':memory:');db.exec(readFileSync(new URL('../drizzle/0001_accounts_library.sql',import.meta.url),'utf8'));
  const adapter=sqliteAdapter(db),accounts=new AccountService(adapter),library=new LibraryService(adapter);
  try{
    const user=await accounts.register({username:'mixed',displayName:'Mixed',password:'question-types-password-123'},'test');
    const q=await library.save(user.user.id,{title:'Four kinds',status:'ready',questions});
    assert.deepEqual(q.questions,validateDocument({title:'Four kinds',status:'ready',questions}).questions);
    const updated=await library.save(user.user.id,{...q,title:'Updated'},q.id);
    await assert.rejects(library.save(user.user.id,q,q.id),{code:'VERSION_CONFLICT'});
    const trashed=await library.trash(user.user.id,q.id,updated.version);assert.ok(trashed.deletedAt);
    const restored=await library.trash(user.user.id,q.id,trashed.version,true);assert.equal(restored.questions[3].acceptedAnswers[0],'Hà Nội');
  }finally{db.close();}
});

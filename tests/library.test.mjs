import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { sqliteAdapter } from '../server/sqlite-adapter.mjs';
import { AccountService, requestSession } from '../server/accounts.mjs';
import { LibraryService } from '../server/library.mjs';
import { SqliteRoomRepository } from '../server/repository.mjs';
import { RoomService } from '../server/rooms.mjs';
import { handleApi } from '../server/api.mjs';
import { migrateLocal } from '../server/migrations.mjs';
import { fileURLToPath } from 'node:url';

const sample = { title:'Quiz cơ sở dữ liệu',desc:'Mô tả có dấu',category:'Toán học',status:'ready',questions:[{text:'2 + 2?',answers:['3','4','5','6'],correct:1,duration:10,explanation:'Bằng bốn.'}] };
const password='A-long-test-password-42';

test('local migrations initialize fresh databases and preserve existing rooms across repeated starts',async()=>{
  const root=fileURLToPath(new URL('../',import.meta.url));
  for(const existing of [false,true]){
    const db=new DatabaseSync(':memory:');
    try{
      if(existing){const repository=new SqliteRoomRepository(db);await repository.insert({pin:'123456',version:0,expiresAt:Date.now()+10000,marker:'preserve me'});}
      migrateLocal(db,root);migrateLocal(db,root);
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM local_schema_migrations').get().n,2);
      assert.ok(db.prepare("SELECT name FROM sqlite_master WHERE name='quiz_questions'").get());
      if(existing)assert.equal(JSON.parse(db.prepare('SELECT payload FROM rooms').get().payload).marker,'preserve me');
    }finally{db.close();}
  }
});
async function setup() {
  let now=Date.now();
  const db=new DatabaseSync(':memory:'); db.exec('PRAGMA foreign_keys=ON');
  db.exec(readFileSync(new URL('../drizzle/0001_accounts_library.sql',import.meta.url),'utf8'));
  const adapter=sqliteAdapter(db),accounts=new AccountService(adapter,()=>now),library=new LibraryService(adapter,()=>now);
  const alice=await accounts.register({username:'alice',displayName:'Alice',password},'one');
  const bob=await accounts.register({username:'bob',displayName:'Bob',password},'two');
  return {db,adapter,accounts,library,alice,bob,tick:ms=>now+=ms};
}

test('accounts hash passwords and sessions; independent login, logout and expiry survive service recreation',async()=>{
  const c=await setup(); try{
    const row=c.db.prepare('SELECT password_hash FROM users WHERE username=?').get('alice');
    assert.ok(!row.password_hash.includes(password)); assert.ok(row.password_hash.startsWith('pbkdf2-sha256:100000:'));
    assert.equal(c.db.prepare('SELECT token_hash FROM sessions WHERE token_hash=?').get(c.alice.token),undefined);
    await assert.rejects(c.accounts.login({username:'alice',password:'wrong'},'one'),{status:401});
    const login=await c.accounts.login({username:'ALICE',password},'one');
    assert.equal((await new AccountService(c.adapter).current(login.token)).id,c.alice.user.id);
    await c.accounts.logout(login.token); assert.equal(await c.accounts.current(login.token),null);
    assert.equal((await c.accounts.current(c.alice.token)).id,c.alice.user.id);
    c.tick(31*86400000); assert.equal(await c.accounts.current(c.alice.token),null);
  }finally{c.db.close();}
});

test('private library CRUD, drafts, trash and restore persist on server and reject other owners',async()=>{
  const c=await setup();try{
    const quiz=await c.library.save(c.alice.user.id,sample);
    assert.equal(quiz.questions[0].correct,1); assert.equal(quiz.version,1);
    assert.equal((await c.library.list(c.bob.user.id)).length,0);
    await assert.rejects(c.library.get(c.bob.user.id,quiz.id),{status:404});
    await assert.rejects(c.library.save(c.bob.user.id,{...quiz,title:'steal'},quiz.id),{status:404});
    const changed=await c.library.save(c.alice.user.id,{...quiz,title:'Tên mới'},quiz.id);
    assert.equal(changed.version,2);
    const restarted=new LibraryService(c.adapter);
    assert.equal((await restarted.get(c.alice.user.id,quiz.id)).title,'Tên mới');
    const trashed=await c.library.trash(c.alice.user.id,quiz.id,2);
    await assert.rejects(c.library.playable(c.alice.user.id,quiz.id),{status:404});
    const restored=await c.library.trash(c.alice.user.id,quiz.id,trashed.version,true);
    assert.equal(restored.deletedAt,null); assert.equal(restored.questions[0].text,'2 + 2?');
    const draft=await c.library.save(c.alice.user.id,{title:'Chưa xong',status:'draft',questions:[{text:'',answers:['','','',''],correct:0,duration:20}]});
    assert.equal(draft.status,'draft'); await assert.rejects(c.library.playable(c.alice.user.id,draft.id),{code:'QUIZ_DRAFT'});
    await assert.rejects(c.library.save(c.alice.user.id,{...draft,status:'ready'},draft.id),{status:400});
    assert.deepEqual((await c.library.list(c.alice.user.id))[0].questions,[{}]);
  }finally{c.db.close();}
});

test('concurrent saves use one atomic revision and never mix question sets',async()=>{
  const c=await setup();try{
    const original=await c.library.save(c.alice.user.id,sample);
    const left={...original,title:'Left',questions:[{...sample.questions[0],text:'Left question'}]};
    const right={...original,title:'Right',questions:[{...sample.questions[0],text:'Right question'}]};
    const results=await Promise.allSettled([c.library.save(c.alice.user.id,left,original.id),c.library.save(c.alice.user.id,right,original.id)]);
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
    assert.equal(results.find(r=>r.status==='rejected').reason.code,'VERSION_CONFLICT');
    const stored=await c.library.get(c.alice.user.id,original.id);
    assert.equal(stored.questions[0].text,stored.title+' question'); assert.equal(stored.version,2);
  }finally{c.db.close();}
});

test('library room snapshot is independent of later source edits and deletion',async()=>{
  const c=await setup();try{
    const quiz=await c.library.save(c.alice.user.id,sample);
    const rooms=new RoomService(new SqliteRoomRepository(c.db));
    const room=await rooms.create({quiz:await c.library.playable(c.alice.user.id,quiz.id)});
    const updated=await c.library.save(c.alice.user.id,{...quiz,questions:[{...quiz.questions[0],text:'Changed',correct:0}]},quiz.id);
    await c.library.trash(c.alice.user.id,quiz.id,updated.version);
    const snapshot=await new SqliteRoomRepository(c.db).get(room.session.pin);
    assert.equal(snapshot.quiz.questions[0].text,'2 + 2?'); assert.equal(snapshot.quiz.questions[0].correct,1);
  }finally{c.db.close();}
});

test('legacy transfer is idempotent; invalid input cannot damage saved content',async()=>{
  const c=await setup();try{
    const [a,b]=await Promise.all([c.library.save(c.alice.user.id,{...sample,originKey:'legacy:one'}),c.library.save(c.alice.user.id,{...sample,originKey:'legacy:one'})]);
    assert.equal(a.id,b.id); assert.equal((await c.library.list(c.alice.user.id)).length,1);
    await assert.rejects(c.library.save(c.alice.user.id,{...a,questions:[{...a.questions[0],image:'javascript:alert(1)'}]},a.id),{status:400});
    assert.equal((await c.library.get(c.alice.user.id,a.id)).version,1);
    const other=await c.library.save(c.bob.user.id,{...sample,originKey:'legacy:one'}); assert.notEqual(other.id,a.id);
  }finally{c.db.close();}
});

test('API cookie flags, auth isolation, account switching, CSRF and room creation',async()=>{
  const c=await setup();try{
    const rooms=new RoomService(new SqliteRoomRepository(c.db));
    const call=(path,body,token,headers={})=>handleApi(new Request('https://quizzo.test'+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...(token?{Cookie:'quizzo_session='+token}:{}),...headers},body:body===undefined?undefined:JSON.stringify(body)}),rooms,[],null,c);
    assert.equal((await call('/api/library')).status,401);
    const login=await call('/api/auth/login',{username:'alice',password});
    assert.equal(login.status,200);const cookie=login.headers.get('set-cookie');
    assert.ok(cookie.includes('HttpOnly'));assert.ok(cookie.includes('Secure'));assert.ok(cookie.includes('SameSite=Lax'));
    assert.equal(requestSession(new Request('https://test',{headers:{Cookie:cookie}})).length,64);
    const quiz=await (await call('/api/library',sample,c.alice.token)).json();
    assert.equal((await call('/api/library/'+quiz.id,undefined,c.bob.token)).status,404);
    assert.equal((await call('/api/library/'+quiz.id+'/trash',{version:1},c.bob.token)).status,404);
    assert.equal((await call('/api/library',{...sample},c.alice.token,{'X-Quizzo-User':c.bob.user.id})).status,409);
    assert.equal((await call('/api/library',sample,c.alice.token,{Origin:'https://evil.test'})).status,403);
    const duplicate=await (await call('/api/library/'+quiz.id+'/duplicate',{},c.alice.token)).json();
    assert.equal(duplicate.status,'draft');assert.notEqual(duplicate.id,quiz.id);
    assert.equal((await call('/api/rooms',{libraryQuizId:quiz.id},c.bob.token)).status,404);
    assert.equal((await call('/api/rooms',{libraryQuizId:quiz.id},c.alice.token)).status,201);
    assert.equal((await call('/api/rooms',{libraryQuizId:duplicate.id},c.alice.token)).status,409);
  }finally{c.db.close();}
});

test('login attempts are limited in the shared database across service instances',async()=>{
  const c=await setup();try{
    for(let i=0;i<10;i++) await assert.rejects(c.accounts.login({username:'alice',password:'wrong'},'one'),{status:401});
    await assert.rejects(new AccountService(c.adapter).login({username:'alice',password},'two'),{status:429});
    c.tick(900001);assert.equal((await c.accounts.login({username:'alice',password},'one')).user.id,c.alice.user.id);
  }finally{c.db.close();}
});

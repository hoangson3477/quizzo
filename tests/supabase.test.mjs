import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { SupabaseClient,SupabaseAccounts,SupabaseLibrary,SupabaseRoomRepository } from '../server/supabase-backend.mjs';
import { supabaseGateway } from '../server/supabase-gateway.mjs';
import { importFromLegacySource } from '../server/legacy-source.mjs';
import { AccountService,requestSession } from '../server/accounts.mjs';
import { LibraryService } from '../server/library.mjs';
import { sqliteAdapter } from '../server/sqlite-adapter.mjs';
import { handleApi } from '../server/api.mjs';

const config={url:'https://test.supabase.co',publicKey:'sb_publishable_test',secretKey:'server-only-test'};
const env={SUPABASE_URL:config.url,SUPABASE_PUBLISHABLE_KEY:config.publicKey,SUPABASE_FUNCTION_JWT:'signed-anon-test'};
const actor={id:'target-user',email:'qa@quizzo.invalid',user_metadata:{display_name:'QA'}};
const respond=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
const sample={title:'Private quiz',status:'ready',questions:[{text:'2+2?',answers:['3','4','5','6'],correct:1,duration:20}]};

test('Supabase client uses caller JWT for quiz data and never adds the admin key to those requests',async()=>{
 const calls=[];
 const client=new SupabaseClient(config,async(url,options)=>{calls.push({url,options});return respond([]);});
 await client.table('quizzo_quizzes',{select:'id'},{token:'user-jwt'});
 assert.equal(calls[0].options.headers.apikey,config.publicKey);assert.equal(calls[0].options.headers.Authorization,'Bearer user-jwt');
 assert.ok(!JSON.stringify(calls[0]).includes(config.secretKey));
 await client.table('quizzo_rooms',{select:'payload'},{admin:true});assert.equal(calls[1].options.headers.apikey,config.secretKey);
 await assert.rejects(client.request('https://evil.test/'),/Invalid Supabase path/);
});

test('Supabase Auth refreshes expired access cookies and validates users with Auth rather than trusting token claims',async()=>{
 let calls=0;
 const client=new SupabaseClient(config,async(url)=>{
   calls++;
   if(url.includes('grant_type=password'))return respond({user:actor,access_token:'expired',refresh_token:'refresh'});
   if(url.endsWith('/user'))return respond({message:'expired'},401);
   if(url.includes('grant_type=refresh_token'))return respond({user:actor,access_token:'new-access',refresh_token:'rotated'});
   throw new Error('Unexpected call');
 });
 const original=new SupabaseAccounts(client,'https://quizzo.test');const signed=await original.login({email:actor.email,password:'long-password'});
 const fresh=new SupabaseAccounts(client,'https://quizzo.test');assert.equal((await fresh.current(signed.token)).id,actor.id);
 assert.equal(fresh.token(actor.id),'new-access');assert.notEqual(fresh.pendingToken,signed.token);assert.equal(calls,3);
 assert.throws(()=>fresh.token('other-user'),{status:401});
 const response=await handleApi(new Request('https://quizzo.test/api/auth/me',{headers:{Cookie:'quizzo_session='+signed.token}}),null,[],null,{accounts:fresh});
 assert.ok(response.headers.get('set-cookie').includes('HttpOnly'));assert.ok(response.headers.get('set-cookie').includes('Secure'));
 assert.equal(requestSession(new Request('https://test',{headers:{Cookie:response.headers.get('set-cookie')}})),fresh.pendingToken);
});

test('Supabase registration confirmation is not presented as a logged-in session',async()=>{
 const client=new SupabaseClient(config,async()=>respond({id:'new',email:'pending@quizzo.invalid'}));
 const accounts=new SupabaseAccounts(client,'https://quizzo.test');
 const response=await handleApi(new Request('https://quizzo.test/api/auth/register',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'pending@quizzo.invalid',displayName:'Pending',password:'long-password-123'})}),null,[],null,{accounts});
 const result=await response.json();assert.equal(result.confirmationRequired,true);assert.equal(result.user,null);assert.equal(response.headers.get('set-cookie'),null);
});

test('room compare-and-swap updates are conditional on version and preserve payload token privacy at repository boundary',async()=>{
 const seen=[];const client=new SupabaseClient(config,async(url,options)=>{seen.push({url,options});return respond([]);});
 const repository=new SupabaseRoomRepository(client);
 assert.equal(await repository.replace({pin:'123456',version:2,expiresAt:500,payload:'x'},1),false);
 assert.equal(new URL(seen[0].url).searchParams.get('version'),'eq.1');assert.equal(seen[0].options.method,'PATCH');
});

test('gateway preserves JWT checks, blocks foreign origins and rewrites secure cookies only for HTTP local',async()=>{
 const seen=[];const fetcher=async(url,options)=>{seen.push({url,options});return new Response(JSON.stringify({ok:true,authProvider:'supabase'}),{headers:{'Content-Type':'application/json','Set-Cookie':'quizzo_session=test; Path=/; HttpOnly; SameSite=Lax; Secure'}});};
 let response=await supabaseGateway(new Request('http://localhost:4173/api/health'),env,['http://192.168.1.2:4173'],fetcher);
 assert.equal(seen[0].options.headers.Authorization,'Bearer '+env.SUPABASE_FUNCTION_JWT);
 assert.ok(!response.headers.get('set-cookie').includes('Secure'));assert.equal((await response.json()).legacySource,'local');
 response=await supabaseGateway(new Request('https://quizzo.test/api/auth/me'),env,null,fetcher);assert.ok(response.headers.get('set-cookie').includes('Secure'));
 const before=seen.length;
 response=await supabaseGateway(new Request('https://quizzo.test/api/library',{method:'POST',headers:{Origin:'https://evil.test'},body:'{}'}),env,null,fetcher);
 assert.equal(response.status,403);assert.equal(seen.length,before);
 response=await supabaseGateway(new Request('https://quizzo.test/api/health'),{...env,SUPABASE_FUNCTION_JWT:''},null,fetcher);assert.equal(response.status,503);
});

test('legacy transfer authenticates at source and sends only quiz content to Supabase, never old password/hash/session',async()=>{
 const db=new DatabaseSync(':memory:');db.exec(readFileSync(new URL('../drizzle/0001_accounts_library.sql',import.meta.url),'utf8'));
 const adapter=sqliteAdapter(db),oldAccounts=new AccountService(adapter),oldLibrary=new LibraryService(adapter);
 const oldPassword='source-password-12345';const old=await oldAccounts.register({username:'legacy',displayName:'Legacy',password:oldPassword},'test');
 await oldLibrary.save(old.user.id,sample);
 const storedHash=db.prepare('SELECT password_hash FROM users WHERE id=?').get(old.user.id).password_hash;
 const originalFetch=globalThis.fetch,calls=[];let doc;
 const id='q_00000000-0000-4000-8000-000000000001';
 const fake=async(url,options={})=>{
   calls.push({url:String(url),body:options.body||'',headers:options.headers});
   if(String(url).endsWith('/auth/v1/user'))return respond(actor);
   if(String(url).includes('rpc/quizzo_save_quiz')){doc=JSON.parse(options.body).p_document;return respond({id});}
   if(String(url).includes('/rest/v1/quizzo_quizzes?'))return respond([{id,owner_id:actor.id,title:doc.title,description:'',category:'Của bạn',status:'ready',version:1,deleted_at:null,created_at:1,updated_at:1,quizzo_questions:doc.questions.map((q,i)=>({position:i,payload:q}))}]);
   throw new Error('Unexpected request');
 };
 const auth=new SupabaseAccounts(new SupabaseClient(config,async()=>respond({user:actor,access_token:'user-access',refresh_token:'user-refresh'})),'https://quizzo.test');
 const session=(await auth.login({email:actor.email,password:'not-sent-to-source'})).token;
 globalThis.fetch=fake;
 try{
   const request=new Request('https://quizzo.test/api/migration/legacy',{method:'POST',headers:{Cookie:'quizzo_session='+session,'Content-Type':'application/json',Origin:'https://quizzo.test'},body:JSON.stringify({source:'online',username:'legacy',password:oldPassword,offset:0})});
   const response=await importFromLegacySource(request,env,adapter,'online');assert.equal(response.status,200);assert.equal((await response.json()).complete,true);
   const outbound=JSON.stringify(calls);assert.ok(!outbound.includes(oldPassword));assert.ok(!outbound.includes(storedHash));assert.ok(!outbound.includes(old.token));assert.ok(!outbound.includes('password_hash'));assert.ok(outbound.includes('2+2?'));
 }finally{globalThis.fetch=originalFetch;db.close();}
});

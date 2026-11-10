import { AccountService, requestSession, sessionCookie } from './accounts.mjs';
import { LibraryService } from './library.mjs';
import { SupabaseClient, SupabaseAccounts, SupabaseLibrary } from './supabase-backend.mjs';
import { GameError } from './rooms.mjs';
import { json } from './api.mjs';

// Authenticate old credentials only in the source database. Never export password hashes or room tokens.
export async function importFromLegacySource(request,env,db,source){
  const url=new URL(request.url),targetClient=new SupabaseClient({url:env.SUPABASE_URL,publicKey:env.SUPABASE_PUBLISHABLE_KEY});
  const targetAccounts=new SupabaseAccounts(targetClient,url.origin),targetLibrary=new SupabaseLibrary(targetClient,targetAccounts);
  let legacyCookie;
  try{
    if(request.method!=='POST'||!request.headers.get('content-type')?.includes('application/json'))throw new GameError('Cần yêu cầu JSON.',415);
    if(request.headers.get('origin')&&request.headers.get('origin')!==url.origin)throw new GameError('Yêu cầu phải từ cùng website.',403);
    const user=await targetAccounts.require(requestSession(request));
    if(request.headers.get('x-quizzo-user')&&request.headers.get('x-quizzo-user')!==user.id)throw new GameError('Tài khoản vừa thay đổi.',409,'ACCOUNT_CHANGED');
    const text=await request.text();if(text.length>10000)throw new GameError('Yêu cầu quá lớn.',413);
    let body;try{body=JSON.parse(text);}catch{throw new GameError('Dữ liệu không hợp lệ.');}
    if(!body||body.source!==source)throw new GameError(`Mở bản ${body?.source==='local'?'local':'online'} để chuyển thư viện tương ứng.`);
    const offset=Number.isInteger(body.offset)&&body.offset>=0&&body.offset<=500?body.offset:0;
    const accounts=new AccountService(db),library=new LibraryService(db);
    let old;
    const existing=request.headers.get('cookie')?.match(/(?:^|;\s*)quizzo_legacy_migration=([a-f0-9]{64})(?:;|$)/)?.[1];
    let migrationToken=existing;
    if(offset>0&&existing)old=await accounts.current(existing);
    if(!old){
      const login=await accounts.login({username:body.username,password:body.password},request.headers.get('cf-connecting-ip')||'source');
      old=login.user;migrationToken=login.token;
      legacyCookie=`quizzo_legacy_migration=${migrationToken}; Path=/api/migration; HttpOnly; SameSite=Lax; Max-Age=900${url.protocol==='https:'?'; Secure':''}`;
    }
    const items=await library.list(old.id);
    for(const item of items.slice(offset,offset+10)){
      const document=await library.get(old.id,item.id,true);
      const copy=await targetLibrary.save(user.id,{...document,id:'q_'+crypto.randomUUID(),originKey:'legacy-'+source+':'+old.id+':'+item.id});
      if(document.deletedAt&&!copy.deletedAt)await targetLibrary.trash(user.id,copy.id,copy.version);
    }
    const next=Math.min(items.length,offset+10),complete=next===items.length;
    if(complete){await accounts.logout(migrationToken);legacyCookie=`quizzo_legacy_migration=; Path=/api/migration; HttpOnly; SameSite=Lax; Max-Age=0${url.protocol==='https:'?'; Secure':''}`;}
    const response=json({total:items.length,nextOffset:next,complete});
    if(legacyCookie)response.headers.append('Set-Cookie',legacyCookie);
    if(targetAccounts.pendingToken!==undefined)response.headers.append('Set-Cookie',sessionCookie(targetAccounts.pendingToken,url.protocol==='https:'));
    return response;
  }catch(error){
    const response=json({error:error instanceof GameError?error.message:'Chưa chuyển được quiz. Dữ liệu gốc vẫn nguyên vẹn.',code:error.code||'MIGRATION_ERROR'},error instanceof GameError?error.status:500);
    if(legacyCookie)response.headers.append('Set-Cookie',legacyCookie);
    if(targetAccounts.pendingToken!==undefined)response.headers.append('Set-Cookie',sessionCookie(targetAccounts.pendingToken,url.protocol==='https:'));
    return response;
  }
}

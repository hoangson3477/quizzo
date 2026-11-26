import { GameError } from './rooms.mjs';
import { validateDocument, present } from './library.mjs';


export class SupabaseClient {
  constructor({url,publicKey,secretKey},fetcher=fetch){
    const parsed=new URL(url);
    if(parsed.protocol!=='https:'||parsed.username||parsed.password||parsed.pathname!=='/')throw new Error('Invalid Supabase URL');
    this.url=parsed.origin;this.publicKey=publicKey;this.secretKey=secretKey;this.fetcher=fetcher;
  }
  async request(path,{method='GET',body,token,admin=false,headers={}}={}){
    if(!path.startsWith('/auth/v1/')&&!path.startsWith('/rest/v1/'))throw new Error('Invalid Supabase path');
    const key=admin?this.secretKey:this.publicKey;
    if(!key)throw new GameError('Chưa cấu hình kết nối máy chủ Supabase.',503);
    const authorization=token||(admin&&key.startsWith('eyJ')?key:null);
    let response;
    try{response=await this.fetcher(this.url+path,{method,headers:{apikey:key,...(authorization?{Authorization:'Bearer '+authorization}:{}),...(body!==undefined?{'Content-Type':'application/json'}:{}),...headers},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(10000)});}
    catch{throw new GameError('Chưa kết nối được Supabase. Hãy thử lại.',503,'SUPABASE_UNAVAILABLE');}
    let data=null;try{data=await response.json();}catch{}
    if(!response.ok){
      let status=response.status,code=data?.code||data?.error_code||'SUPABASE_ERROR';
      const messages={email_not_confirmed:'Hãy xác nhận email trước khi đăng nhập.',invalid_credentials:'Email hoặc mật khẩu chưa đúng.',user_already_exists:'Email đã có tài khoản. Hãy đăng nhập.',over_email_send_rate_limit:'Supabase đang giới hạn gửi email. Hãy đợi rồi thử lại.',over_request_rate_limit:'Bạn thử quá nhiều lần. Hãy đợi một lúc.',signup_disabled:'Đăng ký đang được tắt trong Supabase.',weak_password:'Mật khẩu chưa đạt yêu cầu của Supabase.'};
      if(code==='PT409'){status=409;code='VERSION_CONFLICT';}
      if(code==='PT404'){status=404;code='QUIZ_NOT_FOUND';}
      if(code==='42501')status=403;
      if(code==='PT402')throw new GameError('Bạn đã đạt hạn mức của gói hoặc cần Teacher Pro.',402,'PLAN_LIMIT');
      if(code==='PT429')throw new GameError('Bạn thao tác quá nhanh. Hãy đợi một phút.',429,'RATE_LIMIT');
      if(['22023','22P02','23514'].includes(code))status=400;
      const message=messages[code]||(status===409?'Dữ liệu vừa thay đổi. Hãy tải lại hoặc lưu thành bản sao.':status===404?'Không tìm thấy bộ quiz.':status===401?'Phiên đăng nhập hết hạn. Hãy đăng nhập lại.':status===403?'Bạn không có quyền truy cập dữ liệu này.':status===400?'Kiểm tra lại nội dung quiz hoặc thông tin đăng nhập.':'Supabase chưa thực hiện được thao tác. Hãy thử lại.');
      throw new GameError(message,status>=500?503:status,code);
    }
    return data;
  }
  table(name,query,options){return this.request('/rest/v1/'+name+'?'+new URLSearchParams(query),options);}
}

const pack=value=>btoa(JSON.stringify(value)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
function unpack(value){try{const raw=JSON.parse(atob(value.replace(/-/g,'+').replace(/_/g,'/')));return typeof raw.access_token==='string'&&typeof raw.refresh_token==='string'?raw:null;}catch{return null;}}
const userView=user=>({id:user.id,email:user.email,username:user.email,displayName:String(user.user_metadata?.display_name||user.email?.split('@')[0]||'Nhà thám hiểm').slice(0,50)});

export class SupabaseAccounts {
  constructor(client,origin){this.client=client;this.origin=origin;this.tokens=null;this.user=null;this.pendingToken=undefined;}
  token(owner){if(!this.tokens||this.user?.id!==owner)throw new GameError('Hãy đăng nhập lại.',401,'LOGIN_REQUIRED');return this.tokens.access_token;}
  accept(data){
    this.tokens={access_token:data.access_token,refresh_token:data.refresh_token};this.user=userView(data.user);this.pendingToken=pack(this.tokens);
    return {user:this.user,token:this.pendingToken};
  }
  async current(session){
    if(this.user)return this.user;
    const tokens=unpack(session);if(!tokens)return null;
    try{const user=await this.client.request('/auth/v1/user',{token:tokens.access_token});this.tokens=tokens;this.user=userView(user);return this.user;}
    catch(error){if(error.status!==401&&error.status!==403)throw error;}
    try{
      const data=await this.client.request('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:tokens.refresh_token}});
      return this.accept(data).user;
    }catch(error){if([400,401,403].includes(error.status)){this.pendingToken='';return null;}throw error;}
  }
  async require(session){const user=await this.current(session);if(!user)throw new GameError('Đăng nhập để mở thư viện riêng.',401,'LOGIN_REQUIRED');return user;}
  credentials(input){
    const email=typeof input.email==='string'?input.email.trim().toLowerCase():'';
    if(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||typeof input.password!=='string'||input.password.length>128)throw new GameError('Nhập email và mật khẩu hợp lệ.');
    return {email,password:input.password};
  }
  async register(input){
    const credentials=this.credentials(input);
    if(credentials.password.length<12)throw new GameError('Mật khẩu cần ít nhất 12 ký tự.');
    const name=typeof input.displayName==='string'?input.displayName.trim():'';
    if(!name||name.length>50)throw new GameError('Tên hiển thị cần từ 1 đến 50 ký tự.');
    const data=await this.client.request('/auth/v1/signup?redirect_to='+encodeURIComponent(this.origin),{method:'POST',body:{...credentials,data:{display_name:name}}});
    if(!data.access_token)return {user:null,confirmationRequired:true};
    return this.accept(data);
  }
  async login(input){return this.accept(await this.client.request('/auth/v1/token?grant_type=password',{method:'POST',body:this.credentials(input)}));}
  async logout(session){
    const tokens=unpack(session);
    try{if(tokens)await this.client.request('/auth/v1/logout?scope=local',{method:'POST',token:tokens.access_token});}
    catch(error){if(![401,403].includes(error.status))throw error;}
    finally{this.pendingToken='';this.tokens=null;this.user=null;}
  }
}

export class SupabaseLibrary {
  constructor(client,accounts){this.client=client;this.accounts=accounts;}
  options(owner){return {token:this.accounts.token(owner)};}
  async list(owner){
    const rows=await this.client.table('quizzo_quizzes',{select:'*,quizzo_questions(count)',order:'updated_at.desc,id.desc',limit:'500'},this.options(owner));
    return rows.map(row=>{const count=row.quizzo_questions?.[0]?.count||0;return present({...row,question_count:count},Array.from({length:count},()=>({})));});
  }
  async get(owner,id,allowDeleted=false){
    if(typeof id!=='string'||!/^q_[a-f0-9-]{36}$/.test(id))throw new GameError('Mã quiz không hợp lệ.');
    const rows=await this.client.table('quizzo_quizzes',{id:'eq.'+id,select:'*,quizzo_questions(position,payload)',limit:'1'},this.options(owner));
    const row=rows[0];if(!row||(!allowDeleted&&row.deleted_at!==null))throw new GameError('Không tìm thấy bộ quiz.',404,'QUIZ_NOT_FOUND');
    return present(row,row.quizzo_questions.sort((a,b)=>a.position-b.position).map(q=>q.payload));
  }
  async save(owner,input,id=null){
    const normalized=validateDocument(input),creating=!id;
    id||=input.id||'q_'+crypto.randomUUID();
    const document={title:normalized.title,desc:normalized.description,category:normalized.category,status:normalized.status,questions:normalized.questions};
    if(creating&&input.originKey)document.originKey=input.originKey;
    const row=await this.client.request('/rest/v1/rpc/quizzo_save_quiz',{method:'POST',token:this.accounts.token(owner),body:{p_document:document,p_id:id,p_expected_version:creating?null:input.version}});
    return this.get(owner,row.id,true);
  }
  async trash(owner,id,version,restore=false){
    await this.client.request('/rest/v1/rpc/quizzo_trash_quiz',{method:'POST',token:this.accounts.token(owner),body:{p_id:id,p_expected_version:version,p_restore:restore}});
    return this.get(owner,id,true);
  }
  async playable(owner,id){const quiz=await this.get(owner,id);if(quiz.status!=='ready')throw new GameError('Hoàn thiện quiz trước khi chơi.',409,'QUIZ_DRAFT');return quiz;}
}

export class SupabaseRoomRepository {
  constructor(client,teacher=null){this.client=client;this.teacher=teacher;}
  async get(pin){const rows=await this.client.table('quizzo_rooms',{pin:'eq.'+pin,select:'payload',limit:'1'},{admin:true});return rows[0]?.payload||null;}
  async insert(room){
    const rows=await this.client.table('quizzo_rooms',{on_conflict:'pin'},{method:'POST',admin:true,headers:{Prefer:'resolution=ignore-duplicates,return=representation'},body:{pin:room.pin,version:room.version,expires_at:room.expiresAt,payload:room}});
    return rows.length===1;
  }
  async replace(room,expected){
    const rows=await this.client.table('quizzo_rooms',{pin:'eq.'+room.pin,version:'eq.'+expected},{method:'PATCH',admin:true,headers:{Prefer:'return=representation'},body:{version:room.version,expires_at:room.expiresAt,payload:room}});
    if(rows.length===1&&this.teacher)try{await this.teacher.persistReport(room);}catch{console.error('Teacher report persistence failed');}
    return rows.length===1;
  }
}



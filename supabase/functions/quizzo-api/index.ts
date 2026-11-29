import { PersonalStudy } from './server/personal-study.mjs';
import { LearningTools } from './server/learning-tools.mjs';
import { NotebookChatService } from './server/notebook-chat.mjs';
import { RagService } from './server/rag.mjs';
import { DocumentService } from './server/document-service.mjs';
import { TeacherService } from './server/teacher.mjs';
import { RoomService } from './server/rooms.mjs';
import { handleApi } from './server/api.mjs';
import { quizzes } from './server/quizzes.mjs';
import { SupabaseClient, SupabaseAccounts, SupabaseLibrary, SupabaseRoomRepository } from './server/supabase-backend.mjs';

const ragEnv = Object.fromEntries([
  'QUIZZO_RAG_ENABLED','QUIZZO_RAG_TOP_K','QUIZZO_RAG_CONTEXT_BYTES',
  'QUIZZO_RAG_MIN_SIMILARITY','QUIZZO_RAG_KEYWORD_WEIGHT','GEMINI_API_KEY','GEMINI_GENERATION_MODEL'
].map(name=>[name,Deno.env.get(name)]));

Deno.serve(async(request:Request)=>{
  if(request.method!=='POST'||!request.headers.get('content-type')?.includes('application/json'))return new Response('JSON POST required',{status:405});
  let envelope;
  try{const text=await request.text();if(text.length>250000)throw new Error();envelope=JSON.parse(text);}catch{return new Response('Invalid request',{status:400});}
  if(!/^\/api\/[a-z0-9_/?=&.-]+$/i.test(envelope.path||'')||!['GET','POST'].includes(envelope.method)||typeof envelope.body!=='string')return new Response('Invalid route',{status:400});
  const headers=new Headers();
  for(const key of ['cookie','authorization','content-type','x-quizzo-user','x-quizzo-ai-token'])if(typeof envelope.headers?.[key]==='string'&&envelope.headers[key].length<8000)headers.set(key,envelope.headers[key]);
  // Supabase's edge supplies the network address; never trust an address in the JSON envelope.
  headers.set('cf-connecting-ip',request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()||'edge');
  let origin='https://quizzo-play-vi-1109.aridtortoise2.chatgpt.site';
  try{const candidate=new URL(envelope.origin);if(['http:','https:'].includes(candidate.protocol)&&!candidate.username&&!candidate.password)origin=candidate.origin;}catch{}
  const client=new SupabaseClient({url:Deno.env.get('SUPABASE_URL')!,publicKey:Deno.env.get('SUPABASE_ANON_KEY')!,secretKey:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!});
  const accounts=new SupabaseAccounts(client,origin),library=new SupabaseLibrary(client,accounts);
  const teacher=new TeacherService(client,accounts,quizzes);
  const roomService=new RoomService(new SupabaseRoomRepository(client,teacher),quizzes);
  const apiRequest=new Request('https://quizzo.internal'+envelope.path,{method:envelope.method,headers,...(envelope.method==='POST'?{body:envelope.body}:{})});
  const rag=new RagService(client,ragEnv);
  const learning=new LearningTools(rag,library);
  return handleApi(apiRequest,roomService,quizzes,null,{provider:'supabase',accounts,library,teacher,documents:new DocumentService(client),rag,learning,study:new PersonalStudy(client,learning),chat:new NotebookChatService(client,rag)});
});

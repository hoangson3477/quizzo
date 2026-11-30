export async function supabaseGateway(request,env,network=null,fetcher=fetch){
  const url=new URL(request.url);
  if(!env.SUPABASE_URL||!env.SUPABASE_PUBLISHABLE_KEY||!env.SUPABASE_FUNCTION_JWT)return new Response(JSON.stringify({error:'Chưa cấu hình đầy đủ Supabase.'}),{status:503,headers:{'Content-Type':'application/json'}});
  if(request.method==='GET' && url.pathname==='/api/auth/recovery-config'){
    // Only the browser's publishable key may be returned here.
    if(!env.SUPABASE_PUBLISHABLE_KEY.startsWith('sb_publishable_'))return Response.json({error:'Thiếu khóa công khai.'},{status:503});
    return Response.json({url:new URL(env.SUPABASE_URL).origin,key:env.SUPABASE_PUBLISHABLE_KEY},{headers:{'Cache-Control':'no-store'}});
  }
  if(request.method!=='GET'&&request.headers.get('origin')&&request.headers.get('origin')!==url.origin)return new Response(JSON.stringify({error:'Yêu cầu phải từ cùng website.'}),{status:403,headers:{'Content-Type':'application/json'}});
  let text='';if(request.method!=='GET'&&request.method!=='HEAD')text=await request.text();
  if(text.length>100000)return new Response(JSON.stringify({error:'Nội dung quá lớn.'}),{status:413,headers:{'Content-Type':'application/json'}});
  try{
    const response=await fetcher(env.SUPABASE_URL.replace(/\/$/,'')+'/functions/v1/quizzo-api',{
      method:'POST',headers:{apikey:env.SUPABASE_PUBLISHABLE_KEY,Authorization:'Bearer '+env.SUPABASE_FUNCTION_JWT,'Content-Type':'application/json'},
      body:JSON.stringify({path:url.pathname+url.search,method:request.method,body:text,origin:url.origin,headers:{cookie:request.headers.get('cookie')||'',authorization:request.headers.get('authorization')||'','content-type':request.headers.get('content-type')||'','x-quizzo-user':request.headers.get('x-quizzo-user')||'','x-quizzo-ai-token':request.headers.get('x-quizzo-ai-token')||'','cf-connecting-ip':request.headers.get('cf-connecting-ip')||''}}),signal:AbortSignal.timeout(url.pathname.startsWith('/api/migration/')?60000:(url.pathname==='/api/documents/ask'||url.pathname==='/api/documents/learning/generate'||url.pathname==='/api/documents/study/generate'||/^\/api\/documents\/notebooks\/[^/]+\/learning\/[^/]+\/edit$/.test(url.pathname)||/^\/api\/documents\/conversations\/[^/]+\/turns$/.test(url.pathname))?52000:15000)
    });
    const headers=new Headers(response.headers);headers.set('Cache-Control','no-store');headers.delete('access-control-allow-origin');
    const cookies = response.headers.getSetCookie();
    const sessionCookie = cookies
      .flatMap(cookie => cookie.split(/,\s*(?=(?:quizzo_session|__cf_bm)=)/i))
      .find(cookie => /^quizzo_session=/.test(cookie));
    headers.delete('set-cookie');
    if (sessionCookie) {
      headers.set('set-cookie', url.protocol === 'http:'
        ? sessionCookie.replace(/;\s*Secure(?=;|$)/gi, '')
        : sessionCookie);
    }
    let body=await response.text();
    if(url.pathname==='/api/health'&&response.ok){const data=JSON.parse(body);data.network=network;data.legacySource=Array.isArray(network)?'local':'online';body=JSON.stringify(data);}
    headers.delete('content-length');headers.delete('content-encoding');
    return new Response(body,{status:response.status,headers});
  }catch{return new Response(JSON.stringify({error:'Chưa kết nối được Supabase. Hãy thử lại.'}),{status:503,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});}
}

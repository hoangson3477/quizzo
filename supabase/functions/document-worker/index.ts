import { SupabaseClient } from '../../../server/supabase-backend.mjs';
import { DocumentWorker } from '../../../server/document-worker.mjs';
import { lexicalEmbedding, lexicalModel } from '../../../server/lexical-embedding.mjs';

Deno.serve(async req => {
  if (req.method !== 'POST') return new Response(null,{status:405});
  const token=req.headers.get('authorization')?.match(/^Bearer ([0-9a-f-]{36})$/)?.[1];
  if (!token) return new Response(null,{status:401});
  const client=new SupabaseClient({url:Deno.env.get('SUPABASE_URL'),secretKey:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')});
  try {
    if (!await client.request('/rest/v1/rpc/quizzo_consume_worker_ticket',{admin:true,method:'POST',body:{p_token:token}})) return new Response(null,{status:403});
    const worker=new DocumentWorker(client,{QUIZZO_EMBEDDING_PROVIDER:'lexical'},{
      createEmbedding(profile){
        if(profile.model!==lexicalModel)throw Error('Reprocess source with new profile');
        return lexicalEmbedding(profile.dimensions);
      }
    });
    const processed = await worker.drain();
    await worker.cleanup();
    return Response.json({worked:processed > 0,processed});
  }catch(error){
    console.error('document-worker invocation failed',{code:error?.code,status:error?.status});
    return new Response(null,{status:503});
  }
});

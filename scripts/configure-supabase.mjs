import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
if(process.stdin.isTTY)process.stdin.setRawMode(true);
process.stdout.write('Ready for Supabase config JSON on stdin (input is hidden).\n');
let value='';
process.stdin.setEncoding('utf8');
process.stdin.on('data',chunk=>{
  value+=chunk;
  if(value.includes('\u0003'))process.exit(130);
  if(!/[\r\n]/.test(value))return;
  process.stdin.pause();if(process.stdin.isTTY)process.stdin.setRawMode(false);
  try{
    const config=JSON.parse(value),url=new URL(config.url);
    if(url.protocol!=='https:'||url.hostname!=='uxveisnboqjwkwmcpefz.supabase.co')throw new Error('Project mismatch');
    if(!/^sb_publishable_[A-Za-z0-9_-]+$/.test(config.publicKey))throw new Error('Publishable key required');
    const claims=JSON.parse(Buffer.from(config.functionJwt.split('.')[1],'base64url').toString());
    if(claims.role!=='anon'||claims.ref!=='uxveisnboqjwkwmcpefz')throw new Error('Only the project anon JWT is allowed, never a service role key');
    writeFileSync(fileURLToPath(new URL('../.env.local',import.meta.url)),`QUIZZO_BACKEND=supabase\nSUPABASE_URL=${url.origin}\nSUPABASE_PUBLISHABLE_KEY=${config.publicKey}\nSUPABASE_FUNCTION_JWT=${config.functionJwt}\n`);
    process.stdout.write('Supabase config saved to ignored .env.local.\n');
  }catch{process.stderr.write('Invalid Supabase config.\n');process.exitCode=1;}
});

import { copyFile, mkdir, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
if (!process.argv[2]) throw new Error('Provide an empty directory for the Edge bundle.');
const out = resolve(process.argv[2]);
await mkdir(out, { recursive: true });
if ((await readdir(out)).length) throw new Error('Edge bundle directory must be empty.');
const target = join(out, 'supabase/functions/quizzo-api');
await mkdir(join(target, 'server'), { recursive: true });
await mkdir(join(target, 'public/js'), { recursive: true });
for (const name of ['index.ts', 'deno.json']) {
  await copyFile(join(root, 'supabase/functions/quizzo-api', name), join(target, name));
}
const serverFiles = [
  'lexical-embedding.mjs', 'accounts.mjs', 'ai-embedding.mjs', 'ai-gateway.mjs', 'ai-gemini.mjs', 'api.mjs', 'arcade.mjs', 'document-api.mjs', 'document-service.mjs',
  'errors.mjs', 'gemini-http.mjs', 'library.mjs', 'learning-prompts.mjs', 'learning-tools.mjs', 'personal-study.mjs', 'notebook-chat.mjs', 'question-types.mjs', 'quizzes.mjs', 'rag-context.mjs', 'rag.mjs', 'rooms.mjs',
  'supabase-backend.mjs', 'teacher-api.mjs', 'teacher.mjs', 'vercel-identity.mjs'
];
for (const name of serverFiles) await copyFile(join(root, 'server', name), join(target, 'server', name));
await copyFile(join(root, 'public/js/question-types.js'), join(target, 'public/js/question-types.js'));
console.log('Prepared an offline Edge bundle for quizzo-api.');

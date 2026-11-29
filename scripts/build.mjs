import { readdirSync, readFileSync, mkdirSync, writeFileSync, copyFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.resolve(root, 'dist');
// This is generated output, verified to be exactly the project's dist directory.
if (path.dirname(output) !== path.resolve(root) || path.basename(output) !== 'dist') throw new Error('Invalid build output');
rmSync(output, { recursive: true, force: true });
mkdirSync(path.join(output, 'server'), { recursive: true });
mkdirSync(path.join(output, '.openai'), { recursive: true });
const assets = {};
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg':'image/svg+xml', '.ttf':'font/ttf' };
function collect(folder, prefix = '') {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const relative = prefix + '/' + entry.name;
    if (entry.isDirectory()) collect(path.join(folder, entry.name), relative);
    else {
      const filename = path.join(folder, entry.name);
      const ext = path.extname(entry.name).toLowerCase();
      // Fonts are binary; read as base64 so the Worker serves the original bytes.
      assets[relative] = ext === '.ttf'
        ? { type: types[ext], body: readFileSync(filename).toString('base64'), encoding: 'base64' }
        : { type: types[ext] || 'text/plain', body: readFileSync(filename, 'utf8') };
    }
  }
}
collect(path.join(root, 'public'));
mkdirSync(path.join(output,'public/js'),{recursive:true});
copyFileSync(path.join(root,'public/js/question-types.js'),path.join(output,'public/js/question-types.js'));
writeFileSync(path.join(output, 'server/assets.mjs'), 'export default ' + JSON.stringify(assets) + ';\n');
for (const name of ['document-api.mjs','vercel-identity.mjs','teacher.mjs','teacher-api.mjs','errors.mjs','arcade.mjs','question-types.mjs', 'rooms.mjs', 'repository.mjs', 'quizzes.mjs', 'api.mjs', 'accounts.mjs', 'library.mjs','supabase-gateway.mjs','supabase-backend.mjs','legacy-source.mjs']) copyFileSync(path.join(root, 'server', name), path.join(output, 'server', name));
copyFileSync(path.join(root, 'server/worker.mjs'), path.join(output, 'server/index.js'));
copyFileSync(path.join(root, '.openai/hosting.json'), path.join(output, '.openai/hosting.json'));
console.log(`Built Worker with ${Object.keys(assets).length} embedded frontend assets.`);

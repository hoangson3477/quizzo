import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
for (const folder of ['api', 'server', 'public/js', 'scripts', 'tests']) {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (!entry.isFile() || !/\.(mjs|js)$/.test(entry.name)) continue;
    const result = spawnSync(process.execPath, ['--check', `${folder}/${entry.name}`], { stdio: 'inherit' });
    if (result.status !== 0) process.exit(result.status || 1);
  }
}
console.log('All JavaScript syntax checks passed.');

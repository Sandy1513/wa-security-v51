// Cek sintaks SEMUA berkas JavaScript proyek (termasuk sticker/*.mjs dan public/*.js).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const skip = new Set(['node_modules', 'data', '.git']);
const files = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (skip.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(c?js|mjs)$/.test(e.name)) files.push(p);
  }
})(root);
let bad = 0;
for (const f of files) {
  const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
  if (r.status !== 0) { bad++; console.error(`✗ ${path.relative(root, f)}\n${r.stderr}`); }
}
console.log(`${files.length - bad}/${files.length} berkas lolos cek sintaks`);
process.exit(bad ? 1 : 0);

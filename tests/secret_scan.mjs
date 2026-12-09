// Fails if a tracked file holds a service-role key, DB URL or token. The anon JWT (role anon) is allowed.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const skip = new Set(['.git', 'node_modules']);
const pats = [[/postgres(ql)?:\/\/[^\s'"]+/i, 'db url'], [/service_role/i, 'service_role'], [/sb_secret_[A-Za-z0-9_-]+/, 'sb_secret'],
  [/gh[pousr]_[A-Za-z0-9]{20,}/, 'github token'], [/ntfy\.sh\/[A-Za-z0-9_-]+/, 'ntfy topic'], [/ODDS_API_KEY\s*[=:]\s*\S+/, 'odds key']];
let bad = 0, files = 0;
const root = fileURLToPath(new URL('..', import.meta.url));
(function walk(d) {
  for (const n of readdirSync(d)) {
    if (skip.has(n)) continue;
    const p = join(d, n);
    if (statSync(p).isDirectory()) { walk(p); continue; }
    if (/\.png$/.test(n) || n.startsWith('secret_scan')) continue;
    files++;
    const t = readFileSync(p, 'utf8');
    for (const [re, name] of pats) if (re.test(t)) { bad++; console.log(`FAIL ${p}: ${name}`); }
    for (const j of t.match(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g) || []) {
      const role = JSON.parse(Buffer.from(j.split('.')[1], 'base64url').toString()).role;
      if (role !== 'anon') { bad++; console.log(`FAIL ${p}: JWT role ${role}`); }
    }
  }
})(root);
console.log(`${bad ? 'FAIL' : 'PASS'} scanned ${files} files, ${bad} findings`);
process.exit(bad ? 1 : 0);

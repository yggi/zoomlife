import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
const dir = new URL('../poc/test/', import.meta.url).pathname;
const out = [];
for (const f of readdirSync('/home/claude/poc/test').filter((f) => f.endsWith('.test.js')).sort()) {
  const src = readFileSync('/home/claude/poc/test/' + f, 'utf8');
  let cur = '(top level)';
  for (const line of src.split('\n')) {
    const d = line.match(/^describe\('(.*)',\s*\(\)/);
    if (d) { cur = d[1]; continue; }
    const i = line.match(/^\s{2,}it\('(.*)',\s*(async\s*)?\(\)/);
    if (i) out.push(`${f} :: ${cur} :: ${i[1]}`);
  }
}
out.sort();
writeFileSync('/home/claude/poc/test/manifest.json',
  JSON.stringify({ generated: '2026-08-09', count: out.length, tests: out }, null, 2) + '\n');
console.log('recorded', out.length, 'tests');

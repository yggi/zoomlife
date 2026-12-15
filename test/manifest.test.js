import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';

/**
 * The inventory guard.
 *
 * A test that is DELETED does not fail — it simply stops existing, and the run
 * stays green. That happened twice in this project: an anchored splice removed
 * `syncBoard` along with five call sites, and a regex cut removed the
 * three-marker guard entirely. Both were invisible to the suite.
 *
 * So the set of test names is recorded in test/manifest.json and compared here.
 * Removals fail loudly. Additions also fail, which is deliberate: it forces
 * manifest.json and TESTS.md to be updated in the same change that adds them,
 * rather than drifting apart.
 */

const DIR = new URL('.', import.meta.url).pathname;

function inventory() {
  const out = [];
  for (const f of readdirSync(DIR).filter((f) => f.endsWith('.test.js')).sort()) {
    const src = readFileSync(DIR + f, 'utf8');
    let cur = '(top level)';
    for (const line of src.split('\n')) {
      const d = line.match(/^describe\('(.*)',\s*\(\)/);
      if (d) { cur = d[1]; continue; }
      const i = line.match(/^\s{2,}it\('(.*)',\s*(async\s*)?\(\)/);
      if (i) out.push(`${f} :: ${cur} :: ${i[1]}`);
    }
  }
  return out.sort();
}

describe('test inventory', () => {
  const manifest = JSON.parse(readFileSync(DIR + 'manifest.json', 'utf8'));
  const found = inventory();

  it('no recorded test has disappeared', () => {
    const have = new Set(found);
    const gone = manifest.tests.filter((t) => !have.has(t));
    expect(gone, `${gone.length} test(s) removed:\n  ${gone.join('\n  ')}\n` +
      'If deliberate, remove them from test/manifest.json and log it in TESTS.md.')
      .toEqual([]);
  });

  it('every test present is declared in the manifest', () => {
    const known = new Set(manifest.tests);
    const extra = found.filter((t) => !known.has(t));
    expect(extra, `${extra.length} undeclared test(s):\n  ${extra.join('\n  ')}\n` +
      'Add them to test/manifest.json and log the addition in TESTS.md.')
      .toEqual([]);
  });

  it('the recorded count matches', () => {
    expect(manifest.count).toBe(manifest.tests.length);
    expect(found.length).toBe(manifest.count);
  });
});

import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { parse, pageLinks } from '../src/lib/markdown.js';
import { parsePattern, padPattern, parseSpec, Life } from '../src/lib/life-mini.js';

const DIR = new URL('../src/intro/', import.meta.url).pathname;
const files = readdirSync(DIR).filter((f) => f.endsWith('.md')).sort();
const pages = files.map((f) => {
  const blocks = parse(readFileSync(DIR + f, 'utf8'));
  const head = blocks.find((b) => b.type === 'h' && b.level === 1);
  return { f, blocks, title: head ? head.inline.map((n) => n.text).join('') : null };
});

describe('introduction content', () => {
  it('every page has a title, and the order is the filename order', () => {
    expect(pages.length).toBeGreaterThanOrEqual(9);
    for (const p of pages) expect(p.title, `${p.f} has no h1`).toBeTruthy();
    expect(pages[0].title).toBe('Game of Life');
    expect(pages[pages.length - 1].title).toBe('Quine');
  });

  it('every [[page link]] resolves to a real page', () => {
    // A dead link would be a button that silently does nothing.
    const titles = new Set(pages.map((p) => p.title.toLowerCase()));
    for (const p of pages)
      for (const l of pageLinks(p.blocks))
        expect(titles.has(l.toLowerCase()), `${p.f} links to missing page "${l}"`).toBe(true);
  });

  it('every external link is absolute and https', () => {
    for (const p of pages)
      for (const b of p.blocks)
        for (const n of b.inline || [])
          if (n.t === 'link') expect(n.href, `${p.f}: ${n.href}`).toMatch(/^https:\/\//);
  });

  it('every life example parses and actually runs', () => {
    // A pattern that dies immediately, or is empty, teaches nothing — and a
    // typo in the plaintext is invisible until someone opens the page.
    let count = 0;
    for (const p of pages) {
      for (const b of p.blocks.filter((x) => x.type === 'life')) {
        count++;
        const spec = parseSpec(b.info);
        const pat = parsePattern(b.body);
        expect(pat.cells.some((c) => c), `${p.f}: empty pattern`).toBe(true);
        const l = new Life(padPattern(pat, spec.pad), spec.wrap);
        const start = l.population;
        for (let i = 0; i < 40; i++) l.step();
        expect(l.population, `${p.f}: pattern dies out`).toBeGreaterThan(0);
        expect(start).toBeGreaterThan(0);
      }
    }
    expect(count).toBeGreaterThanOrEqual(9);
  });

  it('the glider gun actually grows', () => {
    const gun = pages.find((p) => p.title === 'Creation').blocks.find((b) => b.type === 'life');
    const spec = parseSpec(gun.info);
    const l = new Life(padPattern(parsePattern(gun.body), spec.pad), spec.wrap);
    const p0 = l.population;
    for (let i = 0; i < 120; i++) l.step();
    // four gliders emitted by generation 120, at period 30
    expect(l.population).toBeGreaterThan(p0);
  });

  it('the still lifes on the Stability page really are still', () => {
    const b = pages.find((p) => p.title === 'Stability').blocks.find((x) => x.type === 'life');
    const spec = parseSpec(b.info);
    const l = new Life(padPattern(parsePattern(b.body), spec.pad), spec.wrap);
    const before = Uint8Array.from(l.cells);
    for (let i = 0; i < 8; i++) l.step();
    expect([...l.cells]).toEqual([...before]);
  });

  it('the oscillators on the Oscillation page return to themselves', () => {
    const lifes = pages.find((p) => p.title === 'Oscillation').blocks.filter((x) => x.type === 'life');
    expect(lifes.length).toBe(2);
    for (const [i, b] of lifes.entries()) {
      const spec = parseSpec(b.info);
      const l = new Life(padPattern(parsePattern(b.body), spec.pad), spec.wrap);
      const before = Uint8Array.from(l.cells);
      const period = i === 0 ? 2 : 3;
      for (let k = 0; k < period; k++) l.step();
      expect([...l.cells], `oscillator ${i} is not period ${period}`).toEqual([...before]);
    }
  });
});

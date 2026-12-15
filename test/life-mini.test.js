import { describe, it, expect } from 'vitest';
import { parsePattern, padPattern, parseSpec, Life } from '../src/lib/life-mini.js';

const P = (s) => parsePattern(s);
const render = (l) => {
  const out = [];
  for (let y = 0; y < l.h; y++) {
    let row = '';
    for (let x = 0; x < l.w; x++) row += l.cells[y * l.w + x] ? 'O' : '.';
    out.push(row);
  }
  return out.join('\n');
};

describe('plaintext patterns', () => {
  it('reads the .cells format, comments and ragged lines included', () => {
    const p = P('!Name: test\n.O.\nOO\n.O.\n');
    expect([p.w, p.h]).toEqual([3, 3]);
    expect([...p.cells]).toEqual([0, 1, 0, 1, 1, 0, 0, 1, 0]);
  });

  it('pads so a pattern has room to run', () => {
    const p = padPattern(P('OO\nOO'), 2);
    expect([p.w, p.h]).toEqual([6, 6]);
    expect(p.cells[2 * 6 + 2]).toBe(1);
    expect(p.cells[0]).toBe(0);
  });

  it('a spec is forgiving: a typo costs a setting, not the page', () => {
    const s = parseSpec('life speed=8 wrap pad=1 nonsense=9 cell=14');
    expect(s).toEqual({ speed: 8, wrap: true, pad: 1, cell: 14, loop: 0 });
    expect(parseSpec('')).toEqual({ speed: 5, wrap: false, pad: 3, cell: 0, loop: 0 });
  });
});

describe('the rule itself, checked against Life facts', () => {
  it('a block is still', () => {
    const l = new Life(padPattern(P('OO\nOO'), 2));
    const before = render(l);
    l.step().step().step();
    expect(render(l)).toBe(before);
  });

  it('a blinker has period 2', () => {
    const l = new Life(padPattern(P('OOO'), 2));
    const a = render(l);
    l.step();
    expect(render(l)).not.toBe(a);
    l.step();
    expect(render(l)).toBe(a);
  });

  it('a glider translates by exactly (1,1) every four generations', () => {
    // The fact the Movement page rests on, so it is worth asserting rather
    // than trusting.
    const l = new Life(padPattern(P('.O.\n..O\nOOO'), 6));
    const b0 = l.bounds();
    for (let i = 0; i < 4; i++) l.step();
    const b1 = l.bounds();
    expect(l.population).toBe(5);
    expect(b1.x0 - b0.x0).toBe(1);
    expect(b1.y0 - b0.y0).toBe(1);
  });

  it('an isolated cell dies, three in an L are born into a block', () => {
    const solo = new Life(padPattern(P('O'), 2));
    solo.step();
    expect(solo.population).toBe(0);

    const l = new Life(padPattern(P('OO\nO.'), 2));
    l.step();
    expect(l.population).toBe(4);          // the empty corner is born
  });

  it('edges are dead by default', () => {
    const flat = new Life(P('OOO'), false);
    flat.step();
    expect(flat.population).toBe(1);       // only the middle has two neighbours
  });

  it('on a torus a glider comes back to where it started', () => {
    // A glider moves (1,1) per 4 generations, so on an NxN torus it returns
    // after 4N. That is the property the Movement page's wrap setting relies on.
    // NB: a torus must be at least 3 across in BOTH axes, or a cell wraps onto
    // itself and becomes its own neighbour.
    const N = 8;
    const g = P('.O.\n..O\nOOO');
    const cells = new Uint8Array(N * N);
    for (let y = 0; y < g.h; y++)
      for (let x = 0; x < g.w; x++) cells[y * N + x] = g.cells[y * g.w + x];
    const l = new Life({ w: N, h: N, cells }, true);
    const start = render(l);
    for (let i = 0; i < 4 * N; i++) l.step();
    expect(l.population).toBe(5);
    expect(render(l)).toBe(start);
  });

  it('reset returns the seed exactly', () => {
    const l = new Life(padPattern(P('.O.\n..O\nOOO'), 6));
    const a = render(l);
    for (let i = 0; i < 17; i++) l.step();
    expect(render(l)).not.toBe(a);
    l.reset();
    expect(render(l)).toBe(a);
    expect(l.gen).toBe(0);
  });
});

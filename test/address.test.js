import { describe, it, expect } from 'vitest';
import { Address, P, T } from '../src/lib/address.js';

const mk = (x = 100, y = 200, t = 5, fx = 3.25, fy = 7.5, ft = 1000.5) =>
  new Address([{ x, y, t }], fx, fy, ft);

describe('address: the invariants that have to hold before anything is wired to it', () => {
  it('reproduces the coordinates the renderer already uses', () => {
    const a = mk();
    // centreX has always been "board cell + sub-position / P", and boardGen
    // "board generation + phase / T". The address must agree exactly, or the
    // renderer changes meaning when it is swapped in.
    expect(a.centreX).toBeCloseTo(100 + 3.25 / P, 12);
    expect(a.boardGen).toBeCloseTo(5 + 1000.5 / T, 12);
  });

  it('pan is invertible and carries across levels', () => {
    const a = new Address([{ x: 4, y: 9, t: 0 }, { x: 0, y: 0, t: 0 }], 10, 10, 0);
    const before = a.toString();
    a.pan(500, -3); a.pan(-500, 3);
    expect(a.toString()).toBe(before);

    // walking off the right edge steps the digit above
    const b = new Address([{ x: 4, y: 9, t: 0 }], P - 5, 10, 0);
    b.pan(10, 0);
    expect(b.board.x).toBe(5);
    expect(b.fineX).toBeCloseTo(5, 9);
  });

  it('waiting one full period is a carry into the parent and nothing else', () => {
    // This is the identity the whole scheme rests on: one generation of a level
    // IS one period of the level below.
    const a = new Address([{ x: 7, y: 8, t: 3 }], 123.5, 456.25, 0);
    const x0 = a.fineX, y0 = a.fineY;
    a.tick(T);
    expect(a.board.t).toBe(4);          // parent advanced one generation
    expect(a.fineT).toBeCloseTo(0, 9);  // phase back to where it started
    expect(a.fineX).toBe(x0);           // position untouched
    expect(a.fineY).toBe(y0);
  });

  it('t carries all the way up, one digit per period', () => {
    const a = new Address([{ x: 0, y: 0, t: 0 }, { x: 0, y: 0, t: T - 1 }], 0, 0, T - 1);
    a.tick(1);                          // rolls the fine phase, then the digit
    expect(a.digits[1].t).toBe(0);
    expect(a.digits[0].t).toBe(1);
  });

  it('descend and ascend are exact inverses in position and time', () => {
    const a = mk(100, 200, 5, 3.25, 7.5, 1000.5);
    const cx = a.centreX, cy = a.centreY, g = a.boardGen;
    a.descend();
    expect(a.depth).toBe(1);
    expect(a.fineX).toBeCloseTo(0.25 * P, 6);     // sub-cell position scales up
    expect(a.fineT).toBeCloseTo(0.5 * T, 6);
    a.ascend();
    // Coordinates return exactly. The descended digit is RETAINED on purpose —
    // that is what makes zooming out and back in land where you left, instead
    // of somewhere newly derived.
    expect(a.centreX).toBeCloseTo(cx, 12);
    expect(a.centreY).toBeCloseTo(cy, 12);
    expect(a.boardGen).toBeCloseTo(g, 12);
    // The chain really shortened — ascend pops. Nothing is lost because the
    // digit went back into the fraction.
    expect(a.digits.length).toBe(1);
  });

  it('descending consumes the fraction into a digit', () => {
    const a = mk(1, 1, 0, 1033.75, 512.5, 14131.2);
    a.descend();
    expect(a.board).toEqual({ x: 1033, y: 512, t: 14131 });
    expect(a.fineX).toBeCloseTo(0.75 * P, 4);
  });

  it('ascending past the head reports it rather than guessing', () => {
    const a = mk();
    expect(a.ascend()).toBeNull();      // the caller must invent an ancestor
    a.prepend({ x: 42, y: 43, t: 7 });
    expect(a.depth).toBe(1);
    expect(a.digits[0]).toEqual({ x: 42, y: 43, t: 7 });
    expect(a.centreX).toBeCloseTo(100 + 3.25 / P, 12);   // where you are is unchanged
  });

  it('out and back lands where you left, because ascend folds into the fraction', () => {
    const a = mk(1, 1, 0, 500.5, 500.5, 0);
    a.descend();
    const cx = a.centreX, ct = a.boardGen;
    a.ascend();
    expect(a.depth).toBe(0);                       // the chain really shortened
    a.descend();
    expect(a.centreX).toBeCloseTo(cx, 12);         // ...and lengthening restores it
    expect(a.boardGen).toBeCloseTo(ct, 9);

    // but only until you move: panning at the shallower level changes where
    // descending would take you, which is correct
    a.ascend();
    a.pan(3, 0);
    a.descend();
    expect(a.centreX).not.toBeCloseTo(cx, 6);
  });;

  it('containment is a prefix test', () => {
    const outer = new Address([{ x: 1, y: 2, t: 3 }], 700, 700, 0);
    const inner = outer.clone();
    inner.descend();
    expect(Address.contains(outer, inner)).toBe(true);
    expect(Address.contains(inner, outer)).toBe(false);

    const elsewhere = new Address([{ x: 9, y: 9, t: 3 }], 0, 0, 0);
    expect(Address.contains(outer, elsewhere)).toBe(false);
  });

  it('an overflow above the head is reported, not silently wrapped', () => {
    const a = new Address([{ x: 0, y: 0, t: T - 1 }], 0, 0, T - 1);
    a.tick(1);
    // A stable root may legitimately wrap; a transitional one needs an ancestor
    // to receive the carry. The address states the fact and lets the caller choose.
    expect(a.digits[0].t).toBe(0);
    expect(a.overflow).toBe(1);
  });
});

describe('the view can be constructed without touching an uninitialised binding', () => {
  it('every reactive mirror is declared after the address it reads', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../src/Zoom.svelte', import.meta.url), 'utf8');
    // `let parentGen = $state(addr.boardGen)` above `let addr = ...` is a
    // temporal dead zone: it builds fine and throws on load with a minified
    // name, which is exactly how it presented.
    const at = (re) => src.search(re);
    const addrAt = at(/let addr = new Address/);
    expect(addrAt).toBeGreaterThan(-1);
    for (const re of [/let centreX = \$state\(addr/, /let parentGen = \$state\(addr/,
                      /let depth = \$state\(addr/])
      expect(at(re), `mirror declared before addr: ${re}`).toBeGreaterThan(addrAt);
  });
});

describe('your reading of the chain', () => {
  it('-1:(100,200,1)(500,600,123) is one full period plus 123', () => {
    const a = new Address([{ x: 100, y: 200, t: 1 }, { x: 500, y: 600, t: 123 }], 0, 0, 0);
    // the head's t counts PERIODS of the level below, so elapsed time measured
    // in that level's own generations is t_head * T + t_here
    expect(a.digits[0].t * T + a.digits[1].t).toBe(T + 123);

    // and waiting produces exactly that chain. Note which level the clock runs
    // at: tick() is in the units BELOW the last digit, so waiting T + 123 at
    // the root carries one period into the root's t and leaves 123 in the
    // fraction — which becomes the next digit the moment you descend.
    const b = new Address([{ x: 100, y: 200, t: 0 }], 500, 600, 0);
    b.tick(T + 123);
    expect(b.digits[0].t).toBe(1);
    expect(b.fineT).toBeCloseTo(123, 9);
    b.descend();
    expect(b.digits.map((d) => [d.x, d.y, d.t]))
      .toEqual([[100, 200, 1], [500, 600, 123]]);
  });;

  it('zooming out shortens the chain; at minimum it grows a new head', () => {
    const a = new Address([{ x: 1, y: 2, t: 0 }, { x: 3, y: 4, t: 0 }], 0, 0, 0);
    expect(a.depth).toBe(1);
    a.ascend();
    expect(a.depth).toBe(0);              // shortened
    expect(a.ascend()).toBeNull();        // already minimal
    a.prepend({ x: 9, y: 9, t: 0 });      // so construct upward instead
    a.ascend();
    expect(a.depth).toBe(0);
    expect(a.digits[0]).toEqual({ x: 9, y: 9, t: 0 });
  });
});

describe('breadcrumb rendering', () => {
  const ev = (d) => `(${d.x},${d.y},${d.t})`;
  const label = (root, i) => { const L = root + i; return L === 0 ? '0' : L > 0 ? `+${L}` : `${L}`; };
  const crumb = (digits, root) => {
    const n = digits.length, depth = n - 1;
    if (n === 1) return ev(digits[0]);
    const mid = n > 2 ? ` → … [${depth}] … ` : ' → ';
    return `${label(root, 0)}: ${ev(digits[0])}${mid}${ev(digits[n - 1])}`;
  };

  it('matches the shapes you specified', () => {
    expect(crumb([{ x: 100, y: 200, t: 0 }], 0)).toBe('(100,200,0)');

    const deep = [{ x: 200, y: 300, t: 5 }];
    for (let i = 0; i < 6; i++) deep.push({ x: i, y: i, t: i });
    deep.push({ x: 700, y: 800, t: 123 });
    expect(crumb(deep, -3)).toBe('-3: (200,300,5) → … [7] … (700,800,123)');
  });

  it('labels levels relative to the ORIGINAL root, so invented ancestry is negative', () => {
    // The head moves when ancestry is constructed, so an absolute depth would
    // silently change meaning underneath you.
    expect(label(-3, 0)).toBe('-3');
    expect(label(-3, 3)).toBe('0');
    expect(label(-3, 7)).toBe('+4');
    expect(label(0, 0)).toBe('0');
  });
});

describe('relative directions between two addresses', () => {
  const A = (...evs) => new Address(evs.map(([x, y, t]) => ({ x, y, t })), 0, 0, 0);

  it('same layer is a plain step across, with no levels reported', () => {
    const r = Address.relative(A([1, 2, 0], [10, 10, 5]), A([1, 2, 0], [13, 7, 9]));
    expect(r.sameLayer).toBe(true);
    expect([r.up, r.down]).toEqual([0, 0]);   // was [1,1]: an extra level at each end
    expect([r.dx, r.dy]).toEqual([3, -3]);
    expect(r.dt).toBe(4);
  });

  it('one layer out from the selection is a step across then a descent', () => {
    // zoomed out by one: the trace cell is dx,dy away and the selection is one
    // level below it
    const r = Address.relative(A([9, 9, 0], [10, 10, 0]),
                               A([9, 9, 0], [13, 7, 0], [700, 860, 5]));
    expect([r.up, r.down]).toEqual([0, 1]);
    expect([r.dx, r.dy]).toEqual([3, -3]);
  });

  it('deeper along the same path is pure descent', () => {
    const r = Address.relative(A([1, 2, 0]), A([1, 2, 0], [500, 600, 7]));
    expect(r.up).toBe(0);
    expect(r.down).toBe(1);
    expect([r.dx, r.dy]).toEqual([0, 0]);
  });

  it('a divergence above shows as up, across, down', () => {
    const r = Address.relative(A([1, 2, 0], [10, 10, 0], [4, 4, 0]),
                               A([1, 2, 0], [12, 10, 0]));
    expect(r.level).toBe(1);
    expect(r.up).toBe(1);           // from index 2 up to LEVEL 1
    expect(r.down).toBe(0);         // the target is already at level 1
    expect([r.dx, r.dy]).toEqual([2, 0]);
  });

  it('the same cell at a different moment is still the same cell', () => {
    // Matching on x,y only: a selection must not become unreachable because the
    // clock moved on after it was made.
    const r = Address.relative(A([1, 2, 0], [10, 10, 5]), A([1, 2, 900], [10, 10, 5]));
    expect(r.same).toBe(true);
    expect(r.up).toBe(0); expect(r.down).toBe(0);
  });
});

describe('rebasing stored addresses when a head is invented', () => {
  it('a selection keeps its level when ancestry is constructed above it', () => {
    // Inventing a head shifts every index by one. If only the position is
    // rebased, the prefix test compares level -1 against level 0 and the
    // selection appears to vanish: it read "level 0, shadow only" instead of
    // "level 1, trace".
    const here = new Address([{ x: 5, y: 6, t: 0 }], 100, 200, 0);
    const sel = here.clone(); sel.descend();          // select a cell in this layer
    expect(sel.digits.length).toBe(2);

    const head = { x: 42, y: 43, t: 0 };
    here.prepend(head); here.ascend();                // zoom out past the root
    sel.prepend(head);                                // ...and rebase the selection

    expect(here.digits.length).toBe(1);
    expect(sel.digits.length).toBe(3);                // one level deeper than before
    // prefix still agrees, so the selection is on the path from here
    const r = Address.relative(here.clone(), sel);
    expect(r.up).toBe(0);
    expect(r.down).toBe(2);
  });

  it('without rebasing, the prefix comparison is meaningless', () => {
    const here = new Address([{ x: 5, y: 6, t: 0 }], 100, 200, 0);
    const sel = here.clone(); sel.descend();
    here.prepend({ x: 42, y: 43, t: 0 }); here.ascend();
    // sel NOT rebased: its digit 0 is the old root, here's digit 0 is the head
    expect(Address.commonPrefix(here, sel)).toBe(0);
  });
});

describe('the canonical way to write a place', () => {
  it('is the breadcrumb format, and round-trips', () => {
    const a = new Address([{ x: 1024, y: 1024, t: 0 }], 23.4, 42.6, 123.7);
    expect(a.toPath(0)).toBe('0:(1024,1024,0),(23,42,123)');

    const back = Address.fromPath('0:(1024,1024,0),(23,42,123)');
    expect(back.rootLevel).toBe(0);
    expect(back.zoom).toBe(0);
    expect(back.address.digits).toEqual([{ x: 1024, y: 1024, t: 0 }]);
    // it names a CELL, so you land in the middle of it rather than on a corner
    expect(back.address.fineX).toBe(23.5);
    expect(back.address.fineY).toBe(42.5);
    expect(back.address.fineT).toBe(123);
  });

  it('the root label carries invented ancestry', () => {
    const a = new Address([{ x: 9, y: 9, t: 1 }, { x: 5, y: 5, t: 2 }], 0, 0, 0);
    expect(a.toPath(-3)).toBe('-3:(9,9,1),(5,5,2),(0,0,0)');
    expect(Address.fromPath('-3:(9,9,1),(5,5,2),(0,0,0)').rootLevel).toBe(-3);
  });

  it('zoom rides along so a pasted path restores the view it was copied from', () => {
    const a = new Address([{ x: 1, y: 2, t: 3 }], 4, 5, 6);
    expect(a.toPath(0, 0.5124)).toBe('0:(1,2,3),(4,5,6) @0.5124');
    expect(Address.fromPath('0:(1,2,3),(4,5,6) @0.5124').zoom).toBeCloseTo(0.5124, 6);
    expect(Address.fromPath('0:(1,2,3),(4,5,6)').zoom).toBe(0);
    expect(Address.fromPath('0:(1,2,3),(4,5,6) @9').zoom).toBe(0.9995);
  });

  it('returns null on anything odd rather than throwing', () => {
    // A path is typed and pasted by hand, so half-finished input is the normal
    // case, not an error.
    for (const bad of ['', 'nonsense', '0:', '0:(1,2,3)', '(1,2,3),(4,5,6)',
                       '0:(1,2),(4,5,6)', '0:(a,b,c),(4,5,6)', null, undefined, 42])
      expect(Address.fromPath(bad), JSON.stringify(bad)).toBeNull();
  });

  it('wraps out-of-range digits instead of rejecting them', () => {
    const r = Address.fromPath('0:(2048,-1,35328),(0,0,0)');
    expect(r.address.digits[0]).toEqual({ x: 0, y: 2047, t: 0 });
  });
});

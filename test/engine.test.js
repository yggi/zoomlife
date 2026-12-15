import { describe, it, expect } from 'vitest';
import * as HL from '../src/lib/hashlife-ta.js';
import { decodeRLE, blocks, EXPECTED } from '../src/lib/blocks.js';
import { ON_RLE, OFF_RLE, BOX, PITCH } from '../src/lib/otca-data.js';
import { renderFrame, packBits, PHASE_STEP, FRAMES_PER_PERIOD, CENTRE } from '../src/lib/engine.js';
import { buildPatchLocal as buildPatch } from '../src/lib/shell.js';

const pop = (a) => { let n = 0; for (let i = 0; i < a.length; i++) n += a[i]; return n; };

describe('embedded data', () => {
  it('phase step divides the period exactly', () => {
    expect(35328 % PHASE_STEP).toBe(0);
    expect(FRAMES_PER_PERIOD).toBe(69);
    // one set bit: hashlife cost tracks the popcount of the step
    expect(PHASE_STEP.toString(2).split('').filter((b) => b === '1').length).toBe(1);
  });

  it('RLE round-trips to the right populations', () => {
    expect(pop(decodeRLE(ON_RLE, BOX, BOX))).toBe(EXPECTED.tileOnPop);
    expect(pop(decodeRLE(OFF_RLE, BOX, BOX))).toBe(EXPECTED.tileOffPop);
  });

  it('ON and OFF agree within 10 cells of the border', () => {
    const on = decodeRLE(ON_RLE, BOX, BOX), off = decodeRLE(OFF_RLE, BOX, BOX);
    let diff = 0;
    for (let y = 0; y < BOX; y++)
      for (let x = 0; x < BOX; x++) {
        const d = Math.min(x, y, BOX - 1 - x, BOX - 1 - y);
        if (d < 10 && on[y * BOX + x] !== off[y * BOX + x]) diff++;
      }
    // this is what makes every aligned block one of exactly two bitmaps
    expect(diff).toBe(0);
  });

  it('derives the two aligned blocks', () => {
    const b = blocks();
    expect(pop(b.on)).toBe(EXPECTED.onPop);
    expect(pop(b.off)).toBe(EXPECTED.offPop);
  });
});

describe('hashlife (typed array)', () => {
  it('a glider is exact at every step size', () => {
    const W = 16, c = new Uint8Array(W * W);
    [[1, 0], [2, 1], [0, 2], [1, 2], [2, 2]].forEach(([x, y]) => { c[(y + 6) * W + x + 6] = 1; });
    const { node } = HL.fromGrid(c, W, W);
    for (const k of [1, 2, 7, 64, 1000, 4096, 8832]) {
      const { node: a, ox, oy } = HL.advance(node, 4 * k);
      let seen = 0;
      for (let y = -4; y < W + 4; y++)
        for (let x = -4; x < W + 4; x++) {
          const v = HL.getCell(a, x + k - ox, y + k - oy);
          seen += v;
          if (x >= 0 && x < W && y >= 0 && y < W) expect(v).toBe(c[y * W + x]);
        }
      expect(seen).toBe(5);
    }
  });

  it('blit agrees with getCell', () => {
    const W = 32, c = new Uint8Array(W * W);
    let s = 1;
    for (let i = 0; i < c.length; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; c[i] = (s >> 16) & 1; }
    const { node } = HL.fromGrid(c, W, W);
    const { node: a, ox, oy } = HL.advance(node, 8);
    const out = new Uint8Array(24 * 24);
    HL.blit(a, ox, oy, out, 4, 4, 24, 24);
    for (let y = 0; y < 24; y++)
      for (let x = 0; x < 24; x++)
        expect(out[y * 24 + x]).toBe(HL.getCell(a, 4 + x - ox, 4 + y - oy));
  });
});

describe('shell', () => {
  const states = [[0, 0, 0], [1, 1, 1], [0, 0, 0]];   // blinker

  it('assembles a 64x64 patch cheaply via node sharing', () => {
    const before = HL.cacheSize();
    buildPatch(states);
    // 131072^2 cells from two shared level-11 nodes
    expect(HL.cacheSize() - before).toBeLessThan(20000);
  });

  it('emulates Life: the blinker oscillates across periods', () => {
    const root = buildPatch(states);
    const win = new Uint8Array(128 * 128);
    const readAt = (node, ox, oy, i, j) => {
      win.fill(0);
      HL.blit(node, ox, oy, win, i * PITCH + 960, j * PITCH + 960, 128, 128);
      return pop(win) > 100 ? 1 : 0;
    };
    const grid = (k) => {
      const { node, ox, oy } = HL.advance(root, k * 35328);
      return [-1, 0, 1].map((dj) =>
        [-1, 0, 1].map((di) => readAt(node, ox, oy, CENTRE + di, CENTRE + dj)).join(''));
    };
    // display lags the state by one period, so period 1 shows generation 0
    expect(grid(1)).toEqual(['000', '111', '000']);
    expect(grid(2)).toEqual(['010', '010', '010']);
    expect(grid(3)).toEqual(['000', '111', '000']);
  }, 120_000);

  it('renders a frame and packs to bits losslessly', () => {
    const root = buildPatch(states);
    const w = 256, h = 256;
    const bytes = new Uint8Array(w * h);
    renderFrame(root, 12, bytes, w, h);
    const bits = packBits(bytes, new Uint8Array((w * h) >> 3));
    for (let i = 0; i < w * h; i++) expect((bits[i >> 3] >> (i & 7)) & 1).toBe(bytes[i]);
  }, 60_000);
});

describe('main-thread fallback', () => {
  it('the shim satisfies the Worker contract and renders frames', async () => {
    const { spawnShellWorker } = await import('../src/lib/spawn-main.js');
    const { worker, strategy } = await spawnShellWorker();
    expect(strategy).toBe('main-thread');
    const rpc = (msg, until) => new Promise((res, rej) => {
      const h = (e) => {
        if (e.data.type === 'error') { worker.removeEventListener('message', h); rej(new Error(e.data.message)); return; }
        if (e.data.type === until) { worker.removeEventListener('message', h); res(e.data); }
      };
      worker.addEventListener('message', h);
      worker.postMessage(msg);
    });
    const { prepareBlocks } = await import('../src/lib/shell.js');
    const blk = prepareBlocks();
    const ready = await rpc({ type: 'init', states: [[0,0,0],[1,1,1],[0,0,0]], w: 128, h: 128,
      blockOn: blk.on.buffer, blockOff: blk.off.buffer, warm: false }, 'ready');
    expect(ready.mainThread).toBe(true);
    expect(ready.framesPerPeriod).toBe(69);
    const fr = await rpc({ type: 'frame', f: 12 }, 'frame');
    expect(fr.bits.byteLength).toBe((128 * 128) >> 3);
    expect(fr.mode).toBe('main');
    worker.terminate();
  }, 60_000);
});

describe('warm-up ladder', () => {
  it('spreads the first-step cost instead of paying it in one task', async () => {
    const HL = await import('../src/lib/hashlife-ta.js');
    const { warmupSchedule, warmStep, PHASE_STEP } = await import('../src/lib/engine.js');
    const { buildPatchLocal: buildPatch } = await import('../src/lib/shell.js');
    const root = buildPatch([[0,0,0],[1,1,1],[0,0,0]]);
    const ladder = warmupSchedule(1.5);
    expect(ladder[0]).toBe(1);
    expect(ladder[ladder.length - 1]).toBe(PHASE_STEP);
    // strictly increasing, and every rung below the step
    for (let i = 1; i < ladder.length; i++) expect(ladder[i]).toBeGreaterThan(ladder[i - 1]);
    let worst = 0;
    for (const g of ladder) {
      const t = performance.now();
      warmStep(root, g);
      worst = Math.max(worst, performance.now() - t);
    }
    // after the ladder, no later frame should be the dominant cost
    let frameWorst = 0;
    for (let f = 1; f < 69; f++) {
      const t = performance.now();
      warmStep(root, f * PHASE_STEP);
      frameWorst = Math.max(frameWorst, performance.now() - t);
    }
    expect(frameWorst).toBeLessThan(worst);
  }, 120_000);
});

describe('zoom seam', () => {
  it('four canonical children, transitions in the SECOND period', async () => {
    const { Seam, CHILD_KINDS, PERIOD } = await import('../src/lib/seam.js');
    const seam = await Seam.create(() => Promise.resolve());
    seam.lock(1025, 1035);
    seam.setParentGen(12, 1);

    // Stable kinds hold; transitional kinds move. The transition lives at
    // ~1.18 periods, which is why rendering in [0,T) never showed one.
    const at = (f) => { seam.setChildBoards(f, 512); return Object.fromEntries(
      CHILD_KINDS.map((k) => [k, seam.pop(k)])); };
    const a = at(0.0), mid = at(0.18), b = at(0.5);
    expect(Math.abs(a.offoff - b.offoff)).toBeLessThan(2000);   // stable
    expect(Math.abs(a.onon - b.onon)).toBeLessThan(2000);       // stable
    expect(a.offon).toBeLessThan(30000);                        // starts OFF
    expect(b.offon).toBeGreaterThan(50000);                     // ends ON
    expect(a.onoff).toBeGreaterThan(50000);                     // starts ON
    expect(b.onoff).toBeLessThan(30000);                        // ends OFF
    // genuinely mid-transition, not a jump
    expect(mid.offon).toBeGreaterThan(a.offon + 5000);
    expect(mid.offon).toBeLessThan(b.offon - 5000);
  }, 240_000);

  it('state is read from the slot that dominates the displayed blend', async () => {
    const { Seam } = await import('../src/lib/seam.js');
    const seam = await Seam.create(() => Promise.resolve());
    const L = seam.lock(1025, 1035);
    // Reading slot 0 while showing a blend is what made the readout say OFF
    // over a cell that looked lit.
    for (const g of [12.2, 12.8]) {
      seam.setParentGen(g, 1);
      const dom = (g % 1) < 0.5 ? seam.P[0].buf : seam.P[1].buf;
      expect(seam.state).toBe(dom[L.target.y * L.side + L.target.x]);
    }
  }, 120_000);

  it('the rate law holds SCREEN speed constant on the visible layer', async () => {
    const T = 35328, P = 2048, V = 0.012;
    const rp = (z, tile) => {
      const across = Math.pow(P, 1 - z);
      return Math.exp(Math.log(V * across) * (1 - tile) + Math.log(V * across * P / T) * tile);
    };
    const screen = (z) => rp(z, 0) / Math.pow(P, 1 - z);
    expect(screen(0.25) / screen(0)).toBeCloseTo(1, 3);
    expect(screen(0.5) / screen(0)).toBeCloseTo(1, 3);
    expect(rp(1, 1) * T / Math.pow(P, 1)).toBeCloseTo(screen(0), 3);
  });

  it('the render step adapts and always divides the period', async () => {
    const { pickStep } = await import('../src/lib/seam.js');
    expect(pickStep(24.6)).toBe(4);
    expect(pickStep(868220)).toBe(512);
    for (const r of [1, 10, 100, 1000, 1e5]) expect(35328 % pickStep(r)).toBe(0);
  });
});

describe('Seam after the address refactor: boards only, no coordinates', () => {
  it('pushBoard / popBoard is a stack of roots, and every board below the top is canonical', async () => {
    const { Seam, CHILD_KINDS } = await import('../src/lib/seam.js');
    const seam = await Seam.create(() => Promise.resolve());
    seam.lock(1024, 1024);
    seam.setParentGen(12.4, 1); seam.setChildBoards(12.4, 512);

    const top = seam.boardRoot;
    const kind = seam.pushBoard(1024.5, 1024.5);
    expect(CHILD_KINDS).toContain(kind);
    expect(seam.depth).toBe(1);
    // descent allocates no new hashlife patch — the tower renders from four
    expect(seam.boardRoot).toBe(seam.kidRoot[kind]);

    expect(seam.popBoard()).toBe(true);
    expect(seam.depth).toBe(0);
    expect(seam.boardRoot).toBe(top);          // exactly what we left
  }, 240_000);

  it('reports when there is nothing above rather than guessing', async () => {
    const { Seam } = await import('../src/lib/seam.js');
    const seam = await Seam.create(() => Promise.resolve());
    seam.lock(1024, 1024);
    seam.setParentGen(12.4, 1); seam.setChildBoards(12.4, 512);
    expect(seam.popBoard()).toBe(false);       // the caller must invent one
  }, 240_000);

  it('an invented ancestor contains a cell of the kind we came from', async () => {
    const { Seam } = await import('../src/lib/seam.js');
    const seam = await Seam.create(() => Promise.resolve());
    seam.lock(1024, 1024);
    seam.setParentGen(12.4, 1); seam.setChildBoards(12.4, 512);
    const kindBefore = seam.boardKind;

    const ev = seam.inventAncestor();
    expect(ev).toHaveProperty('x'); expect(ev).toHaveProperty('t');
    seam.setParentGen(ev.t, 1);
    // Descending from the invented cell must return the board we came from, or
    // the round trip would not close.
    expect(seam.kindAt(ev.x, ev.y)).toBe(kindBefore);
  }, 240_000);

  it('invented ancestors vary and favour the border', async () => {
    const { Seam } = await import('../src/lib/seam.js');
    const S = 2048, c = S >> 1;
    const seam = await Seam.create(() => Promise.resolve());
    seam.lock(1024, 1024);
    seam.setParentGen(12.4, 1); seam.setChildBoards(12.4, 512);
    const seen = new Set(); const border = [];
    for (let i = 0; i < 12; i++) {
      const ev = seam.inventAncestor();
      seen.add(`${ev.x},${ev.y}`);
      border.push(Math.max(Math.abs(ev.x - c), Math.abs(ev.y - c)) / c);
    }
    expect(seen.size).toBeGreaterThan(6);
    expect(border.reduce((a, b) => a + b, 0) / border.length).toBeGreaterThan(0.6);
  }, 240_000);
});

describe('starting position', () => {
  it('finds gliders — isolated 5-cell objects in a 3x3 box', async () => {
    const { Seam } = await import('../src/lib/seam.js');
    const S = 2048;
    const seam = await Seam.create(() => Promise.resolve());
    // a hand-placed glider must be found, and a block must not
    const buf = new Uint8Array(S * S);
    const put = (x, y) => { buf[y * S + x] = 255; };
    [[1, 0], [2, 1], [0, 2], [1, 2], [2, 2]].forEach(([x, y]) => put(500 + x, 500 + y));
    [[0, 0], [1, 0], [0, 1], [1, 1]].forEach(([x, y]) => put(900 + x, 900 + y));
    const g = seam.findGliders(buf);
    expect(g.length).toBe(1);                       // the block is 4 cells, not 5
    expect(g[0].x).toBe(501); expect(g[0].y).toBe(501);   // centre of the 3x3 box
  }, 120_000);

  it('starts on a glider when one is in flight, and varies between runs', async () => {
    const { Seam } = await import('../src/lib/seam.js');
    const seam = await Seam.create(() => Promise.resolve());
    seam.lock(1024, 1024);
    seam.setParentGen(12, 1);
    const first = seam.findStart(1024, 1024);
    expect(first.on).toBe('glider');
    expect(first.gliders).toBeGreaterThan(1);
    // a fixed start meant every session opened on the same view
    const seen = new Set();
    for (let i = 0; i < 8; i++) {
      const r = seam.findStart(1024, 1024);
      seen.add(`${r.centreX.toFixed(6)},${r.centreY.toFixed(6)}`);
    }
    expect(seen.size).toBeGreaterThan(3);
  }, 240_000);
});

describe('per-level records', () => {
  it('describes every level of an address, cell and layer together', async () => {
    const { Seam, CHILD_KINDS } = await import('../src/lib/seam.js');
    const seam = await Seam.create(() => Promise.resolve());
    seam.lock(1024, 1024);
    seam.setParentGen(12, 1);

    const digits = [{ x: 1033, y: 1032, t: 12 }];
    const info = seam.levelInfo(digits, { x: 500.5, y: 600.5, t: 14131.2 });

    // one record per event: the stored digits plus the live one
    expect(info.length).toBe(2);
    expect(info[0]).toMatchObject({ x: 1033, y: 1032, t: 12 });
    expect(info[1]).toMatchObject({ x: 500, y: 600, t: 14131 });

    for (const lv of info) {
      expect(CHILD_KINDS).toContain(lv.kind);
      expect(lv.env.length).toBe(25);
      // the middle of the window IS the cell the record is about
      expect(lv.env[12] ? 1 : 0).toBe(lv.now);
      // and the kind is exactly the pair
      expect(lv.kind).toBe(CHILD_KINDS[lv.now * 2 + lv.next]);
    }
  }, 240_000);

  it('reads a window, not a board', async () => {
    // 5x5 cells rather than 2048x2048: the surroundings of eight levels must
    // not cost eight full renders.
    const { Seam } = await import('../src/lib/seam.js');
    const seam = await Seam.create(() => Promise.resolve());
    seam.lock(1024, 1024);
    seam.setParentGen(12, 1);
    seam.levelInfo([{ x: 1033, y: 1032, t: 12 }], { x: 500, y: 600, t: 0 });  // warm

    const t0 = Date.now();
    const deep = Array.from({ length: 6 }, (_, i) => ({ x: 500 + i, y: 600, t: i }));
    const info = seam.levelInfo(deep, { x: 100, y: 100, t: 0 });
    expect(info.length).toBe(7);
    expect(Date.now() - t0).toBeLessThan(4000);
  }, 240_000);

  it('the surroundings really are the neighbourhood', async () => {
    const { Seam } = await import('../src/lib/seam.js');
    const seam = await Seam.create(() => Promise.resolve());
    seam.lock(1024, 1024);
    seam.setParentGen(12, 1);
    const [lv] = seam.levelInfo([{ x: 1033, y: 1032, t: 12 }], { x: 0, y: 0, t: 0 });
    // the centre column of the window matches the board read cell by cell
    for (let dy = -2; dy <= 2; dy++) {
      const want = seam.P[0].buf[(1032 + dy) * 2048 + 1033] ? 1 : 0;
      expect(lv.env[(dy + 2) * 5 + 2] ? 1 : 0).toBe(want);
    }
  }, 240_000);
});

describe('level records are read at the generation they are at', () => {
  it('does not borrow the renderer buffers, which hold other generations', async () => {
    // c1[k].a sits at a generation quantised to the render STEP and .b a whole
    // step later — 2 at 20 gen/s, 512 when flying. Borrowing them made `now`
    // the state at some nearby generation and `next` the state a step after
    // that, so one cell could read OFF-to-ON from one row and OFF-to-OFF from
    // another. The caller throttles instead.
    const { Seam, pickStep } = await import('../src/lib/seam.js');
    expect(pickStep(20)).toBeGreaterThan(1);          // the step is never 1 in practice
    expect(pickStep(200)).toBeGreaterThan(1);

    const seam = await Seam.create(() => Promise.resolve());
    seam.lock(1024, 1024);
    seam.setParentGen(12.4, 1);
    const r = seam.setChildBoards(12.4, 512);
    expect(r.gen % 512).toBe(0);                      // quantised, not at floor(fineT)

    const digits = [{ x: 1033, y: 1032, t: 12 }];
    // asking twice for the same place gives the same answer, whatever the
    // renderer happens to be holding
    const a = seam.levelInfo(digits, { x: 500, y: 600, t: r.gen + 37 });
    seam.setChildBoards(12.9, 8);
    const b = seam.levelInfo(digits, { x: 500, y: 600, t: r.gen + 37 });
    expect(b.map((l) => l.kind)).toEqual(a.map((l) => l.kind));
    expect([...b[1].env]).toEqual([...a[1].env]);
  }, 240_000);

  it('a level record answers for its own generation and the next one', async () => {
    const { Seam, CHILD_KINDS } = await import('../src/lib/seam.js');
    const seam = await Seam.create(() => Promise.resolve());
    seam.lock(1024, 1024);
    seam.setParentGen(12, 1);
    const [lv] = seam.levelInfo([{ x: 1033, y: 1032, t: 12 }], { x: 0, y: 0, t: 0 });
    expect(lv.kind).toBe(CHILD_KINDS[lv.now * 2 + lv.next]);
    expect(lv.env[12] ? 1 : 0).toBe(lv.now);
  }, 240_000);
});

describe('the board stack follows the address', () => {
  it('a board is the interior of the state its cell has NOW', async () => {
    // The stack was fixed at the moment of descent and never revisited, so once
    // a stored digit's clock carried, the cell above changed state and the
    // board on screen was the interior of a state that cell no longer had —
    // which is how the map and the minimap came to disagree.
    const { Seam } = await import('../src/lib/seam.js');
    const T = 35328;
    const seam = await Seam.create(() => Promise.resolve());
    seam.lock(1024, 1024);

    // digits.length = depth + 1, so three digits mean two descents
    const d0 = { x: 1033, y: 1032, t: 12 };
    const d1 = { x: 1947, y: 512, t: 5 };
    const d2 = { x: 1267, y: 1435, t: 26755 };
    const walk = (digits) => {
      while (seam.depth > 0) seam.popBoard();
      for (let i = 0; i < digits.length - 1; i++) {
        seam.setParentGen(digits[i].t + digits[i + 1].t / T, 1);
        seam.pushBoard(digits[i].x, digits[i].y);
      }
    };
    const boardFor = (digits) => seam.levelInfo(digits, { x: 0, y: 0, t: 0 })[2].root;

    walk([d0, d1, d2]);
    const frozen = seam.boardRoot;
    expect(frozen).toBe(boardFor([d0, d1, d2]));      // right at the moment of descent

    // as d1's clock advances its cell changes state, so the interior changes too
    let stale = 0;
    for (const t of [6, 7, 8, 9]) {
      const digits = [d0, { ...d1, t }, d2];
      const want = boardFor(digits);
      if (frozen !== want) stale++;                   // the frozen stack is now wrong
      walk(digits);
      expect(seam.boardRoot, `rebuild at t=${t}`).toBe(want);
    }
    expect(stale, 'this cell never changes state; pick another').toBeGreaterThan(0);
  }, 240_000);
});

describe('descending enters the cell we are in', () => {
  it('the incremental descent and a rebuild from the address agree', async () => {
    // `centreX = board.x + fineX / P`: `board` indexes the current board and
    // `fine` indexes the child inside it. Descending on `fine` opened the
    // interior of an unrelated cell, so the map changed content at the level
    // boundary while everything derived from the address stayed put.
    const { Seam } = await import('../src/lib/seam.js');
    const { Address } = await import('../src/lib/address.js');
    const T = 35328;
    const seam = await Seam.create(() => Promise.resolve());
    seam.lock(1024, 1024);
    const addr = new Address([{ x: 1024, y: 1024, t: 12 }], 168.5, 133.5, 10.4);

    for (let i = 0; i < 2; i++) {
      seam.setParentGen(addr.boardGen, 1);          // a frame renders before each crossing
      seam.pushBoard(addr.board.x, addr.board.y);
      addr.descend();
    }
    const incremental = seam.boardRoot, incDepth = seam.depth;

    while (seam.depth > 0) seam.popBoard();
    for (let i = 0; i < addr.digits.length - 1; i++) {
      const h = addr.digits[i], b = addr.digits[i + 1];
      seam.setParentGen(h.t + b.t / T, 1);
      seam.pushBoard(h.x, h.y);
    }
    expect(seam.depth).toBe(incDepth);
    expect(seam.boardRoot).toBe(incremental);

    // and the old convention really did land somewhere else
    while (seam.depth > 0) seam.popBoard();
    const wrong = new Address([{ x: 1024, y: 1024, t: 12 }], 168.5, 133.5, 10.4);
    for (let i = 0; i < 2; i++) {
      seam.setParentGen(wrong.boardGen, 1);
      seam.pushBoard(wrong.fineX, wrong.fineY);
      wrong.descend();
    }
    expect(seam.boardRoot).not.toBe(incremental);
  }, 240_000);
});

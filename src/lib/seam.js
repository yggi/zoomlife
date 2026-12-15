// seam.js — the two sides of one zoom seam.
//
// The key structural fact this demo exists to show: THERE IS NO SEPARATE STATE
// FIELD. A cell of the level-(l+1) board IS a level-l metacell, and its value
// IS that metacell's state. So the field of child states across a parent is
// exactly the parent's rendered interior — no tower query, no second data path.
//
// Bootstrapping the top 3x3 is arbitrary here (a blinker). In the full system
// the tower supplies it from the adic anchor; for a static seam it does not
// matter, because everything below is derived from the render above.
//
// Both sides are shown at the same frame index. In the real tower the child's
// phase is the next digit down in base 35328, so it advances 35328x slower;
// fixing them together is a simplification of this demo, not of the model.

import { buildPatch, renderFrame, renderGen, CENTRE, PITCH } from './engine.js';
import { prepareBlocksAsync } from './shell.js';

export const SIDE = PITCH;               // 2048: one whole metacell interior

/**
 * MEASURED, and it shapes the whole demo: with the target cell ON, the child's
 * interior differs from the parent's by **14 cells out of 4 194 304**. A
 * metacell's interior is determined almost entirely by its own state; the
 * neighbours contribute only the signal traffic in flight.
 *
 * Two consequences. The crossfade is trivially seamless when child state ==
 * parent state — there is nothing to blend between. And the user gets no
 * feedback that they zoomed at all, so the demo needs either a debug tint or an
 * OFF target. Zooming into an OFF cell is the visible case: interior population
 * 22 015 against 63 726, sparse against dense.
 */

/** Search near the centre for a cell of the requested state. */
export function pickTarget(interior, w, h, want = 1) {
  const at = (x, y) => interior[y * w + x];
  const cx = w >> 1, cy = h >> 1;
  let best = null;
  for (let r = 0; r < 400 && !best; r++) {
    for (let dy = -r; dy <= r && !best; dy++) {
      for (let dx = -r; dx <= r && !best; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = cx + dx, y = cy + dy;
        if (x < 2 || y < 2 || x >= w - 2 || y >= h - 2) continue;
        if (at(x, y) !== want) continue;
        let n = 0;
        for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) n += at(x + i, y + j);
        // For an OFF target prefer a neighbourhood with several live cells: the
        // child is then an OFF metacell that is actively receiving signals,
        // rather than one sitting in a dead region with nothing to show.
        if (want ? (n >= 2 && n <= 7) : (n >= 3)) best = { x, y, neighbourhood: n };
      }
    }
  }
  return best || { x: cx, y: cy, neighbourhood: -1 };
}

export function statesAround(interior, w, tx, ty) {
  const s = [];
  for (let j = -1; j <= 1; j++) {
    const row = [];
    for (let i = -1; i <= 1; i++) row.push(interior[(ty + j) * w + (tx + i)]);
    s.push(row);
  }
  return s;
}

export const PERIOD = 35328;
// Display buffers store live cells as 255, not 1, so the GPU mip chain survives.
export const LIVE = 255;
const MAX_STEP = 512;            // 2^9, the largest power of two dividing PERIOD

/** Adaptive render step: fixed at 512 the child froze at x2048 (one render per
 *  8.5 s) and thrashed at x1 (1656 crossings/s for something not on screen). */
export const pickStep = (ratePerSec, rendersPerSec = 8) =>
  Math.min(MAX_STEP, Math.max(1,
    Math.pow(2, Math.round(Math.log2(Math.max(1, ratePerSec / rendersPerSec))))));

/**
 * FOUR canonical children, not one per target.
 *
 * Every visible cell should open into its own child, not just the tapped one.
 * That is affordable because of a measurement from much earlier: an ON
 * metacell's interior differs from its parent's by 14 cells out of 4 194 304.
 * The interior is set by the cell's OWN state; neighbours contribute only
 * signal traffic. So there are effectively four interiors, indexed by what the
 * cell is doing between this generation and the next:
 *
 *   OFF->OFF   OFF->ON   ON->OFF   ON->ON
 *
 * and the two transitional ones are what makes a switching cell show its
 * display grid building up or running out.
 *
 * PHASE OFFSET: that transition happens in the SECOND period, not the first.
 * Measured on a dying cell, interior population holds ~64k through 1.0T then
 * falls to 22k between 1.14T and 1.22T; a born cell rises over the same window.
 * The state register flips at the period boundary and the display follows one
 * period later. So the child is rendered at PERIOD + frac*PERIOD — rendering in
 * [0,T) is why no transition was ever visible.
 */
export const CHILD_KINDS = ['offoff', 'offon', 'onoff', 'onon'];
const KIND_STATES = {
  offoff: [[0, 0, 0], [0, 0, 0], [0, 0, 0]],   // stays OFF
  offon:  [[0, 1, 0], [1, 0, 1], [0, 0, 0]],   // 3 neighbours -> born
  onoff:  [[0, 0, 0], [1, 1, 0], [0, 0, 0]],   // 1 neighbour  -> dies
  onon:   [[0, 0, 0], [1, 1, 1], [0, 0, 0]],   // 2 neighbours -> survives
};

export class Seam {
  constructor(blocks) {
    this.blk = blocks;
    this.parentRoot = null;
    // The board currently being viewed, and how we got here. Descending swaps
    // the board for the canonical child of the cell entered; ascending pops.
    // Below the top, every board IS one of the four canonical children, so no
    // new hashlife work is needed per level — the tower renders from 4 textures
    // however deep you go.
    this.boardRoot = null; this.boardOffset = 0; this.roots = [];
    this.boardKind = 'onon';        // what the current board represents
    this.reps = null;               // representative cell per kind, for synthesis
    this.tmpA = null; this.tmpB = null;
    this.tx = SIDE >> 1; this.ty = SIDE >> 1;
    this.parentStep = 1;
    this.P = [0, 1].map(() => ({ buf: new Uint8Array(SIDE * SIDE), gen: -1 }));
    this.kidRoot = {};
    // TWO tiling levels below the board.
    //
    // With the board holding the level the viewer is INSIDE, the viewport at
    // low zoom covers the whole board, so a corner needs four boards and only
    // one exists — the toggling. Anchoring the board one level up instead makes
    // the viewport at most ONE board cell wide, so panning has 2048x headroom
    // and the corner case cannot arise at any depth. The cost is a second
    // tiling stage: board cell -> its interior (level -1) -> that interior's
    // cells' interiors (level -2).
    //
    // Only the kinds actually on screen are rendered. Since the viewport spans
    // at most one board cell, that is usually one kind, occasionally four at a
    // cell corner — so this costs about what one board cost before.
    this.c1 = {};   // level -1 boards, per kind, at two generations
    this.c2 = {};   // level -2 boards, per state, at one generation
    for (const k of CHILD_KINDS)
      this.c1[k] = { a: new Uint8Array(SIDE * SIDE), b: new Uint8Array(SIDE * SIDE), gen: -1 };
    // All FOUR at level -2 as well. Two was a simplification made when stage 2
    // only ever appeared where a cell was about a pixel wide; with the detail
    // handover at 2-24 px it is fully on by ~x50, where a switching cell is tens
    // of pixels across and its collapse is the thing worth seeing.
    for (const k of CHILD_KINDS)
      this.c2[k] = { buf: new Uint8Array(SIDE * SIDE), gen: -1 };
    this.state = 0; this.stateNext = 0;   // board cell under the lock target
  }

  static async create(yieldFn, onLog = () => {}) {
    const { prepareBlocksAsync } = await import('./shell.js');
    onLog('decoding RLE, deriving blocks…');
    const blk = await prepareBlocksAsync(yieldFn, (p) => onLog(`  ${p.label} ${p.i + 1}/${p.of}`));
    return new Seam(blk);
  }

  lock(x = SIDE >> 1, y = SIDE >> 1, topStates = [[0, 0, 0], [1, 1, 1], [0, 0, 0]]) {
    if (!this.parentRoot) {
      this.parentRoot = buildPatch(topStates, this.blk.on, this.blk.off);
      if (!this.boardRoot) this.boardRoot = this.parentRoot;
    }
    this.tx = Math.min(SIDE - 2, Math.max(1, Math.floor(x)));
    this.ty = Math.min(SIDE - 2, Math.max(1, Math.floor(y)));
    // No slot invalidation: now that every cell tiles into a canonical child,
    // the target only drives the marker and the readout. Selecting a cell is
    // free, which is what makes tap-to-select survive alongside drag-to-pan.
    return { target: { x: this.tx, y: this.ty }, side: SIDE };
  }

  /** Parent slots bracket `gen`; returns the dissolve fraction. */
  setParentGen(gen, step = this.parentStep) {
    this.parentStep = Math.max(1, Math.round(step));
    const q = Math.floor(gen / this.parentStep) * this.parentStep;
    const changed = [];
    const want = [q, q + this.parentStep];
    if (this.P[1].gen === want[0]) { const t = this.P[0]; this.P[0] = this.P[1]; this.P[1] = t; changed.push(0, 1); }
    for (const i of [0, 1]) {
      if (this.P[i].gen === want[i]) continue;
      renderGen(this.boardRoot, this.boardOffset + want[i], this.P[i].buf, SIDE, SIDE, 0, 0, LIVE);
      this.P[i].gen = want[i];
      if (!changed.includes(i)) changed.push(i);
    }
    const t = (gen - q) / this.parentStep;
    // Read the state from the slot that DOMINATES the displayed image. Reading
    // slot 0 while showing a blend is what made the readout say OFF over a cell
    // that looked lit.
    const src = t < 0.5 ? this.P[0].buf : this.P[1].buf;
    this.state = src[this.ty * SIDE + this.tx] ? 1 : 0;
    this.stateNext = this.P[1].buf[this.ty * SIDE + this.tx] ? 1 : 0;
    return { t, changed, gen: q };
  }

  /**
   * Level -1 boards: the interiors of the board's own cells, at two
   * generations so their cells' transitions can be read. `kinds` lists which
   * are on screen; the rest are left stale and contribute nothing.
   *
   * The clock descends by the identity established earlier: one generation of
   * a level IS one full period of the level below, so g1 = frac(g0) * PERIOD,
   * and the display transition lives in the second period.
   */
  setChildBoards(g0, step = MAX_STEP, kinds = CHILD_KINDS) {
    this.ensureKids();
    const st = Math.max(1, Math.round(step));
    const g1 = (((g0 % 1) + 1) % 1) * PERIOD;
    const q = Math.floor(g1 / st) * st;
    const changed = [];
    for (const k of kinds) {
      const e = this.c1[k];
      if (e.gen === q) continue;
      renderGen(this.kidRoot[k], PERIOD + q, e.a, SIDE, SIDE, 0, 0, LIVE);
      renderGen(this.kidRoot[k], PERIOD + q + st, e.b, SIDE, SIDE, 0, 0, LIVE);
      e.gen = q; changed.push(k);
    }
    return { t: (g1 - q) / st, changed, gen: q, g1 };
  }

  /** Level -2 boards: one more step down, all four kinds. */
  setGrandBoards(g1, step = MAX_STEP) {
    this.ensureKids();
    const st = Math.max(1, Math.round(step));
    const g2 = (((g1 % 1) + 1) % 1) * PERIOD;
    const q = Math.floor(g2 / st) * st;
    const changed = [];
    for (const k of CHILD_KINDS) {
      const e = this.c2[k];
      if (e.gen === q) continue;
      renderGen(this.kidRoot[k], PERIOD + q, e.buf, SIDE, SIDE, 0, 0, LIVE);
      e.gen = q; changed.push(k);
    }
    return { t: (g2 - q) / st, changed, gen: q, g2 };
  }

  /** Which canonical child a cell resolves to, from its own transition. */
  kindAt(x, y) {
    const i = Math.floor(y) * SIDE + Math.floor(x);
    const now = this.P[0].buf[i] ? 1 : 0, next = this.P[1].buf[i] ? 1 : 0;
    return CHILD_KINDS[now * 2 + next];        // offoff, offon, onoff, onon
  }

  /**
   * Descend into the cell at (x,y). Returns the sub-cell position so the view
   * can keep the same point under the cursor.
   *
   * Time descends with it: one parent generation IS one child period, so the
   * child's clock starts at frac(gen) * PERIOD. Ascending inverts that with the
   * integer part kept on the stack — the base-PERIOD odometer, one digit per
   * level.
   */
  ensureKids() {
    if (this.kidRoot.onon) return;
    for (const k of CHILD_KINDS)
      this.kidRoot[k] = buildPatch(KIND_STATES[k], this.blk.on, this.blk.off);
  }

  /**
   * One representative cell per kind inside a canonical board, so a parent can
   * be SYNTHESISED when the stack runs out.
   *
   * Depth 0 is an arbitrary reference point — nothing distinguishes it from
   * depth 10000. What we lack above it is not structure but memory of how we
   * got there. So invent it: put the current board at a cell of the right kind
   * inside a canonical parent. Descending from that cell returns exactly the
   * board we came from, so the round trip stays consistent; only the identity
   * of the ancestors is arbitrary, which is the honest situation.
   */
  ensureReps() {
    if (this.reps) return this.reps;
    this.ensureKids();
    this.tmpA ||= new Uint8Array(SIDE * SIDE);
    this.tmpB ||= new Uint8Array(SIDE * SIDE);
    const g = 0;
    renderGen(this.kidRoot.onon, PERIOD + g, this.tmpA, SIDE, SIDE, 0, 0, LIVE);
    renderGen(this.kidRoot.onon, PERIOD + g + 1, this.tmpB, SIDE, SIDE, 0, 0, LIVE);
    // Collect MANY candidates per kind and pick at random, biased toward the
    // border. Always landing at the centre made every ascent identical and put
    // you in the repetitive middle of the metapixel; the border is where the
    // machinery is. Rising should feel like following someone else's descent,
    // which means the position has to be arbitrary rather than canonical.
    const pools = Object.fromEntries(CHILD_KINDS.map((k) => [k, []]));
    const c = SIDE >> 1, STRIDE = 7;            // sparse scan: 85k samples, not 4M
    for (let y = 4; y < SIDE - 4; y += STRIDE) {
      for (let x = 4; x < SIDE - 4; x += STRIDE) {
        const i = y * SIDE + x;
        const k = CHILD_KINDS[(this.tmpA[i] ? 1 : 0) * 2 + (this.tmpB[i] ? 1 : 0)];
        // weight by distance from centre, so the border wins more often
        const d = Math.max(Math.abs(x - c), Math.abs(y - c)) / c;   // 0 centre, 1 edge
        pools[k].push({ x, y, w: 0.15 + d * d * 2.0 });
      }
    }
    this.reps = { gen: g, pools };
    return this.reps;
  }

  /** Weighted random pick, so no two ascents land in the same place. */
  pickRep(kind) {
    const reps = this.ensureReps();
    const pool = reps.pools[kind] && reps.pools[kind].length
      ? reps.pools[kind] : reps.pools.onon;
    if (!pool || !pool.length) return { x: SIDE >> 1, y: SIDE >> 1 };
    let total = 0;
    for (const p of pool) total += p.w;
    let r = Math.random() * total;
    for (const p of pool) { r -= p.w; if (r <= 0) return p; }
    return pool[pool.length - 1];
  }

  /**
   * Board management only — coordinates now live in Address.
   *
   * Seam used to own both, and they could disagree. It keeps a stack of ROOTS
   * because a board is canonical(kind of the cell above), so reconstructing one
   * means knowing the kind above, which means having rendered that board. The
   * stack is that cache; the address is the truth about where you are.
   */
  pushBoard(x, y) {
    this.ensureKids();
    const kind = this.kindAt(x, y);
    this.roots.push({ root: this.boardRoot, offset: this.boardOffset, kind: this.boardKind });
    this.boardRoot = this.kidRoot[kind];
    this.boardKind = kind;
    // The display transition lives in the second period, which is where the
    // tile just entered was being sampled from. Continue from there.
    this.boardOffset = PERIOD;
    for (const sl of this.P) sl.gen = -1;
    return kind;
  }

  /** Returns false when there is nothing above; the caller must invent one. */
  popBoard() {
    if (!this.roots.length) return false;
    const f = this.roots.pop();
    this.boardRoot = f.root; this.boardOffset = f.offset; this.boardKind = f.kind || 'onon';
    for (const sl of this.P) sl.gen = -1;
    return true;
  }

  /** Invent an ancestor containing a cell of the current kind. Returns the
   *  event to prepend to the address — the only free choice in the scheme. */
  inventAncestor() {
    const reps = this.ensureReps();
    const r = this.pickRep(this.boardKind);
    this.boardRoot = this.kidRoot.onon;
    this.boardOffset = PERIOD;
    this.boardKind = 'onon';
    for (const sl of this.P) sl.gen = -1;
    return { x: r.x, y: r.y, t: reps.gen };
  }

  get depth() { return this.roots.length; }

  /**
   * Gliders in a rendered board: an isolated 5-cell object whose bounding box
   * is 3x3. In a metapixel interior those are the signals in flight, so they
   * are the moving thing worth pointing a camera at.
   *
   * Scanning every position would be 4.2M windows; iterating the live cells
   * instead is ~66k, and the centre of a 3x3 bounding box is unique per object
   * so no dedupe is needed.
   */
  findGliders(buf, limit = 400) {
    const seen = new Set(), out = [];
    for (let y = 3; y < SIDE - 3 && out.length < limit; y++) {
      const row = y * SIDE;
      for (let x = 3; x < SIDE - 3; x++) {
        if (!buf[row + x]) continue;
        // Collect the whole 5x5 neighbourhood. Testing only whether THIS cell
        // is the centre of a 3x3 box fails for a glider, whose box centre is
        // dead in two of its four phases.
        let n = 0, x0 = 99, x1 = -99, y0 = 99, y1 = -99;
        for (let dy = -2; dy <= 2; dy++) {
          const r = (y + dy) * SIDE;
          for (let dx = -2; dx <= 2; dx++) {
            if (!buf[r + x + dx]) continue;
            n++;
            if (dx < x0) x0 = dx; if (dx > x1) x1 = dx;
            if (dy < y0) y0 = dy; if (dy > y1) y1 = dy;
          }
        }
        // isolated (nothing else within 2 cells) and exactly a 3x3 pentomino
        if (n !== 5 || x1 - x0 !== 2 || y1 - y0 !== 2) continue;
        const cx = x + x0 + 1, cy = y + y0 + 1;      // centre of the bounding box
        const key = cy * SIDE + cx;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ x: cx, y: cy });
      }
    }
    return out;
  }

  /**
   * A place worth starting: a board cell that is ON (so its interior is the
   * dense canonical one) and, within that interior, the liveliest patch.
   *
   * Hard-coded coordinates do not survive an anchor change — the default landed
   * in the middle of an OFF cell the moment the board moved up a level. Finding
   * it from the data is stable under that.
   */
  findStart(nearX = SIDE >> 1, nearY = SIDE >> 1) {
    let cell = null;
    for (let r = 0; r < 600 && !cell; r++) {
      for (let dy = -r; dy <= r && !cell; dy++) {
        for (let dx = -r; dx <= r && !cell; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = nearX + dx, y = nearY + dy;
          if (x < 2 || y < 2 || x >= SIDE - 2 || y >= SIDE - 2) continue;
          if (this.P[0].buf[y * SIDE + x]) cell = { x, y };
        }
      }
    }
    if (!cell) cell = { x: SIDE >> 1, y: SIDE >> 1 };

    // now the liveliest 128-wide patch inside that cell's interior
    const kind = this.kindAt(cell.x, cell.y);
    this.ensureKids();
    this.tmpA ||= new Uint8Array(SIDE * SIDE);
    renderGen(this.kidRoot[kind], PERIOD, this.tmpA, SIDE, SIDE, 0, 0, LIVE);
    // Prefer a glider: it is the thing actually in motion. Fall back to the
    // densest patch if this interior happens to have none in flight.
    const gliders = this.findGliders(this.tmpA);
    if (gliders.length) {
      const g = gliders[Math.floor(Math.random() * gliders.length)];
      return { centreX: cell.x + (g.x + 0.5) / SIDE, centreY: cell.y + (g.y + 0.5) / SIDE,
               cell, kind, gliders: gliders.length, on: 'glider' };
    }
    let best = { n: -1, x: SIDE >> 1, y: SIDE >> 1 };
    const W = 128;
    for (let by = W; by < SIDE - W; by += W) {
      for (let bx = W; bx < SIDE - W; bx += W) {
        let n = 0;
        for (let y = by; y < by + W; y += 4)
          for (let x = bx; x < bx + W; x += 4) if (this.tmpA[y * SIDE + x]) n++;
        if (n > best.n) best = { n, x: bx + W / 2, y: by + W / 2 };
      }
    }
    return { centreX: cell.x + best.x / SIDE, centreY: cell.y + best.y / SIDE,
             cell, kind, gliders: 0, on: 'dense patch' };
  }

  /**
   * The two reference densities the renderer needs for exposure: the density of
   * a lit level -1 board, and the mean of what stage 2 draws over such a board.
   *
   * Fixed references, deliberately. Tracking the on-screen mean instead means
   * the gain follows the content, which is exactly what produced the brightness
   * modulations: it moved with the cell kind under each pixel, with the cell
   * under the centre as you panned, and with the period as transitions ran.
   */
  densities() {
    const N = SIDE * SIDE;
    const count = (a) => { let n = 0; for (let i = 0; i < a.length; i++) if (a[i]) n++; return n; };
    const d1 = this.c1.onon && this.c1.onon.gen >= 0 ? count(this.c1.onon.a) / N : 66190 / N;
    const gOn = this.c2.onon && this.c2.onon.gen >= 0 ? count(this.c2.onon.buf) / N : 66190 / N;
    const gOff = this.c2.offoff && this.c2.offoff.gen >= 0 ? count(this.c2.offoff.buf) / N : 23907 / N;
    // stage 2 paints the ON board where a level -1 cell is lit and the OFF board
    // elsewhere, so its mean is the lit fraction weighted between them.
    const d2 = d1 * gOn + (1 - d1) * gOff;
    return { d1, d2 };
  }

  /**
   * One record per level of an address: the cell it names, what that cell is
   * doing, and its 5x5 surroundings.
   *
   * There is no split between a cell and a layer here — every event names a
   * cell that sits IN the layer above and CONTAINS the layer below, so one
   * record describes both readings.
   *
   * Cheap because the window is blitted, not the board: 5x5 cells rather than
   * 2048x2048. Only the hashlife advance costs anything, and that is cached.
   */
  levelInfo(digits, fine, r = 2) {
    this.ensureKids();
    const side = r * 2 + 1, mid = r * side + r;
    const buf = new Uint8Array(side * side);
    const events = [...digits, {
      x: Math.floor(fine.x), y: Math.floor(fine.y), t: Math.floor(fine.t),
    }];
    const out = [];
    let root = this.parentRoot, offset = 0;

    // Read every level at the generation it is actually AT.
    //
    // This used to take a shortcut through the buffers the renderer had already
    // filled, which was 1000x cheaper and quietly wrong: those hold generation
    // `q` and `q + step`, where q is quantised to the render step and step is 2
    // at 20 gen/s and 512 when flying. So `now` was the state at some nearby
    // generation and `next` was the state a whole step later — which is why a
    // cell could read "OFF to ON" from one row position and "OFF to OFF" from
    // another. The caller throttles instead; a readout that is right four times
    // a second beats one that is wrong twenty times a second.
    for (const e of events) {
      if (!root) break;
      renderGen(root, offset + e.t, buf, side, side, e.x - r, e.y - r);
      const env = Uint8Array.from(buf).map((v) => (v ? 1 : 0));
      const now = env[mid];
      renderGen(root, offset + e.t + 1, buf, side, side, e.x - r, e.y - r);
      const next = buf[mid] ? 1 : 0;
      const kind = CHILD_KINDS[now * 2 + next];
      out.push({ x: e.x, y: e.y, t: e.t, env, side, now, next, kind,
                 root, gen: offset + e.t, buf: null });
      root = this.kidRoot[kind];
      offset = PERIOD;
    }
    return out;
  }



  /**
   * A coarse picture of a board: one sample per block, so a 2048x2048 layer
   * becomes something the size of a thumbnail.
   *
   * Sampled sparsely rather than summed — a full pass is 4.19M reads, and for a
   * picture this small the difference is invisible while the cost is not. Where
   * the board is already rendered the buffer is used directly; otherwise it is
   * rendered once, which is why callers only ask for rows that are open.
   */
  miniFromBuffer(src, size = 64) {
    const out = new Uint8Array(size * size);
    const block = SIDE / size, step = Math.max(1, Math.floor(block / 8));
    for (let by = 0; by < size; by++) {
      for (let bx = 0; bx < size; bx++) {
        let n = 0, c = 0;
        for (let y = by * block; y < (by + 1) * block; y += step)
          for (let x = bx * block; x < (bx + 1) * block; x += step) {
            c++; if (src[y * SIDE + x]) n++;
          }
        // sqrt, because a 1.5% field would otherwise be a black square
        out[by * size + bx] = Math.min(255, Math.round(255 * Math.sqrt(n / c) * 2));
      }
    }
    return out;
  }

  miniOf(level, size = 64) {
    if (level.buf) return this.miniFromBuffer(level.buf, size);
    if (level.root == null) return new Uint8Array(size * size);
    this.tmpA ||= new Uint8Array(SIDE * SIDE);
    renderGen(level.root, level.gen, this.tmpA, SIDE, SIDE, 0, 0, LIVE);
    return this.miniFromBuffer(this.tmpA, size);
  }

  /** Live-cell COUNT, not the byte sum — buffers hold 255 for a live cell. */
  pop(which) {
    const a = which === 'parent' ? this.P[0].buf
            : this.c1[which] ? this.c1[which].a : this.c2[which].buf;
    let n = 0; for (let i = 0; i < a.length; i++) if (a[i]) n++;
    return n;
  }
}

/**
 * @param yieldFn  called between chunks so the UI can breathe
 * @param onLog    progress strings
 */
export async function buildSeam({ frame = 12, topStates = [[0,0,0],[1,1,1],[0,0,0]],
                                  yieldFn, onLog = () => {} } = {}) {
  const y = yieldFn || (() => Promise.resolve());
  onLog('decoding RLE, deriving blocks…');
  const blk = await prepareBlocksAsync(y, (p) => onLog(`  ${p.label} ${p.i + 1}/${p.of}`));

  onLog('rendering PARENT interior (2048×2048)…');
  await y();
  const parentRoot = buildPatch(topStates, blk.on, blk.off);
  const parent = new Uint8Array(SIDE * SIDE);
  renderFrame(parentRoot, frame, parent, SIDE, SIDE);

  await y();
  const target = pickTarget(parent, SIDE, SIDE);
  const childStates = statesAround(parent, SIDE, target.x, target.y);
  onLog(`target cell (${target.x}, ${target.y}), 3×3 = ` +
        childStates.map((r) => r.join('')).join('|'));

  onLog('rendering CHILD interior (2048×2048)…');
  await y();
  const childRoot = buildPatch(childStates, blk.on, blk.off);
  const child = new Uint8Array(SIDE * SIDE);
  renderFrame(childRoot, frame, child, SIDE, SIDE);

  const pop = (a) => { let n = 0; for (let i = 0; i < a.length; i++) n += a[i]; return n; };
  return {
    parent, child, target, childStates, side: SIDE,
    parentPop: pop(parent), childPop: pop(child),
  };
}

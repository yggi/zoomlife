// hashlife-ta.js — hashlife with nodes in typed arrays.
//
// The object version costs ~323 bytes/node: ~104 B for the node object, ~40 B
// for the Map entry, and ~90-140 B for the cache KEY STRING
// ("12:123456:123457:123458:123459"). All of it lives in V8's
// pointer-compressed heap, which is hard-capped at ~4 GB per isolate — and
// V8's own guidance is to put large data in typed arrays instead.
//
// Here a node is an index into parallel typed arrays, and the cache is an
// open-addressed table of Int32 keyed by a hash of the four child indices. No
// per-node object, no Map entry, no string.
//
//   ch   Int32Array   4 slots: nw, ne, sw, se   (-1 for leaves)
//   lvl  Uint8Array   quadtree level
//   pop  Float64Array population (exceeds 2^31 at high levels)
//   res  Int32Array   memoised successor, -1 = none
//   resJ Int8Array    step exponent the memo was computed at
//   tm   Int32Array   epoch last touched, for recency eviction
//
// = 4*4 + 1 + 8 + 4 + 1 + 4 = 34 bytes/node, plus the table at ~8 B/slot on a
// 0.5 load factor.

const OFF = 0, ON = 1;
export { OFF, ON };

let cap = 1 << 16;
let ch = new Int32Array(cap * 4);
let lvl = new Uint8Array(cap);
let pop = new Float64Array(cap);
let res = new Int32Array(cap);
let resJ = new Int8Array(cap);
let tm = new Int32Array(cap);
let count = 0;

let tbits = 18;
let table = new Int32Array(1 << tbits);       // 0 = empty, else index+1
let used = 0;

export let EPOCH = 0;
export const beginFrame = () => { EPOCH++; };
export const currentEpoch = () => EPOCH;
export const cacheSize = () => count;
export const bytesPerNode = () =>
  (cap * (4 * 4 + 1 + 8 + 4 + 1 + 4) + (1 << tbits) * 4) / Math.max(1, count);

function grow() {
  cap *= 2;
  const g = (A, T, w = 1) => { const b = new T(cap * w); b.set(A); return b; };
  ch = g(ch, Int32Array, 4); lvl = g(lvl, Uint8Array); pop = g(pop, Float64Array);
  res = g(res, Int32Array); resJ = g(resJ, Int8Array); tm = g(tm, Int32Array);
}

function alloc(k, a, b, c, d, n) {
  if (count >= cap) grow();
  const i = count++;
  ch[i * 4] = a; ch[i * 4 + 1] = b; ch[i * 4 + 2] = c; ch[i * 4 + 3] = d;
  lvl[i] = k; pop[i] = n; res[i] = -1; resJ[i] = -1; tm[i] = EPOCH;
  return i;
}

/* leaves occupy slots 0 and 1 */
alloc(0, -1, -1, -1, -1, 0);
alloc(0, -1, -1, -1, -1, 1);

function hash(a, b, c, d) {
  let h = a * 0x9e3779b1 ^ b * 0x85ebca6b ^ c * 0xc2b2ae35 ^ d * 0x27d4eb2f;
  h ^= h >>> 15; h = Math.imul(h, 0x2545f491); h ^= h >>> 13;
  return h >>> 0;
}

function rehash(bits) {
  tbits = bits; table = new Int32Array(1 << tbits); used = 0;
  const mask = (1 << tbits) - 1;
  for (let i = 0; i < count; i++) {
    if (lvl[i] === 0) continue;
    let p = hash(ch[i * 4], ch[i * 4 + 1], ch[i * 4 + 2], ch[i * 4 + 3]) & mask;
    while (table[p]) p = (p + 1) & mask;
    table[p] = i + 1; used++;
  }
}

export function join(a, b, c, d) {
  const mask = (1 << tbits) - 1;
  let p = hash(a, b, c, d) & mask;
  for (;;) {
    const e = table[p];
    if (!e) break;
    const i = e - 1;
    if (ch[i * 4] === a && ch[i * 4 + 1] === b && ch[i * 4 + 2] === c && ch[i * 4 + 3] === d) {
      tm[i] = EPOCH; return i;
    }
    p = (p + 1) & mask;
  }
  const i = alloc(lvl[a] + 1, a, b, c, d, pop[a] + pop[b] + pop[c] + pop[d]);
  table[p] = i + 1;
  if (++used * 2 > (1 << tbits)) rehash(tbits + 1);
  return i;
}

const EMPTY = [OFF];
export function empty(k) {
  while (EMPTY.length <= k) { const p = EMPTY[EMPTY.length - 1]; EMPTY.push(join(p, p, p, p)); }
  return EMPTY[k];
}

export function expand(m) {
  const e = empty(lvl[m] - 1), o = m * 4;
  return join(
    join(e, e, e, ch[o]), join(e, e, ch[o + 1], e),
    join(e, ch[o + 2], e, e), join(ch[o + 3], e, e, e));
}

/* level-2 base case */
function cellOf(m, x, y) {
  const q = ch[m * 4 + (y < 2 ? (x < 2 ? 0 : 1) : (x < 2 ? 2 : 3))];
  return ch[q * 4 + ((y & 1) ? ((x & 1) ? 3 : 2) : ((x & 1) ? 1 : 0))];
}
function life4x4(m) {
  const one = (cx, cy) => {
    let n = 0;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) if (dx || dy) n += cellOf(m, cx + dx, cy + dy);
    const a = cellOf(m, cx, cy);
    return ((a && (n === 2 || n === 3)) || (!a && n === 3)) ? ON : OFF;
  };
  return join(one(1, 1), one(2, 1), one(1, 2), one(2, 2));
}

const ctr = (m) => { const o = m * 4;
  return join(ch[ch[o] * 4 + 3], ch[ch[o + 1] * 4 + 2], ch[ch[o + 2] * 4 + 1], ch[ch[o + 3] * 4]); };
const hCtr = (w, e) => join(ch[w * 4 + 1], ch[e * 4], ch[w * 4 + 3], ch[e * 4 + 2]);
const vCtr = (n, s) => join(ch[n * 4 + 2], ch[n * 4 + 3], ch[s * 4], ch[s * 4 + 1]);

export function successor(m, j) {
  if (pop[m] === 0) return empty(lvl[m] - 1);
  if (lvl[m] === 2) return life4x4(m);
  const jj = Math.min(j === undefined ? lvl[m] - 2 : j, lvl[m] - 2);
  if (res[m] >= 0 && resJ[m] === jj) return res[m];
  const o = m * 4;
  const c = [
    ch[o], hCtr(ch[o], ch[o + 1]), ch[o + 1],
    vCtr(ch[o], ch[o + 2]), ctr(m), vCtr(ch[o + 1], ch[o + 3]),
    ch[o + 2], hCtr(ch[o + 2], ch[o + 3]), ch[o + 3],
  ];
  const s = c.map((x) => successor(x, jj));
  let out;
  if (jj < lvl[m] - 2) {
    out = join(ctr(join(s[0], s[1], s[3], s[4])), ctr(join(s[1], s[2], s[4], s[5])),
               ctr(join(s[3], s[4], s[6], s[7])), ctr(join(s[4], s[5], s[7], s[8])));
  } else {
    out = join(successor(join(s[0], s[1], s[3], s[4]), jj), successor(join(s[1], s[2], s[4], s[5]), jj),
               successor(join(s[3], s[4], s[6], s[7]), jj), successor(join(s[4], s[5], s[7], s[8]), jj));
  }
  res[m] = out; resJ[m] = jj;
  return out;
}

export function advance(m, gens, ox = 0, oy = 0) {
  let n = BigInt(gens);
  const bits = [];
  for (let j = 0; n > 0n; j++, n >>= 1n) if (n & 1n) bits.push(j);
  bits.reverse();
  const grow1 = () => { const d = 1 << (lvl[m] - 1); ox -= d; oy -= d; m = expand(m); };
  for (const j of bits) {
    while (lvl[m] < j + 2) grow1();
    grow1(); grow1();
    const d = 1 << (lvl[m] - 2); ox += d; oy += d;
    m = successor(m, j);
  }
  return { node: m, ox, oy };
}

export function fromGrid(cells, w, h) {
  let k = 1; while ((1 << k) < Math.max(w, h)) k++;
  const build = (x, y, L) => {
    if (L === 0) return (x >= 0 && x < w && y >= 0 && y < h && cells[y * w + x]) ? ON : OFF;
    const half = 1 << (L - 1);
    return join(build(x, y, L - 1), build(x + half, y, L - 1),
                build(x, y + half, L - 1), build(x + half, y + half, L - 1));
  };
  return { node: build(0, 0, k), size: 1 << k };
}

export function getCell(m, x, y) {
  while (lvl[m] > 0) {
    if (pop[m] === 0) return 0;
    const half = 1 << (lvl[m] - 1);
    const q = (y < half ? (x < half ? 0 : 1) : (x < half ? 2 : 3));
    if (x >= half) x -= half;
    if (y >= half) y -= half;
    m = ch[m * 4 + q];
  }
  return m;
}

/**
 * `scale` is what a live cell is written as. Use 255 for anything destined for
 * an R8 texture: mip generation averages NORMALISED values and stores back in
 * 8 bits, so cells written as 1 average to round(0.25/255*255) = 0 at the very
 * first mip. Every level above 0 then reads as black, and a x255 in the shader
 * cannot recover what was already quantised away.
 */
export function blit(m, nx, ny, out, x0, y0, w, h, stride = w, scale = 1) {
  if (pop[m] === 0) return;
  const size = 1 << lvl[m];
  if (nx >= x0 + w || ny >= y0 + h || nx + size <= x0 || ny + size <= y0) return;
  if (lvl[m] === 0) { out[(ny - y0) * stride + (nx - x0)] = m ? scale : 0; return; }
  const half = size >> 1, o = m * 4;
  blit(ch[o], nx, ny, out, x0, y0, w, h, stride, scale);
  blit(ch[o + 1], nx + half, ny, out, x0, y0, w, h, stride, scale);
  blit(ch[o + 2], nx, ny + half, out, x0, y0, w, h, stride, scale);
  blit(ch[o + 3], nx + half, ny + half, out, x0, y0, w, h, stride, scale);
}

/**
 * Eviction here is a COMPACTING rebuild rather than a delete: open addressing
 * cannot cheaply remove entries, and compaction also defragments. Nodes newer
 * than `epoch`, plus everything reachable from them, are copied to fresh
 * arrays and indices are remapped. Returns the remap so callers can fix roots.
 */
export function compactSince(epoch, roots = []) {
  const keep = new Int32Array(count).fill(-1);
  const stack = [];
  for (let i = 0; i < count; i++) if (tm[i] >= epoch || lvl[i] === 0) stack.push(i);
  for (const r of roots) stack.push(r);
  const seen = new Uint8Array(count);
  while (stack.length) {
    const i = stack.pop();
    if (seen[i]) continue; seen[i] = 1;
    if (lvl[i] === 0) continue;
    for (let q = 0; q < 4; q++) stack.push(ch[i * 4 + q]);
    if (res[i] >= 0) stack.push(res[i]);
  }
  const before = count;
  const oldCh = ch, oldLvl = lvl, oldPop = pop, oldRes = res, oldResJ = resJ, oldTm = tm, oldCount = count;
  cap = 1 << 16; ch = new Int32Array(cap * 4); lvl = new Uint8Array(cap);
  pop = new Float64Array(cap); res = new Int32Array(cap); resJ = new Int8Array(cap);
  tm = new Int32Array(cap); count = 0;
  tbits = 18; table = new Int32Array(1 << tbits); used = 0;
  alloc(0, -1, -1, -1, -1, 0); alloc(0, -1, -1, -1, -1, 1);
  keep[OFF] = OFF; keep[ON] = ON;
  const copy = (i) => {
    if (keep[i] >= 0) return keep[i];
    const n = join(copy(oldCh[i * 4]), copy(oldCh[i * 4 + 1]),
                   copy(oldCh[i * 4 + 2]), copy(oldCh[i * 4 + 3]));
    keep[i] = n; tm[n] = oldTm[i];
    return n;
  };
  for (let i = 2; i < oldCount; i++) if (seen[i]) copy(i);
  EMPTY.length = 1;
  return { before, after: count, remap: keep };
}

/**
 * address.js — one structure for where and when you are.
 *
 * An event is (x, y, t) inside a metapixel: x,y in [0,P) and t in [0,T). An
 * address is a chain of them, deepest last, plus a fractional remainder below
 * the last one. The LAST digit is always the current board level, so the chain
 * length is the depth; there is no separate cursor to keep in step.
 *
 * Ascending is a pop, not a bookmark. That is lossless because popping folds the
 * digit back into the fraction — `fine = digit + fine/P` — and descending
 * re-extracts exactly the same digit. So zooming out shortens the chain, zooming
 * in lengthens it, and going out and back lands where you left, until you move.
 *
 * The chain is not a log of navigation, it is a number. x and y are the base-P
 * digits of one position; t is the base-T digits of one time. Everything the
 * explorer does is arithmetic on it:
 *
 *   pan            add to the fine position, carry upward
 *   run the clock  add to the fine phase, carry upward
 *   descend        consume the fractional part into a new digit
 *   ascend         fold the top digit back into the fraction
 *
 * The identity that makes time and space share one structure: ONE generation of
 * a level is ONE full period of the level below, so waiting a whole period is a
 * carry into the parent's t and nothing else. Position is untouched.
 *
 * digits[i] is the cell chosen inside the board at level i, together with that
 * board's own generation. The board at level i is determined by digits[i-1]
 * (through the kind of the cell it selects), so the chain above is what makes
 * the current board reproducible rather than merely remembered.
 */

export const P = 2048;
export const T = 35328;

const wrap = (v, m) => ((v % m) + m) % m;

export class Address {
  /** @param digits [{x,y,t}] shallowest first; the last is the board level. */
  constructor(digits = [{ x: 0, y: 0, t: 0 }], fineX = 0, fineY = 0, fineT = 0) {
    this.digits = digits.map((d) => ({ ...d }));
    this.fineX = fineX; this.fineY = fineY;   // in [0,P): level -1 cells
    this.fineT = fineT;                       // in [0,T): level -1 generations
  }

  clone() { return new Address(this.digits, this.fineX, this.fineY, this.fineT); }

  /** Levels below the head. The head moves when ancestry is invented, so this
   *  is "how far down from what is currently the top", not an absolute. */
  get depth() { return this.digits.length - 1; }
  get board() { return this.digits[this.digits.length - 1]; }

  /** Board-cell float, the coordinate the renderer has always used. */
  get centreX() { return this.board.x + this.fineX / P; }
  get centreY() { return this.board.y + this.fineY / P; }
  /** Board generation as a float; its fractional part is the level -1 phase. */
  get boardGen() { return this.board.t + this.fineT / T; }

  /* ---- carries ------------------------------------------------------- */

  /** Add `carry` to axis `k` at level `i`, propagating upward. Returns the
   *  number of levels the carry actually reached, which is how far the address
   *  has diverged from any sibling recorded before the move. */
  #carry(i, k, carry, radix) {
    let reached = 0;
    for (let L = i; L >= 0 && carry !== 0; L--) {
      const v = this.digits[L][k] + carry;
      carry = Math.floor(v / radix);
      this.digits[L][k] = wrap(v, radix);
      reached = i - L + 1;
    }
    // Above the head the carry has nowhere to go. Report it so the caller can
    // decide: invent an ancestor, or let a stable root simply wrap.
    // (A stable root is periodic, so wrapping loses nothing; a transitional one
    //  settles, and needs an ancestor for anything further to happen.)
    this.overflow = carry;
    return reached;
  }

  /** Move by (dx, dy) level -1 cells. */
  pan(dx, dy) {
    this.fineX += dx; this.fineY += dy;
    const cx = Math.floor(this.fineX / P), cy = Math.floor(this.fineY / P);
    this.fineX = wrap(this.fineX, P); this.fineY = wrap(this.fineY, P);
    const last = this.digits.length - 1;
    let reach = 0;
    if (cx) reach = Math.max(reach, this.#carry(last, 'x', cx, P));
    if (cy) reach = Math.max(reach, this.#carry(last, 'y', cy, P));
    return reach;
  }

  /** Advance the clock by `dt` level -1 generations (may be fractional). */
  tick(dt) {
    this.fineT += dt;
    const ct = Math.floor(this.fineT / T);
    this.fineT = wrap(this.fineT, T);
    if (!ct) return 0;
    return this.#carry(this.digits.length - 1, 't', ct, T);
  }

  /* ---- levels -------------------------------------------------------- */

  /** Descend: the fractional part becomes the next digit. */
  descend() {
    const d = { x: Math.floor(this.fineX), y: Math.floor(this.fineY), t: Math.floor(this.fineT) };
    this.digits.push(d);
    this.fineX = (this.fineX - d.x) * P;
    this.fineY = (this.fineY - d.y) * P;
    this.fineT = (this.fineT - d.t) * T;
    return d;
  }

  /**
   * Ascend: fold the current digit back into the fraction. Returns null when
   * there is nothing above — the caller must invent an ancestor and call
   * `prepend`, which is the only genuinely free choice in the whole scheme.
   */
  ascend() {
    if (this.digits.length <= 1) return null;
    const d = this.digits.pop();
    this.fineX = d.x + this.fineX / P;
    this.fineY = d.y + this.fineY / P;
    this.fineT = d.t + this.fineT / T;
    return d;
  }

  /** Put an invented ancestor at the head. The chain gets longer, so a
   *  following `ascend` has something to pop and the level you were on becomes
   *  one below the new top. */
  prepend(event) { this.digits.unshift({ ...event }); return this; }

  /* ---- comparison ------------------------------------------------------ */

  /** Digits down to and including `level`, as a comparable key. */
  pathKey(level = this.digits.length - 1) {
    return this.digits.slice(0, level + 1).map((d) => `${d.x},${d.y},${d.t}`).join('/');
  }

  /** How many leading digits two addresses share. */
  static commonPrefix(a, b) {
    let n = 0;
    while (n < a.digits.length && n < b.digits.length) {
      const p = a.digits[n], q = b.digits[n];
      if (p.x !== q.x || p.y !== q.y || p.t !== q.t) break;
      n++;
    }
    return n;
  }

  /** True when `inner` lies within the cell `outer` selects. */
  static contains(outer, inner) {
    const n = outer.digits.length;
    return inner.digits.length >= n && Address.commonPrefix(outer, inner) >= n;
  }

  /**
   * Directions from one address to another: how far up to a common ancestor,
   * the step across at the level where they diverge, and how far back down.
   *
   * Matching is on x,y only. Two addresses that name the same cell at different
   * moments still name the same cell — time is carried separately as `dt`, so a
   * selection made earlier does not become unreachable simply because the clock
   * has moved.
   */
  static relative(from, to) {
    const n = Math.min(from.digits.length, to.digits.length);
    let k = 0;
    while (k < n) {
      const a = from.digits[k], b = to.digits[k];
      if (a.x !== b.x || a.y !== b.y) break;
      k++;
    }
    // You ARE the cell at index length-1, so ascending to LEVEL k costs
    // (length-1) - k, not length - k. Counting from the array length instead
    // reported an extra level at each end: a step between two cells of one
    // layer came out as "up 1, across, down 1" rather than just the step.
    const h = from.digits.length, s = to.digits.length;
    let up, down, dx = 0, dy = 0, dt = 0;
    if (k < h && k < s) {
      up = h - 1 - k; down = s - 1 - k;
      dx = to.digits[k].x - from.digits[k].x;
      dy = to.digits[k].y - from.digits[k].y;
      dt = to.digits[k].t - from.digits[k].t;
    } else if (k >= h) {                         // straight down the same path
      up = 0; down = s - h;
    } else {                                     // the target is an ancestor
      up = h - s; down = 0;
    }
    return { level: k, up, down, dx, dy, dt,
             same: up === 0 && down === 0 && !dx && !dy,
             sameLayer: up === 0 && down === 0 };
  }

  /**
   * The canonical way to write a place in this universe, and the same shape the
   * breadcrumb shows:
   *
   *   0:(1024,1024,0),(23,42,123)
   *
   * A root-level label, then one event per level, deepest last. The label
   * carries how much of the chain is invented ancestry: `-3:` means the head
   * sits three levels above the original root.
   *
   * The last event is the LIVE one — the cell at the viewport centre and its
   * local step — so the text names a cell, not a sub-cell position. Zoom rides
   * along after an `@` because otherwise a pasted path could not restore the
   * view it was copied from; it is optional, and absent means zero.
   */
  toPath(rootLevel = 0, zoom = 0) {
    const ev = this.digits.map((d) => `(${d.x},${d.y},${d.t})`);
    ev.push(`(${Math.floor(this.fineX)},${Math.floor(this.fineY)},${Math.floor(this.fineT)})`);
    return `${rootLevel}:${ev.join(',')}` + (zoom ? ` @${zoom.toFixed(4)}` : '');
  }

  /** Inverse of toPath. Returns null rather than throwing on anything odd. */
  static fromPath(text) {
    if (typeof text !== 'string') return null;
    const m = text.trim().match(/^(-?\d+)\s*:\s*(.+?)(?:\s*@\s*(-?[\d.]+))?$/);
    if (!m) return null;
    const events = [...m[2].matchAll(/\(\s*(-?\d+)\s*,\s*(-?\d+)\s*,\s*(-?\d+)\s*\)/g)]
      .map((e) => [Number(e[1]), Number(e[2]), Number(e[3])]);
    // every parenthesised group must have parsed, or the text is half-typed
    if (events.length < 2 || (m[2].match(/\(/g) || []).length !== events.length) return null;

    const live = events.pop();
    const digits = events.map(([x, y, t]) => ({
      x: wrap(x, P), y: wrap(y, P), t: wrap(t, T),
    }));
    // land on the middle of the named cell rather than its corner
    const a = new Address(digits, wrap(live[0], P) + 0.5, wrap(live[1], P) + 0.5,
                          wrap(live[2], T));
    const zoom = m[3] === undefined ? 0 : Math.min(0.9995, Math.max(0, Number(m[3])));
    return { address: a, zoom, rootLevel: Number(m[1]) };
  }

  toString() {
    return this.digits.map((d) => `(${d.x},${d.y},${d.t})`).join('') +
      ` +(${this.fineX.toFixed(2)},${this.fineY.toFixed(2)},${this.fineT.toFixed(1)})`;
  }
}

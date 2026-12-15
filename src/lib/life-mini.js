/**
 * life-mini.js — a small, ordinary Game of Life, for teaching.
 *
 * Deliberately NOT the hashlife engine. That one exists to run a 2048x2048
 * metapixel for 35328 generations; these examples are twenty cells across and
 * need to be steppable, resettable and readable. Sharing the machinery would
 * couple the introduction to the thing it is introducing.
 *
 * Patterns are written in the plaintext (.cells) format used by LifeWiki:
 * `.` dead, `O` alive, lines beginning `!` are comments. It was designed to be
 * legible in a text file, which is exactly what a markdown code block is.
 */

/** Parse plaintext cells. Ragged lines are padded; `!` lines are dropped. */
export function parsePattern(text) {
  const lines = String(text).split('\n')
    .filter((l) => !l.trimStart().startsWith('!'))
    .map((l) => l.replace(/\s+$/, ''));
  while (lines.length && !lines[0].trim()) lines.shift();
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  const h = lines.length;
  const w = lines.reduce((m, l) => Math.max(m, l.length), 0);
  const cells = new Uint8Array(Math.max(1, w) * Math.max(1, h));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < lines[y].length; x++)
      if (lines[y][x] === 'O' || lines[y][x] === '*') cells[y * w + x] = 1;
  return { w: Math.max(1, w), h: Math.max(1, h), cells };
}

/** Surround a pattern with `pad` dead cells, so it has room to run. */
export function padPattern(p, pad = 4) {
  if (!pad) return p;
  const w = p.w + pad * 2, h = p.h + pad * 2;
  const cells = new Uint8Array(w * h);
  for (let y = 0; y < p.h; y++)
    for (let x = 0; x < p.w; x++)
      cells[(y + pad) * w + (x + pad)] = p.cells[y * p.w + x];
  return { w, h, cells };
}

export class Life {
  constructor({ w, h, cells }, wrap = false) {
    this.w = w; this.h = h; this.wrap = wrap;
    this.seed = Uint8Array.from(cells);
    this.cells = Uint8Array.from(cells);
    this.next = new Uint8Array(cells.length);
    this.gen = 0;
  }

  reset() { this.cells.set(this.seed); this.gen = 0; }

  get population() {
    let n = 0; for (let i = 0; i < this.cells.length; i++) n += this.cells[i];
    return n;
  }

  step() {
    const { w, h, cells, next, wrap } = this;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let n = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            let nx = x + dx, ny = y + dy;
            if (wrap) { nx = (nx + w) % w; ny = (ny + h) % h; }
            else if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            n += cells[ny * w + nx];
          }
        }
        // B3/S23: born on exactly three, survives on two or three
        const alive = cells[y * w + x];
        next[y * w + x] = n === 3 || (alive && n === 2) ? 1 : 0;
      }
    }
    this.cells.set(next);
    this.gen++;
    return this;
  }

  /** Bounding box of the live cells, or null when empty. */
  bounds() {
    let x0 = this.w, y0 = this.h, x1 = -1, y1 = -1;
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++)
        if (this.cells[y * this.w + x]) {
          if (x < x0) x0 = x; if (x > x1) x1 = x;
          if (y < y0) y0 = y; if (y > y1) y1 = y;
        }
    return x1 < 0 ? null : { x0, y0, x1, y1 };
  }
}

/**
 * Options from a fence info string: ```life speed=6 wrap pad=3 cell=12 loop=60
 * Unknown words are ignored rather than throwing, so a typo in prose costs a
 * setting and not the page.
 */
export function parseSpec(info = '') {
  const spec = { speed: 5, wrap: false, pad: 3, cell: 0, loop: 0 };
  for (const tok of String(info).trim().split(/\s+/)) {
    if (!tok || tok === 'life') continue;
    if (tok === 'wrap') { spec.wrap = true; continue; }
    const m = tok.match(/^(speed|pad|cell|loop)=(-?[\d.]+)$/);
    if (m) spec[m[1]] = parseFloat(m[2]);
  }
  return spec;
}

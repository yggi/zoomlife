// blocks.js — turn the embedded RLE into the two aligned 2048-blocks.
//
// ON and OFF are identical within 10 cells of the box border, so the 5-cell
// overhang a tile receives from its neighbours does not depend on their states.
// Every quadtree-aligned 2048 block is therefore one of exactly two bitmaps,
// which is what makes an NxN patch a quadtree over two shared nodes.

import { BOX, PITCH, OVER, ON_RLE, OFF_RLE } from './otca-data.js';

export function decodeRLE(text, w, h) {
  const cells = new Uint8Array(w * h);
  let x = 0, y = 0, run = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c >= '0' && c <= '9') { run = run * 10 + (c.charCodeAt(0) - 48); continue; }
    const n = run || 1;
    if (c === 'b') { x += n; }
    else if (c === 'o') { for (let k = 0; k < n; k++) if (x + k < w && y < h) cells[y * w + x + k] = 1; x += n; }
    else if (c === '$') { y += n; x = 0; }
    else if (c === '!') break;
    run = 0;
  }
  return cells;
}

/** The aligned 2048 block for a metacell in state s. */
export function makeBlock(s, tiles) {
  const c = new Uint8Array(PITCH * PITCH);
  for (let dj = -1; dj <= 1; dj++) {
    for (let di = -1; di <= 1; di++) {
      const src = tiles[(di || dj) ? 0 : s];   // neighbour bands are state-free
      for (let y = 0; y < PITCH; y++) {
        const by = y + OVER - PITCH * dj;
        if (by < 0 || by >= BOX) continue;
        const r = by * BOX, wq = y * PITCH;
        for (let x = 0; x < PITCH; x++) {
          const bx = x + OVER - PITCH * di;
          if (bx < 0 || bx >= BOX) continue;
          if (src[r + bx]) c[wq + x] = 1;
        }
      }
    }
  }
  return c;
}

let cached = null;
export function blocks() {
  if (cached) return cached;
  const tiles = { 1: decodeRLE(ON_RLE, BOX, BOX), 0: decodeRLE(OFF_RLE, BOX, BOX) };
  cached = { on: makeBlock(1, tiles), off: makeBlock(0, tiles), tiles };
  return cached;
}

/**
 * One overhang pass of a block: contribution from the neighbour at (di,dj).
 * Splitting the 9 passes is what makes block derivation yieldable — unchunked
 * it is 4 tasks of 50-88 ms, which is a real share of the load-phase hitch.
 */
export function blockPass(c, s, tiles, di, dj) {
  const src = tiles[(di || dj) ? 0 : s];
  for (let y = 0; y < PITCH; y++) {
    const by = y + OVER - PITCH * dj;
    if (by < 0 || by >= BOX) continue;
    const r = by * BOX, wq = y * PITCH;
    for (let x = 0; x < PITCH; x++) {
      const bx = x + OVER - PITCH * di;
      if (bx < 0 || bx >= BOX) continue;
      if (src[r + bx]) c[wq + x] = 1;
    }
  }
}

/** Chunked derivation: 20 short tasks instead of 4 long ones. */
export async function blocksAsync(yieldFn, onProgress = () => {}) {
  if (cached) return cached;
  const steps = [];
  const tiles = {};
  steps.push(['decode ON', () => { tiles[1] = decodeRLE(ON_RLE, BOX, BOX); }]);
  steps.push(['decode OFF', () => { tiles[0] = decodeRLE(OFF_RLE, BOX, BOX); }]);
  const on = new Uint8Array(PITCH * PITCH), off = new Uint8Array(PITCH * PITCH);
  for (const [s, c, label] of [[1, on, 'ON'], [0, off, 'OFF']])
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++)
        steps.push([`block ${label} (${di},${dj})`, () => blockPass(c, s, tiles, di, dj)]);

  let worst = 0;
  for (let i = 0; i < steps.length; i++) {
    await yieldFn();
    const t0 = performance.now();
    steps[i][1]();
    const ms = performance.now() - t0;
    worst = Math.max(worst, ms);
    onProgress({ i, of: steps.length, label: steps[i][0], ms });
  }
  cached = { on, off, tiles, worstTaskMs: worst };
  return cached;
}

export const EXPECTED = { onPop: 66190, offPop: 23907, tileOnPop: 66418, tileOffPop: 24135 };

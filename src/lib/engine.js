// engine.js — the compute core. Imports NO data.
//
// The blocks arrive as plain Uint8Arrays from whoever owns the RLE. That split
// matters for the single-file build: if the worker imported the data too, the
// 230 KB payload would be embedded twice (once in the page bundle, once inside
// the inlined worker source). Passing the two derived blocks in by transfer
// instead keeps the worker bundle to a few KB and the payload to one copy —
// which is what makes it affordable to ship BOTH a worker path and a
// main-thread path in one artifact and choose at runtime.

import * as HL from './hashlife-ta.js';
import { PHASE_STEP, FRAMES_PER_PERIOD, K, CENTRE } from './constants.js';

export { PHASE_STEP, FRAMES_PER_PERIOD, K, CENTRE };
export const PITCH = 2048;

export function buildPatch(states, blockOn, blockOff) {
  const nON = HL.fromGrid(blockOn, PITCH, PITCH).node;
  const nOFF = HL.fromGrid(blockOff, PITCH, PITCH).node;
  const C = CENTRE;
  const st = (i, j) => {
    const di = i - C, dj = j - C;
    return (Math.abs(di) <= 1 && Math.abs(dj) <= 1) ? states[dj + 1][di + 1] : 0;
  };
  const build = (i, j, L) => {
    if (L === 0) return st(i, j) ? nON : nOFF;
    const h = 1 << (L - 1);
    return HL.join(build(i, j, L - 1), build(i + h, j, L - 1),
                   build(i, j + h, L - 1), build(i + h, j + h, L - 1));
  };
  return build(0, 0, K);
}

export function renderFrame(root, f, out, w, h, x0 = 0, y0 = 0) {
  return renderGen(root, (f % FRAMES_PER_PERIOD) * PHASE_STEP, out, w, h, x0, y0);
}

/** Render at a raw generation count, not a multiple of PHASE_STEP. */
export function renderGen(root, gens, out, w, h, x0 = 0, y0 = 0, scale = 1) {
  HL.beginFrame();
  const { node, ox, oy } = HL.advance(root, Math.max(0, Math.round(gens)));
  out.fill(0);
  HL.blit(node, ox, oy, out, CENTRE * PITCH + x0, CENTRE * PITCH + y0, w, h, w, scale);
  return out;
}

export function packBits(bytes, out) {
  out.fill(0);
  for (let i = 0; i < bytes.length; i++) if (bytes[i]) out[i >> 3] |= 1 << (i & 7);
  return out;
}

/**
 * Warm-up ladder. Measured on a Pixel 9: without it, one task takes 830-909 ms —
 * frame 1, building the whole successor memo chain for a level-17 node in a
 * single uninterruptible recursive descent. Step size barely helps. A geometric
 * ladder of smaller advances does, because each rung populates node structures
 * the next reuses. On device: 830 ms -> 196 ms worst task, after which a full
 * period sweep runs at 0.5-0.9 ms/frame with a 3 ms worst task.
 *
 * Ratio: finer ladders are WORSE, which is not what I expected. Medians of three
 * runs each —
 *
 *   ratio 1.15   235 ms worst rung, 3.06 s total, 809 k nodes
 *   ratio 1.25   152 ms,            2.31 s,       761 k
 *   ratio 1.5    140 ms,            1.68 s,       686 k
 *   ratio 2      116 ms,            1.10 s,       587 k   <- default
 *
 * More rungs means more distinct (node, j) memo entries, so finer subdivision
 * buys nothing on the worst rung and costs both time and memory. An earlier
 * single run suggested 1.5 beat 2; that was noise. These microbenchmarks vary
 * by roughly +/-20% run to run, so treat any single figure with suspicion.
 */
export function warmupSchedule(ratio = 2, step = PHASE_STEP) {
  const out = [];
  for (let g = 1; g < step; g = Math.max(g + 1, Math.round(g * ratio))) out.push(g);
  out.push(step);
  return out;
}

export function warmStep(root, gens) { HL.advance(root, gens); }
export const stats = () => ({ nodes: HL.cacheSize(), bytesPerNode: HL.bytesPerNode() });

// constants.js — deliberately imports NO data.
//
// The 230 KB RLE payload must reach the worker only. If the main thread also
// pulls it in, the single-file build embeds it TWICE (once in the page bundle,
// once in the inlined worker source) and the output nearly doubles. So the UI
// imports constants from here and never touches shell.js.
export const PHASE_STEP = 512;                          // 35328 = 2^9 * 69
export const FRAMES_PER_PERIOD = 35328 / PHASE_STEP;    // 69, exactly
export const K = 6;
export const CENTRE = 1 << (K - 1);
export const FRAME_W = 512, FRAME_H = 512;

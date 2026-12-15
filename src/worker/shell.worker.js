// shell.worker.js — imports engine.js only, never the RLE data.
//
// The blocks arrive by transfer in the init message, so this bundle stays a few
// KB and the 230 KB payload is embedded once. That is what makes it possible to
// ship the worker path AND the main-thread path in one single-file artifact.
//
// Built with worker.format:'iife' for the inline target. Measured on Chrome
// Android at a content:// origin: blob CLASSIC workers start, blob MODULE
// workers do not. So the inlined worker must be classic.

import { buildPatch, renderFrame, packBits, stats, warmupSchedule, warmStep,
         FRAMES_PER_PERIOD, PHASE_STEP, K } from '../lib/engine.js';

let root = null, W = 512, H = 512, scratch = null;
const post = (m, t) => self.postMessage(m, t);

// Announce immediately. Without this the spawn probe has to wait out a 250 ms
// timer before it can distinguish "started fine and is idle" from "failed
// silently", which showed up on device as a 253.5 ms spawn that was almost
// entirely my own timeout.
post({ type: 'boot' });
const nextTask = () => new Promise((r) => setTimeout(r, 0));

self.onmessage = async (e) => {
  const msg = e.data;
  const t0 = performance.now();
  try {
    switch (msg.type) {
      case 'init': {
        W = msg.w ?? 512; H = msg.h ?? 512;
        scratch = new Uint8Array(W * H);
        root = buildPatch(msg.states, new Uint8Array(msg.blockOn), new Uint8Array(msg.blockOff));
        let worst = 0;
        if (msg.warm !== false) {
          for (const g of warmupSchedule(msg.ratio ?? 1.5)) {
            const s = performance.now(); warmStep(root, g);
            worst = Math.max(worst, performance.now() - s);
            post({ type: 'progress', phase: 'warmup', gens: g, ms: performance.now() - s });
            await nextTask();
          }
          for (let f = 0; f < FRAMES_PER_PERIOD; f++) {
            const s = performance.now(); warmStep(root, f * PHASE_STEP);
            worst = Math.max(worst, performance.now() - s);
            if (f % 8 === 0) post({ type: 'progress', phase: 'period', i: f, of: FRAMES_PER_PERIOD });
          }
        }
        post({ type: 'ready', ms: performance.now() - t0, worstTaskMs: worst,
               mainThread: false,
               capabilities: { sharedArrayBuffer: typeof SharedArrayBuffer !== 'undefined',
                 crossOriginIsolated: typeof crossOriginIsolated !== 'undefined' ? crossOriginIsolated : null,
                 atomics: typeof Atomics !== 'undefined' },
               framesPerPeriod: FRAMES_PER_PERIOD, phaseStep: PHASE_STEP, K, ...stats() });
        break;
      }
      case 'attachSAB':
        post({ type: 'sabAttached', unsupported: typeof SharedArrayBuffer === 'undefined' });
        break;
      case 'frame': {
        renderFrame(root, msg.f, scratch, W, H);
        const compute = performance.now() - t0;
        const buf = new Uint8Array((W * H) >> 3);
        packBits(scratch, buf);
        post({ type: 'frame', f: msg.f, mode: 'transfer', bits: buf.buffer,
               compute, total: performance.now() - t0, nodes: stats().nodes }, [buf.buffer]);
        break;
      }
      case 'sweep': {
        let worst = 0;
        for (let f = 0; f < FRAMES_PER_PERIOD; f++) {
          const s = performance.now(); renderFrame(root, f, scratch, W, H);
          worst = Math.max(worst, performance.now() - s);
        }
        post({ type: 'swept', ms: performance.now() - t0, frames: FRAMES_PER_PERIOD,
               worstTaskMs: worst, ...stats() });
        break;
      }
    }
  } catch (err) {
    post({ type: 'error', message: String(err && err.message || err), stack: String(err && err.stack) });
  }
};

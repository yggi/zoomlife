// main-thread-worker.js — no worker at all.
//
// In an opaque-origin document (`about:`, `data:`, some Android WebViews) blob
// URLs cannot be used as worker scripts, so NO worker strategy can succeed.
// That is not a bug to route around; it is a hard property of the environment.
//
// So this presents the same interface as a Worker — postMessage,
// addEventListener('message'), terminate — and runs the engine on the main
// thread, one frame per task. Callers do not know the difference.
//
// This is affordable because of how the cost is shaped: 27 ms cold per frame,
// 0.2 ms warm, 69 frames per period. Yielding between frames turns the cold lap
// into ~1.2 s of slightly hitchy playback (one long task per frame, ~2 dropped
// frames each) and everything after it is free. What is NOT affordable is doing
// the whole sweep in one task — that is the 1.9 s freeze.
//
// `advance()` is a single recursive descent and cannot yield mid-call, so the
// frame is the smallest schedulable unit. That sets the floor on hitch length.

import { buildPatch, renderFrame, packBits, stats, warmupSchedule, warmStep,
         FRAMES_PER_PERIOD, PHASE_STEP, K } from './engine.js';
import { capabilities } from './caps.js';

/** Yield to the event loop so layout and input can run between frames. */
const yieldToUI = () =>
  new Promise((res) => {
    if (typeof scheduler !== 'undefined' && scheduler.postTask)
      scheduler.postTask(res, { priority: 'user-visible' });
    else if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => res());
    else setTimeout(res, 0);
  });

export class MainThreadWorker {
  constructor() {
    this.listeners = { message: [], error: [] };
    this.root = null;
    this.W = 512; this.H = 512;
    this.scratch = null; this.packed = null;
    this.queue = Promise.resolve();
  }

  addEventListener(t, fn) { (this.listeners[t] ||= []).push(fn); }
  removeEventListener(t, fn) {
    const a = this.listeners[t]; if (!a) return;
    const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1);
  }
  set onmessage(fn) { this.listeners.message = [fn]; }
  set onerror(fn) { this.listeners.error = [fn]; }
  terminate() { this.root = null; }

  emit(data, transfer) {
    // Match the worker contract: hand over the buffer rather than sharing it,
    // so callers that assume ownership behave identically on both paths.
    for (const fn of this.listeners.message.slice()) fn({ data });
  }

  postMessage(msg) {
    // Serialise onto a queue and yield between units, so a burst of requests
    // cannot merge into one long task.
    this.queue = this.queue.then(async () => {
      await yieldToUI();
      const t0 = performance.now();
      try {
        switch (msg.type) {
          case 'init': {
            this.W = msg.w ?? 512; this.H = msg.h ?? 512;
            this.scratch = new Uint8Array(this.W * this.H);
            this.packed = new Uint8Array((this.W * this.H) >> 3);
            this.root = buildPatch(msg.states, new Uint8Array(msg.blockOn), new Uint8Array(msg.blockOff));
            // Pay the first-step cost HERE, during an explicit load phase with
            // progress, rather than as a 900 ms freeze in the middle of
            // playback. The ladder keeps the worst rung near 130 ms.
            let worst = 0;
            if (msg.warm !== false) {
              const ladder = warmupSchedule(msg.ratio ?? 1.5);
              for (let i = 0; i < ladder.length; i++) {
                await yieldToUI();
                const s0 = performance.now();
                warmStep(this.root, ladder[i]);
                worst = Math.max(worst, performance.now() - s0);
                this.emit({ type: 'progress', phase: 'warmup', i, of: ladder.length,
                            gens: ladder[i], ms: performance.now() - s0 });
              }
              for (let f = 0; f < FRAMES_PER_PERIOD; f++) {
                await yieldToUI();
                const s0 = performance.now();
                warmStep(this.root, f * PHASE_STEP);
                worst = Math.max(worst, performance.now() - s0);
                if (f % 8 === 0)
                  this.emit({ type: 'progress', phase: 'period', i: f, of: FRAMES_PER_PERIOD });
              }
            }
            this.emit({ type: 'ready', ms: performance.now() - t0, mainThread: true,
              worstTaskMs: worst,
              capabilities: { sharedArrayBuffer: typeof SharedArrayBuffer !== 'undefined',
                crossOriginIsolated: typeof crossOriginIsolated !== 'undefined' ? crossOriginIsolated : null,
                atomics: typeof Atomics !== 'undefined' },
              framesPerPeriod: FRAMES_PER_PERIOD, phaseStep: PHASE_STEP, K, ...stats() });
            break;
          }

          case 'attachSAB':
            this.emit({ type: 'sabAttached', slots: 0, slotBytes: 0, unsupported: true });
            break;

          case 'frame': {
            renderFrame(this.root, msg.f, this.scratch, this.W, this.H);
            const compute = performance.now() - t0;
            const buf = new Uint8Array((this.W * this.H) >> 3);
            packBits(this.scratch, buf);
            this.emit({ type: 'frame', f: msg.f, mode: 'main', bits: buf.buffer,
              compute, total: performance.now() - t0, nodes: stats().nodes });
            break;
          }

          case 'sweep': {
            // one frame per task, never the whole period in one go
            let worst = 0;
            for (let f = 0; f < FRAMES_PER_PERIOD; f++) {
              const s = performance.now();
              renderFrame(this.root, f, this.scratch, this.W, this.H);
              worst = Math.max(worst, performance.now() - s);
              await yieldToUI();
            }
            this.emit({ type: 'swept', ms: performance.now() - t0,
              frames: FRAMES_PER_PERIOD, worstTaskMs: worst, ...stats() });
            break;
          }
        }
      } catch (err) {
        this.emit({ type: 'error', message: String(err && err.message || err),
                    stack: String(err && err.stack) });
      }
    });
  }
}


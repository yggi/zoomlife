// spawn.js — the thing this PoC actually exists to test.
//
// `new Worker(new URL('./w.js', import.meta.url), {type:'module'})` is the
// canonical form and the one Vite understands. But a single-file build has no
// separate URL to point at, so Vite must inline the worker as a base64 module —
// and whether a blob/data-URL module worker actually starts is browser- and
// build-dependent. So try strategies in order and report which one won.
//
// Strategy A is what should work in dev. Strategy B (`?worker&inline`) is what
// should work in the single-file build. If both fail we learn that a
// single-file + worker build is not viable and the shell has to run on the main
// thread behind an idle-callback scheduler instead.

const attempts = [];

export function spawnLog() { return attempts; }

async function tryStrategy(name, fn) {
  const t0 = performance.now();
  try {
    const w = await fn();
    // A worker that fails to parse fires 'error' asynchronously, so wait for
    // either the first message or an error before declaring success.
    const ok = await new Promise((res) => {
      const to = setTimeout(() => res(false), 4000);
      w.addEventListener('error', (ev) => { clearTimeout(to);
        res({ failed: ev.message || ev.filename || ev.type || 'error event' }); }, { once: true });
      w.addEventListener('message', () => { clearTimeout(to); res(true); }, { once: true });
      // The worker posts {type:'boot'} as its first act, so a healthy start is
      // detected immediately. The 250 ms fallback only covers a worker that
      // starts but never speaks.
      setTimeout(() => { clearTimeout(to); res(true); }, 250);
    });
    attempts.push({ name, ok: ok === true, ms: +(performance.now() - t0).toFixed(1),
                    ...(ok && ok.failed ? { error: ok.failed } : {}) });
    if (ok === true) return w;
    w.terminate();
    return null;
  } catch (err) {
    attempts.push({ name, ok: false, error: String(err && err.message || err),
                    ms: +(performance.now() - t0).toFixed(1) });
    return null;
  }
}

/**
 * Which strategies to compile in. Set VITE_WORKER_STRATEGY at build time —
 * this matters because merely REFERENCING `new URL('./w.js', import.meta.url)`
 * makes Vite emit a standalone worker chunk, which defeats a single-file build
 * even if that strategy is never the one that runs. The switch has to be at
 * build time, not runtime.
 */
const WANT = (typeof import.meta.env !== 'undefined' && import.meta.env.VITE_WORKER_STRATEGY)
  || 'all';
const want = (n) => WANT === 'all' || WANT === n;

// Runtime choice, viable now that the worker bundle carries no data: the extra
// cost of shipping both paths is a few KB, not 230.
//
//   Claude app WebView   blob: is rewritten to blob-request:// and rejected
//                        cross-origin -> falls through to main thread
//   Chrome Android,      blob CLASSIC workers start (module ones do not), so
//   content:// origin    worker.format:'iife' gives a real worker here
import InlineShellWorker from '../worker/shell.worker.js?worker&inline';
import { MainThreadWorker } from './main-thread-worker.js';

export async function spawnShellWorker() {
  attempts.length = 0;
  const b = await tryStrategy('?worker&inline (classic blob worker)',
    async () => new InlineShellWorker());
  if (b) return { worker: b, strategy: 'inline-classic' };
  attempts.push({ name: 'main thread (fallback)', ok: true, ms: 0 });
  return { worker: new MainThreadWorker(), strategy: 'main-thread' };
}

export { capabilities } from './caps.js';

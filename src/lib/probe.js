// probe.js — isolate WHY a worker failed.
//
// A bare "no worker strategy worked" is not actionable. There are four
// distinguishable causes and they imply different fixes:
//
//   Blob/createObjectURL unavailable    -> nothing blob-based can work
//   classic blob worker OK, module not  -> fix is worker.format:'iife' in Vite
//   neither blob worker works           -> opaque origin or CSP worker-src
//   Worker constructor absent           -> no workers at all
//
// An `about:` or `data:` document has an OPAQUE origin. Blob URLs minted there
// cannot be fetched as worker scripts, so every blob strategy fails regardless
// of format. That is the case inside an Android WebView that loads content
// without a real origin.

const CLASSIC = 'self.onmessage=function(){self.postMessage("ok")};self.postMessage("boot");';
const MODULE = 'const t=1;self.onmessage=()=>self.postMessage("ok");self.postMessage("boot");';

function startWorker(url, type) {
  return new Promise((res) => {
    let w;
    try { w = new Worker(url, type ? { type } : undefined); }
    catch (err) { res({ ok: false, why: 'constructor threw', detail: String(err && err.message || err) }); return; }
    const done = (r) => { clearTimeout(to); try { w.terminate(); } catch {} res(r); };
    const to = setTimeout(() => done({ ok: false, why: 'timeout (no boot message in 2500 ms)' }), 2500);
    w.addEventListener('message', (e) => done({ ok: true, first: String(e.data) }));
    w.addEventListener('error', (e) =>
      done({ ok: false, why: 'error event', detail: e.message || e.filename || e.type }));
    w.addEventListener('messageerror', () => done({ ok: false, why: 'messageerror' }));
  });
}

export async function probe() {
  const out = {
    origin: typeof location !== 'undefined' ? location.origin : null,
    protocol: typeof location !== 'undefined' ? location.protocol : null,
    opaqueOrigin: typeof location !== 'undefined'
      ? (location.origin === 'null' || location.protocol === 'about:' || location.protocol === 'data:')
      : null,
    hasWorker: typeof Worker !== 'undefined',
    hasBlob: typeof Blob !== 'undefined',
    hasCreateObjectURL: typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function',
    tests: {},
  };
  if (!out.hasWorker) { out.verdict = 'no Worker constructor at all'; return out; }

  // can we even mint a blob URL?
  let blobUrlC = null, blobUrlM = null;
  try {
    blobUrlC = URL.createObjectURL(new Blob([CLASSIC], { type: 'text/javascript' }));
    blobUrlM = URL.createObjectURL(new Blob([MODULE], { type: 'text/javascript' }));
    out.tests.createObjectURL = { ok: true, sample: String(blobUrlC).slice(0, 48),
      schemeRewritten: !String(blobUrlC).startsWith('blob:') };
  } catch (err) {
    out.tests.createObjectURL = { ok: false, detail: String(err && err.message || err) };
    out.verdict = 'URL.createObjectURL unavailable — no blob strategy can work';
    return out;
  }

  out.tests.blobClassic = await startWorker(blobUrlC, undefined);
  out.tests.blobModule = await startWorker(blobUrlM, 'module');
  out.tests.dataModule = await startWorker(
    'data:text/javascript,' + encodeURIComponent(MODULE), 'module');

  const { blobClassic: c, blobModule: m } = out.tests;
  // The Claude app WebView rewrites blob: URLs to a custom `blob-request://`
  // scheme served from a different origin, so the Worker constructor rejects
  // them as cross-origin even though createObjectURL succeeded. That is a
  // stricter and more specific cause than a plain opaque origin, and it means a
  // normal browser at file:// or https:// may well behave differently.
  const rewritten = out.tests.createObjectURL.schemeRewritten;
  out.verdict =
    m.ok ? 'blob module workers work — use ?worker&inline as is'
    : c.ok ? "blob CLASSIC workers work but module does not — set worker.format:'iife'"
    : rewritten ? 'blob URLs are rewritten to a non-blob scheme and rejected as '
        + 'cross-origin — host-specific, no worker possible; use the main-thread build'
    : out.opaqueOrigin ? 'opaque origin: blob workers are blocked; use the main-thread build'
    : 'blob workers blocked (likely CSP worker-src) — check response headers';
  return out;
}

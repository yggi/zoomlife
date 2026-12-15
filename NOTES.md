# quine tower — harness measurement log

> This is the running lab notebook from the first phase of the project:
> getting one self-contained file to start a worker (or correctly decline to)
> in every environment, and getting the first frame to arrive without a
> second-long freeze. It is kept because the numbers are real and were measured
> on device, not because it describes the current UI — see `README.md` for
> that. Figures below belong to the `index.html` harness; some predate the
> zoom target entirely.

Vite 8 + Svelte 5 (runes) + Vitest 4. Two build targets, and the difference
between them is the whole point.

    npm install
    npm test            # 9 engine tests, ~6 s
    npm run dev         # served, COOP/COEP set -> SharedArrayBuffer available
    npm run build        && npm run preview      # multi-file
    npm run build:sf     && npm run preview:sf   # single file

## What is already established (in Node)

- The single-file build is **one file, 283 KB**, no external `.js`.
- The multi-file build keeps the worker as a separate 240 KB chunk and the page
  bundle at 41.85 KB.
- Vite inlines the worker as a `Blob` with `{type:'module'}` and
  `URL.createObjectURL`, revoking the object URL from inside the worker.
- 9/9 tests pass: RLE populations (66418 / 24135), border agreement = 0,
  derived blocks (66190 / 23907), glider exact to 35328 gens, `blit` == `getCell`,
  patch assembly under 20k nodes, and the blinker oscillating across three
  OTCA periods.

## Two findings that shaped the structure

**The spawn strategy must be chosen at build time, not runtime.** Merely
*referencing* `new Worker(new URL('./w.js', import.meta.url))` anywhere in the
module graph makes Vite emit a standalone worker chunk — even inside a branch
that never executes, and even in single-file mode. So there are two modules,
`spawn-url.js` and `spawn-inline.js`, selected by the `#spawn` alias in
`vite.config.js`. A runtime fallback chain is impossible.

**Keep the RLE payload out of the main thread.** `constants.js` exists solely so
the UI can get `FRAMES_PER_PERIOD` without importing `shell.js` and dragging in
the 230 KB of metapixel data. If both the page bundle and the inlined worker
include it, the single-file output nearly doubles.

## Verified: one artifact, both origins

`dist-auto/index.html`, unmodified, on the same device.

| | Claude app WebView (`about:`) | downloaded file (`content://`) |
|---|---|---|
| blob URLs | rewritten to `blob-request://` | normal `blob:null/...` |
| classic blob worker | rejected cross-origin | **starts** |
| strategy chosen | `main-thread` (fallback) | **`inline-classic`** |
| blocks (20 chunks) | worst 11 ms | worst 24 ms |
| patch ready | 1.44 s, worst task **101 ms** | 1.35 s, worst task **84 ms** |
| where the 84-101 ms lands | **on the main thread** | **inside the worker** |
| period sweep | 0.9 ms/frame, worst 3 ms | 0.5 ms/frame, worst 4 ms |
| frame delivery (warm) | median **0.7 ms**, 44.7 MB/s | median 1.3 ms, 23.7 MB/s |

Two things worth reading off this.

**The worker's real value here is not throughput — it is that the load hitch
disappears.** Frame delivery is about 2x *slower* through a worker (1.3 ms vs
0.7 ms median, 23.7 vs 44.7 MB/s), because a real `postMessage` plus transfer
costs more than the in-process shim calling its listener synchronously. Both are
far under any frame budget. What the worker buys is that the 84 ms warm-up rung
never touches the main thread at all, so the load phase has no visible hitch.
The main-thread build has a 101 ms one.

**The 253.5 ms spawn was my own timeout.** `tryStrategy` waited 250 ms before
declaring a silent worker healthy. The worker now posts `{type:'boot'}` as its
first act, so a good start is detected on the first message and the 250 ms timer
only covers a worker that starts but never speaks.

## Measured on device — both origins

### Claude app WebView (`about:`, opaque, blob rewritten) — `dist-auto`

    FAIL ?worker&inline (classic blob worker) — error (11.3 ms)
    OK   main thread (fallback)
    patch ready 1.44 s — 686197 nodes, worst task 101 ms [main thread]
    period sweep 0.06 s / 69 frames = 0.9 ms/frame, worst 3 ms
    transfer warm: median 0.7 ms, 44.7 MB/s

The runtime fallback fires exactly as designed.

### Downloaded file (`content://`, not opaque, blob NOT rewritten) — `dist-mt`

    blobClassic ok · blobModule error · dataModule ok
    patch ready 1.24 s — worst task 99 ms [main thread]
    period sweep 0.04 s / 69 frames = 0.5 ms/frame, worst 4 ms
    transfer warm: median 0.6 ms, 47.4 MB/s

The log said `main thread (no worker)`, which is `spawn-main`'s wording — so this
was `dist-mt`. `dist-auto` says `main thread (fallback)` on fallback and
`[in worker]` otherwise. **The worker half of the single-artifact claim is still
unverified**; the probe says a classic blob worker should start here.

## Two things repeated measurement corrected

### Finer warm-up ladders are worse, not better

Medians of three runs each:

| ratio | worst rung | total | nodes |
|---|---|---|---|
| 1.15 | 235 ms | 3.06 s | 809 k |
| 1.25 | 152 ms | 2.31 s | 761 k |
| 1.5 | 140 ms | 1.68 s | 686 k |
| **2** | **116 ms** | **1.10 s** | **587 k** |

More rungs means more distinct `(node, j)` memo entries, so finer subdivision
buys nothing on the worst rung and costs time and memory. An earlier single run
had 1.5 beating 2 (134 vs 188 ms); that was noise. **Default is now ratio 2**,
also 15% less memory. These microbenchmarks vary ~+/-20% run to run — treat any
single figure with suspicion, including these.

### Block derivation was an unmeasured long task

Moving the RLE decode out of `init` improved the reported worst task partly by
moving work outside the measured window. Unchunked: 4 tasks, worst 88 ms.
`blocksAsync` splits it into 2 decodes plus 9 overhang passes per block —
**20 tasks, worst ~11 ms** — and reports its own worst task so it cannot hide.

## Measured on device

### Downloaded file, Chrome Android, `content://` origin — the warm-up ladder holds

| | before ladder | after ladder |
|---|---|---|
| patch ready | 352 ms | 2.98 s (includes full pre-render) |
| **worst single task** | **830 ms** | **196 ms** |
| period sweep | 1.82 s, 26.3 ms/frame | **0.05 s, 0.8 ms/frame, worst 2 ms** |
| nodes | 561 003 @ 79 B | 686 197 @ **64 B** = 44 MB |
| frame delivery | median 1.7 ms, 17 MB/s | median **1.1 ms**, **26 MB/s** |

196 ms against 134 ms in the container — 1.5x, at the optimistic end of the
2-3x I expected, and comfortably under the ~300 ms threshold that would have
forced rewriting `advance()` into a resumable state machine. **That rewrite is
not needed.** After load, playback is effectively free: 0.8 ms/frame with a 2 ms
worst task.

(64 B/node against 79 B is not a change in the layout — it is occupancy. 686 k
nodes against a 1 048 576 slot capacity is 65% full versus 53%.)

### A real worker IS available outside the app

    content:// origin, NOT opaque
    createObjectURL -> "blob:null/813a5901-..."   (not rewritten)
    blobClassic  ok  "boot"
    blobModule   error event
    dataModule   ok  "boot"

So blob **classic** workers start where blob **module** workers do not — exactly
the case the probe was built to distinguish, and the fix is one line:
`worker.format: 'iife'`. Vite's inline template then emits
`new Worker(blobUrl, {name})` with no `type:'module'`, plus a `data:` URL
fallback which your probe also confirms works.

Inside the Claude app it still cannot work: `blob:` is rewritten to
`blob-request://` and rejected as cross-origin to
`https://www.claudeusercontent.com`. Classic and module fail identically there,
so `iife` does not help — that environment needs the main-thread path.

### Restructure: the worker no longer carries the data

Previously the worker bundle imported the RLE, so shipping both a worker path
and a main-thread path in one file would have embedded the 230 KB payload twice.
Now `engine.js` holds the compute core and imports no data; the two derived
blocks are handed over **by transfer** in the init message. The worker bundle is
a few KB, so a runtime fallback costs **4 KB** (284 -> 288 KB) instead of 230.

That makes one artifact that works everywhere: try the inline classic worker,
fall back to the main thread if the constructor throws.

## Four build targets

| target | command | output | worker |
|---|---|---|---|
| served | `npm run build` | 4 files | real module worker |
| **any origin, one file** | **`npm run build:auto`** | **one file, 288 KB** | **classic blob worker, main-thread fallback** |
| one file, worker only | `npm run build:sf` | one file, 284 KB | inlined classic worker |
| one file, main thread only | `npm run build:mt` | one file, 284 KB | none |

`build:auto` is the one to ship. Verified: RLE payload present once, worker
constructed without `type:'module'`.

## Earlier: Claude app WebView, Pixel 9 (old build, no ladder)

## Measured: Claude app WebView, Pixel 9, Android 17, Chrome 150

Rendering is correct (frame 12 shows real OTCA interior — rails, periodic
structures). The main-thread fallback works.

| | |
|---|---|
| patch ready (RLE decode + blocks + assembly) | 345 ms |
| period sweep | 2.08 s / 69 frames = 30.1 ms/frame |
| **worst single task** | **909 ms** |
| nodes / memory | 561 003 / 79 bytes/node / 44 MB, no tab kill |
| warm frame delivery | median **1.6 ms**, p95 2.3 ms, 18 MB/s |

Two corrections came out of this.

### The worker failure is host-specific, not an opaque-origin rule

    createObjectURL -> "blob-request://blob-1786188724928-0.756..."
    Worker: Script at 'blob-request://...' cannot be accessed
            from origin 'https://www.claudeusercontent.com'

`location.protocol` reports `about:` and origin `null`, but the real security
origin is `https://www.claudeusercontent.com`, and the app **rewrites `blob:`
URLs to a custom `blob-request://` scheme** served from elsewhere. So
`createObjectURL` succeeds and the Worker constructor then rejects the result as
cross-origin. Classic and module both fail identically, so `worker.format:'iife'`
would not have helped.

This is narrower than I claimed. It says nothing about `file://` in a normal
browser, which may well work. The probe now detects the rewrite specifically
(`schemeRewritten`) and says so.

### The 909 ms task is frame 1, and a warm-up ladder fixes it

Not a periodic spike: it is the first real step, which builds the whole successor
memo chain for a level-17 node in one uninterruptible recursive descent. The
30 ms/frame average hid it entirely.

Step size barely helps — step 64 brings the worst task only 628 -> 388 ms while
costing 50% more nodes and more total time. What works is warming through a
geometric ladder of smaller advances, because each rung populates node structures
the next one reuses:

| warm-up | worst task | nodes |
|---|---|---|
| none | 875 ms | 561 k |
| powers of two | 188 ms | 587 k |
| **geometric r=1.5** | **134 ms** | 686 k |

`init` now walks the ladder and then pre-renders the whole period, yielding
between rungs and reporting progress, so the cost is paid during an explicit
load phase instead of freezing playback. Since warm delivery measured 1.6 ms on
your device, playback after load should be entirely smooth.

## Earlier result (same device, before the fallback existed)

    protocol: "about:"   origin: opaque
    crossOriginIsolated: false   sharedArrayBuffer: false
    FAIL ?worker&inline (Blob module worker) — 9.6 ms
    no worker strategy worked

An `about:` document has an **opaque origin**, and a blob URL minted there
cannot be fetched as a worker script. This is not fixable by changing worker
format or bundling: no worker of any kind can start in that document. It failed
in 9.6 ms, i.e. immediately, which is consistent with the script load being
refused rather than the module failing to parse.

Two things were added in response:

- **`probe.py`-style diagnosis** (`src/lib/probe.js`, button 0). It runs four
  control tests — `createObjectURL`, a classic blob worker, a module blob
  worker, and a `data:` module worker — and returns a verdict that distinguishes
  *opaque origin* from *CSP worker-src* from *module-format unsupported* (which
  would be fixed by `worker.format:'iife'`). Please run it in each environment;
  it turns "no worker strategy worked" into an actionable cause.
- **A no-worker target** (`npm run build:mt`). `spawn-main.js` presents the same
  interface as a `Worker` — `postMessage`, `addEventListener('message')`,
  `terminate` — and runs the engine on the main thread, **one frame per task**,
  yielding via `scheduler.postTask` or `requestAnimationFrame` between frames.
  Nothing upstream knows the difference.

Why one frame per task is the right unit: cold is 27 ms/frame, warm 0.2 ms, 69
frames per period. Yielding between frames makes the cold lap ~1.2 s of hitchy
playback and everything after it free. `advance()` is a single recursive descent
and cannot yield mid-call, so the frame is the smallest schedulable unit — that
sets the floor on hitch length, and it is why the whole-period sweep must never
run in one task.

## Three build targets

| target | command | output | worker |
|---|---|---|---|
| served | `npm run build` | 4 files, worker as a 240 KB chunk | real module worker |
| single file, served | `npm run build:sf` | **one file, 280 KB** | inlined blob module worker |
| single file, any origin | `npm run build:mt` | **one file, 280 KB** | none — main thread |

`build:mt` contains no blob-worker code (`revokeObjectURL(import.meta.url)`, the
Vite inline-worker preamble, is absent). All three are the same size because the
230 KB payload appears exactly once in each.

**SharedArrayBuffer is unreachable in the WebView and from `file://`** — it needs
COOP+COEP, which cannot be set on a document with no origin. Buttons 3 and 4 are
only comparable under `npm run preview`.

## What needs a real browser — please report back

1. **`dist-auto/index.html` in both places.** In the app it should log
   `[main thread]`; as a downloaded file it should log `[in worker]`. That is
   the single-artifact claim, and it is the one thing still unverified.
2. **`dist-mt/index.html` in the Claude app.** This is the one that matters. Run
   button 1, then 2, then 5. Button 2 now reports **worst single task** — that
   number is the hitch you would feel, and it decides whether one frame per task
   is fine or needs sub-frame slicing (which would mean restructuring
   `advance()` into a resumable state machine, a real change).
2. **Button 0 in each environment** — the app WebView, `file://`, and a served
   page. Chiefly: does the classic blob worker succeed where the module one
   fails? If so, `worker.format:'iife'` recovers workers for `file://` and only
   the opaque-origin case needs `build:mt`.
3. **`file://`** — `dist-sf/index.html` from disk. `file://` has an opaque
   origin too in most browsers, so I expect this to fail like the WebView, but
   Chrome and Firefox differ here and I would rather measure than assume.
4. **Served, `npm run preview`** — buttons 3 vs 4. This is the only place SAB can
   work. Node gave 27 ms/frame cold, 0.2 ms warm; the question is whether SAB
   beats transfer once warm, since at 32 KB/frame the copy may not be the
   bottleneck at all.
5. **Memory on the Pixel 9.** Exposure is ~44 MB of typed arrays plus transient
   decode buffers (two 4.24 MB tile bitmaps and two 4.19 MB blocks, all
   discardable after `buildPatch`). Watch for a tab kill during button 2.

`mini.html` / `npm run probe:inline` is a stripped inline-worker probe with no
Svelte and no UI, for isolating a spawn failure from anything else.

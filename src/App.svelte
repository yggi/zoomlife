<script>
  import { spawnShellWorker, spawnLog, capabilities } from '#spawn';
  import { probe } from './lib/probe.js';
  import { FRAMES_PER_PERIOD } from './lib/constants.js';
  import { prepareBlocksAsync } from './lib/shell.js';

  const W = 512, H = 512, SLOT = (W * H) >> 3, SLOTS = 8;
  const states = [[0, 0, 0], [1, 1, 1], [0, 0, 0]];   // blinker

  let caps = $state(capabilities());
  let log = $state([]);
  let strategy = $state(null);
  let ready = $state(null);
  let results = $state([]);
  let busy = $state(false);
  let probed = $state(null);
  let canvas;
  let worker = null;
  let sab = null;

  const say = (s) => { log = [...log, s]; };

  function rpc(msg, transfer, until = 'any') {
    return new Promise((res, rej) => {
      const h = (e) => {
        const d = e.data;
        if (d.type === 'error') { worker.removeEventListener('message', h); rej(new Error(d.message)); return; }
        if (until === 'any' || d.type === until) { worker.removeEventListener('message', h); res(d); }
      };
      worker.addEventListener('message', h);
      if (transfer) worker.postMessage(msg, transfer); else worker.postMessage(msg);
    });
  }

  async function runProbe() {
    busy = true;
    probed = await probe();
    say('probe verdict: ' + probed.verdict);
    busy = false;
  }

  async function boot() {
    busy = true; log = []; results = [];
    say('spawning worker…');
    const s = await spawnShellWorker();
    log = [...log, ...spawnLog().map(a =>
      `  ${a.ok ? 'OK  ' : 'FAIL'} ${a.name}${a.error ? ' — ' + a.error : ''} (${a.ms} ms)`)];
    strategy = s.strategy;
    if (!s.worker) { say('no worker strategy worked'); busy = false; return; }
    worker = s.worker;
    say(`strategy: ${s.strategy}`);
    say('decoding RLE and deriving the two blocks…');
    say('  …');
    const yieldFn = () => new Promise((r) =>
      typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => r()) : setTimeout(r, 0));
    const blk = await prepareBlocksAsync(yieldFn, (p) => {
      log = [...log.slice(0, -1), `  ${p.label} ${p.i + 1}/${p.of} — ${p.ms.toFixed(0)} ms`];
    });
    say(`blocks ready (${(blk.on.length / 1e6).toFixed(2)} MB each), ` +
        `worst task ${blk.worstTaskMs.toFixed(0)} ms — handing to ${s.strategy}`);
    const onProg = (e) => { if (e.data.type === 'progress') {
      const d = e.data;
      log = [...log.slice(0, -1), d.phase === 'warmup'
        ? `  warm-up rung ${d.i + 1}/${d.of} (advance ${d.gens}) ${d.ms.toFixed(0)} ms`
        : `  pre-rendering period ${d.i}/${d.of}`]; } };
    worker.addEventListener('message', onProg);
    say('  …');
    // Transfer the blocks: zero copy, and it means the worker bundle never
    // needs the RLE payload.
    const onBuf = blk.on.slice().buffer, offBuf = blk.off.slice().buffer;
    ready = await rpc({ type: 'init', states, w: W, h: H,
                        blockOn: onBuf, blockOff: offBuf },
                      [onBuf, offBuf], 'ready');
    worker.removeEventListener('message', onProg);
    say(`patch ready in ${(ready.ms / 1000).toFixed(2)} s — ${ready.nodes} nodes` +
        (ready.worstTaskMs ? `, worst task ${ready.worstTaskMs.toFixed(0)} ms` : '') +
        (ready.mainThread === false ? ' [in worker]' : ' [main thread]'));
    caps = { ...caps, worker: ready.capabilities };
    busy = false;
  }

  async function benchTransfer() {
    busy = true;
    const N = FRAMES_PER_PERIOD;
    let compute = 0, total = 0, bytes = 0;
    const gaps = [];
    let last = performance.now();
    for (let f = 0; f < N; f++) {
      const r = await rpc({ type: 'frame', f, mode: 'transfer' }, undefined, 'frame');
      const now = performance.now(); gaps.push(now - last); last = now;
      compute += r.compute; total += r.total; bytes += SLOT;
    }
    results = [...results, row('transfer (cold)', N, compute, gaps, bytes)];
    // second lap: warm
    compute = 0; gaps.length = 0; last = performance.now();
    for (let f = 0; f < N; f++) {
      const r = await rpc({ type: 'frame', f, mode: 'transfer' }, undefined, 'frame');
      const now = performance.now(); gaps.push(now - last); last = now;
      compute += r.compute;
    }
    results = [...results, row('transfer (warm)', N, compute, gaps, bytes)];
    busy = false;
  }

  async function benchShared() {
    busy = true;
    if (typeof SharedArrayBuffer === 'undefined') {
      say('SharedArrayBuffer unavailable — needs crossOriginIsolated (COOP+COEP)');
      busy = false; return;
    }
    sab = new SharedArrayBuffer(4 + SLOTS * SLOT);
    await rpc({ type: 'attachSAB', sab, slots: SLOTS, slotBytes: SLOT }, undefined, 'sabAttached');
    const view = new Uint8Array(sab);
    const N = FRAMES_PER_PERIOD;
    // warm first so we compare delivery, not compute
    for (let f = 0; f < N; f++) await rpc({ type: 'frame', f, mode: 'shared' }, undefined, 'frame');
    let compute = 0, read = 0; const gaps = []; let last = performance.now();
    for (let f = 0; f < N; f++) {
      const r = await rpc({ type: 'frame', f, mode: 'shared' }, undefined, 'frame');
      const t = performance.now();
      let acc = 0;
      const base = 4 + r.slot * SLOT;
      for (let i = 0; i < SLOT; i += 64) acc += view[base + i];   // touch the pages
      read += performance.now() - t;
      const now = performance.now(); gaps.push(now - last); last = now;
      compute += r.compute;
      if (acc === -1) say('unreachable');
    }
    results = [...results, { ...row('shared (warm)', N, compute, gaps, N * SLOT),
                             readMs: +read.toFixed(2) }];
    busy = false;
  }

  function row(name, n, compute, gaps, bytes) {
    const g = [...gaps].sort((a, b) => a - b);
    return {
      mode: name, frames: n,
      computeMs: +(compute / n).toFixed(2),
      medianMs: +g[g.length >> 1].toFixed(2),
      p95Ms: +g[Math.floor(g.length * 0.95)].toFixed(2),
      worstMs: +g[g.length - 1].toFixed(2),
      MBps: +((bytes / 1e6) / (gaps.reduce((a, b) => a + b, 0) / 1000)).toFixed(1),
    };
  }

  async function sweep() {
    busy = true;
    const r = await rpc({ type: 'sweep' }, undefined, 'swept');
    say(`period sweep: ${(r.ms / 1000).toFixed(2)} s for ${r.frames} frames ` +
        `(${(r.ms / r.frames).toFixed(1)} ms/frame), ${r.nodes} nodes, ` +
        `${r.bytesPerNode.toFixed(0)} bytes/node` +
        (r.worstTaskMs ? ` — worst single task ${r.worstTaskMs.toFixed(0)} ms` : ''));
    busy = false;
  }

  async function draw() {
    busy = true;
    const r = await rpc({ type: 'frame', f: 12, mode: 'transfer' }, undefined, 'frame');
    const bits = new Uint8Array(r.bits);
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(W, H);
    for (let i = 0; i < W * H; i++) {
      const v = (bits[i >> 3] >> (i & 7)) & 1 ? 235 : 18;
      img.data[i * 4] = v; img.data[i * 4 + 1] = v; img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    busy = false;
  }
</script>

<main>
  <h1>quine tower — browser harness</h1>

  <section>
    <h2>environment</h2>
    <pre>{JSON.stringify(caps, null, 1)}</pre>
  </section>

  <section>
    <h2>actions</h2>
    <button onclick={runProbe} disabled={busy}>0. probe worker support</button>
    <button onclick={boot} disabled={busy}>1. spawn worker + build patch</button>
    <button onclick={sweep} disabled={busy || !ready}>2. sweep one period</button>
    <button onclick={benchTransfer} disabled={busy || !ready}>3. bench transfer</button>
    <button onclick={benchShared} disabled={busy || !ready}>4. bench SharedArrayBuffer</button>
    <button onclick={draw} disabled={busy || !ready}>5. draw a frame</button>
    {#if strategy}<p>worker strategy: <b>{strategy}</b></p>{/if}
  </section>

  {#if probed}
    <section>
      <h2>worker probe</h2>
      <p class="verdict">{probed.verdict}</p>
      <pre>{JSON.stringify(probed, null, 1)}</pre>
    </section>
  {/if}

  {#if log.length}
    <section><h2>log</h2><pre>{log.join('\n')}</pre></section>
  {/if}

  {#if results.length}
    <section>
      <h2>results</h2>
      <table>
        <thead><tr>
          {#each Object.keys(results[0]) as k}<th>{k}</th>{/each}
        </tr></thead>
        <tbody>
          {#each results as r}
            <tr>{#each Object.keys(results[0]) as k}<td>{r[k] ?? ''}</td>{/each}</tr>
          {/each}
        </tbody>
      </table>
    </section>
  {/if}

  <section>
    <h2>frame 12 (512×512 of the centre metacell)</h2>
    <canvas bind:this={canvas} width={W} height={H}></canvas>
  </section>
</main>

<style>
  :global(body) { margin: 0; background: #0d0f12; color: #d6dae0; }
  main { font: 13px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace;
         max-width: 900px; margin: 0 auto; padding: 24px; }
  h1 { font-size: 15px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase;
       color: #7fd1c1; border-bottom: 1px solid #22282f; padding-bottom: 10px; }
  h2 { font-size: 11px; font-weight: 600; letter-spacing: .12em; text-transform: uppercase;
       color: #6b7580; margin: 26px 0 8px; }
  pre { background: #12161b; border: 1px solid #1e242b; border-radius: 3px;
        padding: 10px; overflow-x: auto; margin: 0; white-space: pre-wrap; }
  button { font: inherit; background: #1a1f26; color: #d6dae0; border: 1px solid #2b333c;
           border-radius: 3px; padding: 7px 11px; margin: 0 6px 6px 0; cursor: pointer; }
  button:hover:not(:disabled) { background: #222a33; border-color: #3d4753; }
  button:disabled { opacity: .4; cursor: default; }
  table { border-collapse: collapse; width: 100%; }
  th, td { text-align: right; padding: 5px 9px; border-bottom: 1px solid #1e242b; }
  th { color: #6b7580; font-weight: 600; font-size: 11px; }
  th:first-child, td:first-child { text-align: left; }
  canvas { image-rendering: pixelated; border: 1px solid #1e242b; width: 100%; max-width: 512px; }
  b { color: #7fd1c1; }
  .verdict { background: #1b1410; border-left: 3px solid #d09a5c; padding: 9px 12px;
             margin: 0 0 10px; color: #e6c9a4; }
</style>

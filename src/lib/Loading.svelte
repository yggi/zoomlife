<script>
  import { onMount, onDestroy } from 'svelte';
  import { fade } from 'svelte/transition';
  import { Life } from './life-mini.js';

  /**
   * The loading screen: a random soup running under the same ordinary Life
   * engine the introduction uses, with a spinner over it.
   *
   * Deriving the boot animation from a real soup rather than a decorative loop
   * means the first thing shown is the subject itself. It costs nothing extra —
   * the engine was already in the bundle for the help pages.
   */
  let { ready = false, note = '' } = $props();

  const CELL = 7;
  let canvas, ctx, life = null, raf = 0, acc = 0, last = 0;
  let gone = $state(false);

  // onDestroy belongs to the COMPONENT, not to the {#if} block: when `gone`
  // flips, the div unmounts and bind:this nulls the canvas while the component
  // lives on with its rAF still scheduled. So stop the loop here, and guard the
  // frame as well — the last scheduled callback can still land.
  $effect(() => {
    if (!ready) return;
    const id = setTimeout(() => { gone = true; cancelAnimationFrame(raf); raf = 0; }, 480);
    return () => clearTimeout(id);
  });

  function build() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(8, Math.ceil(window.innerWidth / CELL));
    const h = Math.max(8, Math.ceil(window.innerHeight / CELL));
    const cells = new Uint8Array(w * h);
    for (let i = 0; i < cells.length; i++) cells[i] = Math.random() < 0.32 ? 1 : 0;
    life = new Life({ w, h, cells }, true);       // torus, so the soup never stalls at an edge
    canvas.width = Math.round(window.innerWidth * dpr);
    canvas.height = Math.round(window.innerHeight * dpr);
    ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
  }

  function draw() {
    if (!ctx || !life || !canvas) return;
    ctx.fillStyle = '#0b0e11';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#1d2830';
    for (let y = 0; y < life.h; y++)
      for (let x = 0; x < life.w; x++)
        if (life.cells[y * life.w + x]) ctx.fillRect(x * CELL, y * CELL, CELL - 1, CELL - 1);
  }

  function frame(t) {
    if (gone || !canvas) { raf = 0; return; }
    raf = requestAnimationFrame(frame);
    const dt = last ? Math.min(0.2, (t - last) / 1000) : 0;
    last = t;
    acc += dt * 12;
    let did = false;
    while (acc >= 1) { acc -= 1; life.step(); did = true; }
    if (did) draw();
  }

  onMount(() => { build(); draw(); raf = requestAnimationFrame(frame); });
  onDestroy(() => cancelAnimationFrame(raf));
</script>

{#if !gone}
  <div class="boot" class:out={ready} out:fade={{ duration: 420 }}>
    <canvas bind:this={canvas}></canvas>
    <div class="mid">
      <div class="spin" aria-hidden="true"></div>
      <div class="txt">loading</div>
      {#if note}<div class="note">{note}</div>{/if}
    </div>
  </div>
{/if}

<style>
  .boot { position: fixed; inset: 0; z-index: 20; background: #0b0e11;
          transition: opacity .42s ease; }
  .boot.out { opacity: 0; }
  canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }

  .mid { position: absolute; inset: 0; display: flex; flex-direction: column;
         align-items: center; justify-content: center; gap: 14px; }
  .spin { width: 62px; height: 62px; border-radius: 50%;
          border: 2px solid #1e2a33; border-top-color: #7fd1c1;
          animation: turn 1s linear infinite; }
  .txt { font: 11px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
         letter-spacing: .28em; text-transform: uppercase; color: #7fd1c1; }
  .note { font: 11px/1 ui-monospace, SFMono-Regular, Menlo, monospace; color: #4d5560;
          max-width: 70vw; text-align: center; }
  @keyframes turn { to { transform: rotate(360deg); } }
</style>

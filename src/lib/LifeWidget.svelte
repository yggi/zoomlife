<script>
  import { onMount, onDestroy } from 'svelte';
  import { parsePattern, padPattern, parseSpec, Life } from './life-mini.js';

  let { info = '', body = '' } = $props();

  const spec = parseSpec(info);
  const life = new Life(padPattern(parsePattern(body), spec.pad), spec.wrap);

  let canvas, ctx, raf = 0, acc = 0, last = 0;
  let running = $state(true);
  let gen = $state(0);
  let pop = $state(life.population);

  function draw() {
    if (!ctx) return;
    const cw = canvas.width / life.w;
    ctx.fillStyle = '#0b0e11';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    // grid lines only while cells are big enough to have an inside
    if (cw >= 6) {
      ctx.strokeStyle = '#161c22'; ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 0; x <= life.w; x++) { ctx.moveTo(x * cw, 0); ctx.lineTo(x * cw, canvas.height); }
      for (let y = 0; y <= life.h; y++) { ctx.moveTo(0, y * cw); ctx.lineTo(canvas.width, y * cw); }
      ctx.stroke();
    }
    ctx.fillStyle = '#cfe8dd';
    const r = Math.max(1, cw - (cw >= 6 ? 1.5 : 0));
    for (let y = 0; y < life.h; y++)
      for (let x = 0; x < life.w; x++)
        if (life.cells[y * life.w + x]) ctx.fillRect(x * cw + (cw - r) / 2, y * cw + (cw - r) / 2, r, r);
  }

  function frame(t) {
    raf = requestAnimationFrame(frame);
    const dt = last ? Math.min(0.25, (t - last) / 1000) : 0;
    last = t;
    if (!running) return;
    acc += dt * spec.speed;
    let did = false;
    while (acc >= 1) {
      acc -= 1;
      if (spec.loop && life.gen >= spec.loop) life.reset(); else life.step();
      did = true;
    }
    if (did) { gen = life.gen; pop = life.population; draw(); }
  }

  function size() {
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = canvas.parentElement.clientWidth;
    const cell = spec.cell || Math.max(3, Math.floor(cssW / life.w));
    const w = cell * life.w, h = cell * life.h;
    canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    draw();
  }

  onMount(() => {
    ctx = canvas.getContext('2d');
    size();
    window.addEventListener('resize', size);
    raf = requestAnimationFrame(frame);
  });
  onDestroy(() => {
    cancelAnimationFrame(raf);
    if (typeof window !== 'undefined') window.removeEventListener('resize', size);
  });
</script>

<figure class="life">
  <canvas bind:this={canvas}></canvas>
  <figcaption>
    <button onclick={() => (running = !running)}>{running ? 'pause' : 'play'}</button>
    <button onclick={() => { life.reset(); gen = 0; pop = life.population; draw(); }}>reset</button>
    <button onclick={() => { if (!running) { life.step(); gen = life.gen; pop = life.population; draw(); } }}
            disabled={running}>step</button>
    <span>gen {gen} · {pop} alive</span>
  </figcaption>
</figure>

<style>
  .life { margin: 16px 0; padding: 0; }
  canvas { display: block; border: 1px solid #1e242b; border-radius: 3px;
           image-rendering: pixelated; max-width: 100%; }
  figcaption { display: flex; align-items: center; gap: 6px; margin-top: 6px;
               font-size: 11px; color: #6b7580; flex-wrap: wrap; }
  button { font: inherit; background: #1a1f26; color: #9aa4b0; border: 1px solid #2b333c;
           border-radius: 3px; padding: 3px 9px; cursor: pointer; }
  button:disabled { opacity: .4; cursor: default; }
  span { margin-left: auto; font-variant-numeric: tabular-nums; }
</style>

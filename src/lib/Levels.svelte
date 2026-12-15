<script>
  import { levelLabel, kindPair, humanTime as human } from './format.js';
  /**
   * The address as a list of level-switch events.
   *
   *   > 0   #  (1024, 1024, 25)
   *   > +1  #  (123, 456, 789)
   *
   * Each row is one event with its 5x5 surroundings. Expanding a row gives that
   * level's reading — deliberately as ONE reading, since a cell sits in the
   * layer above and contains the layer below rather than being a separate thing
   * from either.
   *
   * A row's minimap is the layer INSIDE its cell, not the layer around it, so
   * the picture and the state describe the same object: the metacell. The
   * marker on it is where the next row sits — where you go from here. The last
   * row has no minimap; it names a plain cell with no level below it.
   *
   * The row showing the current layer starts open, so opening the pill is
   * already a minimap of where you are.
   */
  let { levels = [], rootLevel = 0, rate = 0, radix = 35328,
        open = [], minis = {}, viewport = null, liveFrac = 0 } = $props();

  const label = (i) => levelLabel(rootLevel, i);
  const rateAt = (i) => rate / Math.pow(radix, levels.length - 1 - i);

  /**
   * Two different quantities, and they were collapsed into one:
   *
   *   period  the full radix-generation cycle of this layer, T / rate
   *   next    time to this layer's NEXT generation, (1 - frac) / rate
   *
   * so `next` is at most `period / radix` and the two can never read the same.
   *
   * How far through the current generation we are is the layer INSIDE this one:
   * for any row but the last that is the row below's t, and for the last it is
   * the fractional part of the live clock, which only the caller has.
   */
  const periodOf = (i) => radix / rateAt(i);
  const doneOf = (i) => (i + 1 < levels.length ? levels[i + 1].t / radix : liveFrac);

  const nextIn = (i) => {
    const s = (1 - doneOf(i)) / rateAt(i);
    return s <= 1 ? 'now' : human(s);
  };
</script>

<ol class="lv">
  {#each levels as lv, i}
    <li>
      <!-- Explicitly controlled rather than a native <details>: the rows
           re-render on every step, and each re-render re-applies the `open`
           attribute, so the element and the state end up arguing about which of
           them is right. A button and an {#if} cannot disagree. -->
      <button class="head" class:open={open[i]}
              onclick={() => (open[i] = !open[i])}
              aria-expanded={open[i] ? 'true' : 'false'}>
        <span class="car">›</span>
        <span class="lb">{label(i)}</span>
        <span class="env" style="grid-template-columns: repeat({lv.side}, 3px)">
          {#each lv.env as c, k}
            <span class:on={c} class:mid={k === (lv.side * lv.side - 1) / 2}></span>
          {/each}
        </span>
        <span class="ev">({lv.x}, {lv.y}, {lv.t})</span>
      </button>

      {#if open[i]}
        <div class="body">
          {#if minis[i] && levels[i + 1]}
            <div class="map">
              {#each minis[i].px as v, k}
                <span style="opacity:{(v / 255).toFixed(2)};
                             grid-area:{Math.floor(k / minis[i].size) + 1}/{(k % minis[i].size) + 1}"
                ></span>
              {/each}
              {#if i === levels.length - 2 && viewport}
                <!-- The deepest row shows the VIEWPORT, not a point: a rectangle
                     of what is on screen, with a diagonal crosshair so it still
                     reads once zoomed in far enough to be a speck. -->
                <span class="vp"
                      style="left:{(viewport.x * 100).toFixed(3)}%;
                             top:{(viewport.y * 100).toFixed(3)}%;
                             width:max(9px, {(viewport.w * 100).toFixed(3)}%);
                             height:max(9px, {(viewport.h * 100).toFixed(3)}%)"></span>
              {:else}
                <!-- where the next row sits inside this layer -->
                <span class="mk"
                      style="left:{(levels[i + 1].x / 2048 * 100).toFixed(2)}%;
                             top:{(levels[i + 1].y / 2048 * 100).toFixed(2)}%"></span>
              {/if}
            </div>
          {/if}
          <dl>
            <dt>state</dt><dd><b>{kindPair(lv.kind)}</b></dd>
            <dt>next</dt><dd>{nextIn(i)}</dd>
            <dt>period</dt><dd>{human(periodOf(i))}</dd>
          </dl>
        </div>
      {/if}
    </li>
  {/each}
</ol>

<style>
  .lv { list-style: none; margin: 0; padding: 0;
        font: 12px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace; }
  li + li { border-top: 1px solid #171d23; }
  .head { display: flex; align-items: center; gap: 9px; width: 100%; padding: 4px 0;
          background: none; border: none; font: inherit; color: inherit; cursor: pointer;
          text-align: left; }
  .car { color: #4d5560; width: 8px; transition: transform .15s ease; }
  .head.open .car { transform: rotate(90deg); }

  .lb { color: #7fd1c1; min-width: 1.8em; }
  .env { display: grid; gap: 1px; flex: 0 0 auto; }
  .env span { width: 3px; height: 3px; background: #1d242b; }
  .env span.on { background: #9fb3c0; }
  .env span.mid { outline: 1px solid #35564f; }
  .env span.mid.on { background: #7fd1c1; }
  .ev { color: #c3ccd6; font-variant-numeric: tabular-nums; }

  .body { display: flex; gap: 12px; align-items: flex-start; margin: 7px 0 8px 17px; }
  /* clipped: the viewport rectangle is bigger than the layer at low zoom, and
     should be cut off at the edge rather than spilling into the text */
  .map { position: relative; display: grid; width: 96px; height: 96px; flex: 0 0 96px;
         background: #0b0e11; border: 1px solid #1e242b; border-radius: 3px;
         overflow: hidden; }
  .map > span { background: #9fb3c0; }
  .mk { position: absolute !important; width: 7px; height: 7px; margin: -4px 0 0 -4px;
        background: none !important; border: 1px solid #42d8c0; border-radius: 1px; }
  /* the viewport: a box with its own diagonals, so it reads at any size */
  .vp { position: absolute !important; transform: translate(-50%, -50%);
        border: 1px solid #66f08a; box-shadow: 0 0 6px rgba(102,240,138,.45);
        background:
          linear-gradient(to bottom right, transparent calc(50% - 0.5px),
            rgba(102,240,138,.75) calc(50% - 0.5px), rgba(102,240,138,.75) calc(50% + 0.5px),
            transparent calc(50% + 0.5px)),
          linear-gradient(to bottom left, transparent calc(50% - 0.5px),
            rgba(102,240,138,.75) calc(50% - 0.5px), rgba(102,240,138,.75) calc(50% + 0.5px),
            transparent calc(50% + 0.5px)) !important; }

  dl { display: grid; grid-template-columns: auto 1fr; gap: 3px 10px; margin: 0;
       font-size: 11px; align-content: start; }
  dt { color: #4d5560; }
  dd { margin: 0; color: #9aa4b0; }
  dd b { color: #e6c9a4; }
</style>

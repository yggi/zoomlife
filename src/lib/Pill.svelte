<script>
  import Slider from './Slider.svelte';
  import Icon from './Icon.svelte';
  /**
   * Pill — a floating strip of controls that overlays the map.
   *
   * A pill is a row of elements separated by hairlines: actions (icon buttons,
   * optionally stateful), readouts (label over value), arbitrary nodes for the
   * cases the two do not cover, and an optional caret that opens a details box. The passive readouts are clickable too when there
   * are details — the whole pill is the affordance, not just the caret.
   *
   * When the details open, the pill does NOT move. The box appears alongside it
   * and the pill squares off the border it now shares, so it reads as a tab
   * riding the edge of the box rather than a thing that jumped.
   *
   *   expand="down"  box below, pill squares its BOTTOM
   *   expand="up"    box above, pill squares its TOP
   *
   * A pill does not know which corner it is in — PillBar owns that. It knows
   * only which way it opens, and its box is positioned absolutely off the
   * wrapper, so an open pill neither moves nor widens the row it shares.
   *
   * An element is a TILE with a width in square units: `w: 1` is a square,
   * `w: 2` is 2:1, and so on. The same tile renders in the single-row pill and
   * in the details grid, so a element does not need two implementations of
   * itself to live in both places.
   *
   * The details grid is plain CSS Grid — `repeat(auto-fill, UNIT)` with
   * `grid-column: span w` — which already reflows and expands as tiles come and
   * go. No grid library is involved, and none is needed.
   *
   * An item marked `anchor` is permanent; any item with an `id` and a `name`
   * can be promoted to the pill or left in the details. So a pill is a set of
   * available elements plus a choice of which to surface.
   */
  let {
    expand = 'up',                  // up | down
    items = [],                     // {t:'action'|'readout'|'caret', ...}
    open = $bindable(false),
    details = null,                 // snippet
    detailsStyle = '',
    label = 'panel',
    shown = {},            // id -> boolean; pass a $state object to make it live
    order = null,          // array of ids; pass a $state array to make it live
    unit = 34,             // px per square unit
    // Persistent details stay open while you work on the map; ephemeral ones
    // are a glance and get out of the way. Play and location are things you
    // watch WHILE panning; options and help are not.
    persistent = false,
    maxHeight = '',
  } = $props();

  let wrap;
  const byId = $derived(Object.fromEntries(items.filter((i) => i.id).map((i) => [i.id, i])));
  const seq = $derived(order && order.length
    ? order.filter((id) => byId[id])
    : items.filter((i) => i.id && i.name && !i.anchor).map((i) => i.id));
  const optional = $derived(seq.filter((id) => byId[id] && !byId[id].anchor).map((id) => byId[id]));
  const inPill = $derived(optional.filter((i) => shown[i.id]));
  const inGrid = $derived(optional.filter((i) => !shown[i.id]));
  // anchors and the caret keep their declared positions; the configurable
  // elements sit between them in whatever order the user has arranged
  const visible = $derived([
    ...items.filter((i) => i.anchor),
    ...inPill,
    ...items.filter((i) => i.t === 'caret'),
  ]);
  const hasDetails = $derived(!!details || optional.length > 0);

  function toggle() { if (hasDetails) open = !open; }

  // Closing on an outside click is registered only while open, and checks
  // containment rather than the target's identity, so a click on anything
  // inside the box — including things that re-render — does not dismiss it.
  $effect(() => {
    if (!open) return;
    const away = (e) => {
      if (persistent) return;
      if (wrap && !wrap.contains(e.target)) open = false;
    };
    const esc = (e) => { if (e.key === 'Escape') open = false; };
    // defer, or the very click that opened it would close it again
    const id = setTimeout(() => {
      window.addEventListener('pointerdown', away);
      window.addEventListener('keydown', esc);
    }, 0);
    return () => {
      clearTimeout(id);
      window.removeEventListener('pointerdown', away);
      window.removeEventListener('keydown', esc);
    };
  });

  /* ---- drag to arrange -------------------------------------------------
   * Hand-rolled on Pointer Events: one code path for mouse and touch, and no
   * quarrel with the map's own pointer handling underneath. The zones are the
   * pill row and the details grid; dropping into one sets `shown` and the
   * position in `order`, so the arrangement is just those two pieces of state.
   */
  const HOLD = 380;                 // ms of stillness before a drag begins
  const SLOP = 8;                   // px of movement that means "not a hold"

  let dragId = $state(null);
  let ghost = $state({ x: 0, y: 0, w: 0, h: 0 });
  let pillEl, gridEl;
  let pillW = $state(0);
  let armed = null, timer = 0, blockClick = false;
  let outside = $state(false);
  // Which way the box opens. Measured rather than declared: a pill near the
  // right edge must grow leftwards or the box goes off screen, and a consumer
  // that has to remember which corner it is in will eventually forget.
  let alignRight = $state(false);
  let boxW = $state(0), edgeOfs = $state(0), avail = $state(360);
  const MARGIN = 12, GAP = 6, PAD = 24, LIFT = 6;

  /**
   * Column count snapped to a multiple of the widest tile.
   *
   * `repeat(auto-fill, unit)` gives whatever columns happen to fit, and a
   * 4-wide tile in a 7-column grid leaves three columns of nothing at the end
   * of every row. Snapping means the tiles tile, and the box can then simply be
   * as wide as the grid — the convex hull of what is in it.
   */
  const maxTileW = $derived(Math.max(1, ...optional.map((i) => i.w || 1), 1));
  const cols = $derived.by(() => {
    const fit = Math.max(1, Math.floor((avail - PAD + GAP) / (unit + GAP)));
    return Math.max(maxTileW, maxTileW * Math.floor(fit / maxTileW));
  });

  /**
   * Where the box sits. It reaches for the nearer screen edge, but never so far
   * that it stops overlapping the pill it hangs from — the tab has to stay on
   * its box.
   */
  $effect(() => {
    if (!open || !pillEl) return;
    avail = Math.min(window.innerWidth - MARGIN * 2, 560);
    const r = pillEl.getBoundingClientRect();
    alignRight = (r.left + r.right) / 2 > window.innerWidth / 2;
    const room = alignRight ? (window.innerWidth - MARGIN) - r.right : r.left - MARGIN;
    edgeOfs = Math.max(0, Math.min(room, Math.max(0, boxW - unit)));
  });

  /**
   * A corner goes square only where the pill actually reaches it, and the two
   * sides are independent: the box is offset by `edgeOfs` on the anchored side,
   * so the far side is flush exactly when the box is that much wider than the
   * pill. A box the same width as its pill meets it at BOTH corners.
   */
  const nearFlush = $derived(edgeOfs < 1.5);
  const farFlush = $derived(Math.abs(boxW - edgeOfs - pillW) < 1.5);
  const leftSquare = $derived(alignRight ? farFlush : nearFlush);
  const rightSquare = $derived(alignRight ? nearFlush : farFlush);

  const inside = (el, x, y) => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  };

  function place(zone, x, y) {
    if (!order) return;
    const wantShown = zone === 'pill';
    if (!!shown[dragId] !== wantShown) shown[dragId] = wantShown;
    const host = zone === 'pill' ? pillEl : gridEl;
    const sibs = [...host.querySelectorAll('[data-drag]')]
      .filter((n) => n.dataset.drag !== dragId);
    let at = sibs.length;
    for (let i = 0; i < sibs.length; i++) {
      const r = sibs[i].getBoundingClientRect();
      // a row compares on x, a grid on the row first and then x
      const past = zone === 'pill' ? x < r.left + r.width / 2
        : y < r.top + r.height / 2 || (y <= r.bottom && x < r.left + r.width / 2);
      if (past) { at = i; break; }
    }
    const ids = sibs.map((n) => n.dataset.drag);
    ids.splice(at, 0, dragId);
    // rebuild the full order: the moved zone's ids in their new sequence, the
    // other zone's left as they were
    const others = order.filter((id) => !ids.includes(id));
    const merged = wantShown ? [...ids, ...others] : [...others, ...ids];
    order.splice(0, order.length, ...merged);
  }

  /**
   * Drag begins on a HOLD, so a tap still activates an element and a swipe
   * still scrolls. There is no mode to enter.
   *
   * Capture is taken on the WRAPPER, and the implicit capture the browser puts
   * on the touch target is released. That target is the tile, which the {#each}
   * destroys the moment it crosses between zones — the pointerup then goes to a
   * node that no longer exists, never reaches the listener, and the ghost hangs
   * in the air. The wrapper is never destroyed.
   */
  function onGrab(e, id, el) {
    if (dragId || armed) return;
    armed = { id, el, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY,
              pid: e.pointerId };
    timer = setTimeout(begin, HOLD);
    window.addEventListener('pointermove', track, { passive: false });
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
  }

  function begin() {
    timer = 0;
    if (!armed) return;
    const r = armed.el.getBoundingClientRect();
    dragId = armed.id;
    ghost = { x: armed.x, y: armed.y, w: r.width, h: r.height };
    try { armed.el.releasePointerCapture?.(armed.pid); } catch { /* not captured */ }
    try { wrap.setPointerCapture?.(armed.pid); } catch { /* fine without it */ }
  }

  function track(ev) {
    if (!armed) return;
    if (!dragId) {
      // still deciding: movement means this was a tap or a scroll, not a hold
      if (Math.hypot(ev.clientX - armed.x0, ev.clientY - armed.y0) > SLOP) release();
      return;
    }
    ev.preventDefault();
    ghost = { ...ghost, x: ev.clientX, y: ev.clientY };
    if (inside(pillEl, ev.clientX, ev.clientY)) { outside = false; place('pill', ev.clientX, ev.clientY); }
    else if (inside(gridEl, ev.clientX, ev.clientY)) { outside = false; place('grid', ev.clientX, ev.clientY); }
    else outside = true;
  }

  /** Put an id back where the items declare it, among whatever is in the grid. */
  function restore(id) {
    if (!order) return;
    const dflt = items.filter((i) => i.id && i.name && !i.anchor).map((i) => i.id);
    const rank = (x) => { const i = dflt.indexOf(x); return i < 0 ? 1e9 : i; };
    const rest = order.filter((x) => x !== id);
    let at = rest.length;
    for (let i = 0; i < rest.length; i++) if (rank(rest[i]) > rank(id)) { at = i; break; }
    rest.splice(at, 0, id);
    order.splice(0, order.length, ...rest);
  }

  function release() {
    if (timer) { clearTimeout(timer); timer = 0; }
    if (dragId) {
      blockClick = true; setTimeout(() => (blockClick = false), 0);
      // Dropped on the map: take it off the pill and send it back to where the
      // items declare it, not to wherever it happened to be dragged from.
      if (outside) { shown[dragId] = false; restore(dragId); }
    }
    outside = false;
    if (armed) { try { wrap.releasePointerCapture?.(armed.pid); } catch { /* ok */ } }
    dragId = null; armed = null;
    window.removeEventListener('pointermove', track);
    window.removeEventListener('pointerup', release);
    window.removeEventListener('pointercancel', release);
  }

  const act = (fn) => (e) => { if (blockClick || dragId) return; fn?.(e); };
</script>

<!-- One face per element, rendered identically in the pill row and in the
     details grid. Two renderings would drift; this way an element looks the
     same wherever it currently lives. -->
{#snippet face(it)}
  {#if it.t === 'slider'}
    <Slider label={it.label} value={it.value} min={it.min} max={it.max} step={it.step}
            log={it.log} format={it.format} disabled={it.disabled}
            oninput={it.oninput} fill />
  {:else if it.t === 'action'}
    <!-- an icon name draws from the set; anything else is used as written -->
    <span class="ico">{#if it.icon}<Icon name={it.icon} size={18} />{/if}</span>
  {:else}
    <!-- Label above value in both cases: a node is just a richer value, and a
         readout should not lose its label by supplying one. -->
    {#if it.label}<span class="lab">{it.label}</span>{/if}
    {#if it.node}{@render it.node()}{:else}<span class="val">{it.value}</span>{/if}
  {/if}
{/snippet}

<!-- The radius travels as a custom property. Setting border-radius inline made
     an inline SHORTHAND, which beats any stylesheet longhand however specific —
     so the corner-squaring rules never applied at all. -->
<div bind:this={wrap} class="wrap {expand}" class:alignRight
     class:sqL={leftSquare} class:sqR={rightSquare}
     style="--r:{unit / 2}px; --lift:{LIFT}px; --ofs:{edgeOfs}px; --gap:{GAP}px;
            --unit:{unit}px; --cols:{cols}">
  <div bind:this={pillEl} bind:clientWidth={pillW} class="pill" class:open>
    <!-- Keyed by id where there is one, by position otherwise: an id-less item
         is an anchor or the caret, which never move, and falling back to the
         kind alone collides the moment a pill has two anchors. -->
    {#each visible as it, i (it.id ?? `#${i}`)}
      {#if it.t === 'caret'}
        <button class="el caret" onclick={act(toggle)}
                aria-expanded={open ? 'true' : 'false'} aria-label={it.title || label}>
          <span class="chev"><Icon name={it.icon || 'chevron'} size={17} /></span>
        </button>
      {:else}
        <div class="el" class:lift={dragId === it.id} class:tap={hasDetails}
             class:slider={it.t === 'slider'} class:tight={it.tight}
             data-drag={it.id} style="min-width:{(it.w || 1) * unit}px"
             onpointerdown={(e) => onGrab(e, it.id, e.currentTarget)}
             onclick={act(it.t === 'action' ? it.on : it.tap === false ? null : toggle)}
             role="presentation">{@render face(it)}</div>
      {/if}
    {/each}
  </div>

  {#if dragId}
    <div class="ghost" class:out={outside}
         style="left:{ghost.x}px; top:{ghost.y}px; width:{ghost.w}px; height:{ghost.h}px"></div>
  {/if}

  {#if open && hasDetails}
    <div bind:clientWidth={boxW} class="details"
         style="min-width:{pillW}px; {maxHeight ? `max-height:${maxHeight};` : ''} {detailsStyle}">
      <div class="dbody">
        <!-- The heading belongs at the top of the box, above whatever the box
             holds; the chooser below it only exists when there is something to
             choose. -->
        <div class="chead">
          <span class="ctitle">{label}</span>
          {#if inGrid.length}<span class="chint">hold to arrange</span>{/if}
        </div>

        {#if details}{@render details()}{/if}

        {#if inGrid.length}
          <div class="chooser">
            <div bind:this={gridEl} class="grid">
              {#each inGrid as it (it.id)}
                <div class="el tile" class:lift={dragId === it.id}
                     class:slider={it.t === 'slider'} data-drag={it.id}
                     style="grid-column: span {it.w || 1}; height:{unit}px"
                     onpointerdown={(e) => onGrab(e, it.id, e.currentTarget)}
                     onclick={act(it.t === 'action' ? it.on : null)}
                     role="presentation">{@render face(it)}</div>
              {/each}
            </div>
          </div>
        {:else if optional.length}
          <!-- still a drop target, so an element can be put back by dragging -->
          <div bind:this={gridEl} class="empty">all in the pill</div>
        {/if}
      </div>
    </div>
  {/if}
</div>

<style>
  /* The wrapper is relative and the box absolute, so an open pill neither moves
     nor widens its row — several pills can share a corner and wrap. */
  .wrap { position: relative; display: flex; pointer-events: auto; max-width: 100%; }

  .pill { display: flex; align-items: stretch; background: #0e1216;
          border: 1px solid #2b333c; overflow: hidden; max-width: 100%;
          border-radius: var(--r);
          font: 12px/1.2 ui-monospace, SFMono-Regular, Menlo, monospace; }
  /* An open pill grows toward its box by LIFT, so the pair stands clear of the
     neighbouring pills in the same bar instead of sharing their line. The bar
     aligns to the edge, so the growth happens on the box side automatically. */
  .wrap.up   .pill.open { padding-top: var(--lift);
                          border-top-left-radius: 0; border-top-right-radius: 0; }
  .wrap.down .pill.open { padding-bottom: var(--lift);
                          border-bottom-left-radius: 0; border-bottom-right-radius: 0; }

  .el { background: none; border: none; color: #9aa4b0; font: inherit; cursor: default;
        padding: 0 6px; min-height: 34px; display: flex; flex-direction: column;
        align-items: center; justify-content: center; gap: 1px; overflow: hidden; }
  .el + .el { border-left: 1px solid #202830; }   /* the only internal rule */
  .el.tap { cursor: pointer; }
  /* a slider fills its tile, so its label row is a real target */
  .el.slider { padding: 0; align-items: stretch; }
  /* an element whose content already has its own internal rhythm and only
     wants the divider around it */
  .el.tight { padding: 0 2px; }
  .el.tap:hover { background: #151b21; }
  [data-drag] { touch-action: none; user-select: none; -webkit-user-select: none; }
  .lift { opacity: .35; }

  .ico { font-size: 15px; color: #9aa4b0; }
  .lab { font-size: 9px; letter-spacing: .12em; text-transform: uppercase; color: #566069; }
  .val { font-size: 12px; color: #d6dae0; font-variant-numeric: tabular-nums; }

  .caret { min-width: 34px; padding: 0; font-size: 14px; color: #7fd1c1;
           background: none; border: none; cursor: pointer; }
  .caret .chev { display: block; transition: transform .18s ease; }
  .wrap.down .caret .chev { transform: rotate(180deg); }
  .wrap.up   .pill.open .caret .chev { transform: rotate(180deg); }
  .wrap.down .pill.open .caret .chev { transform: rotate(0deg); }

  .details { position: absolute; z-index: 6; background: #0e1216;
             border: 1px solid #2b333c; overflow: hidden; display: flex;
             border-radius: var(--r); width: max-content;
             max-width: calc(100vw - 24px); }
  .wrap.up   .details { bottom: 100%; margin-bottom: -1px; }
  .wrap.down .details { top: 100%; margin-top: -1px; }
  /* Reach for the nearer screen edge by --ofs, which is clamped so the box
     still overlaps the pill. */
  .wrap .details            { left: calc(-1 * var(--ofs)); right: auto; }
  .wrap.alignRight .details { left: auto; right: calc(-1 * var(--ofs)); }
  /* Each corner independently: square where the pill reaches, round where it
     does not. A box the same width as its pill squares both. */
  .wrap.up.sqL   .details { border-bottom-left-radius: 0; }
  .wrap.up.sqR   .details { border-bottom-right-radius: 0; }
  .wrap.down.sqL .details { border-top-left-radius: 0; }
  .wrap.down.sqR .details { border-top-right-radius: 0; }
  /* The box clips; the body scrolls. When a top and a bottom pill are both open
     they each get half the height rather than one covering the other. */
  .dbody { display: flex; flex-direction: column; width: 100%; min-height: 0;
           overflow-y: auto; -webkit-overflow-scrolling: touch; }

  .chooser { padding: 9px 12px 12px; border-top: 1px solid #202830;
             font: 11px/1 ui-monospace, SFMono-Regular, Menlo, monospace; }
  .chead { display: flex; align-items: baseline; justify-content: space-between;
           padding: 10px 12px 8px; border-bottom: 1px solid #202830;
           font: 11px/1 ui-monospace, SFMono-Regular, Menlo, monospace; }
  .ctitle { color: #7fd1c1; letter-spacing: .12em; text-transform: uppercase; font-size: 10px; }
  .chint { color: #3f4750; font-size: 9px; }
  /* Exactly `cols` columns, so the grid is its own convex hull and the box has
     no dead space to the side of the tiles. */
  .grid { display: grid; gap: var(--gap); grid-auto-flow: dense;
          grid-template-columns: repeat(var(--cols), var(--unit)); }
  .tile { background: #141a20; border: 1px solid #232b33; border-radius: 4px; padding: 0 6px; }
  .tile + .tile { border-left: 1px solid #232b33; }
  .empty { color: #4d5560; font-size: 10px; padding: 9px 12px 11px;
           border-top: 1px solid #202830;
           font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }

  .ghost { position: fixed; z-index: 30; pointer-events: none;
           transform: translate(-50%, -50%);
           border: 1px solid #7fd1c1; border-radius: 4px; background: rgba(20,26,32,.85); }
  .ghost.out { border-color: #b06a5a; background: rgba(48,26,22,.85); }
</style>

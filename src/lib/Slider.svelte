<script>
  /**
   * Two rows: label with its value, then a track.
   *
   * The track is drawn rather than a native <input type=range>, because a range
   * input claims touch slop well past its own box — enough to swallow every
   * press on the tile — and it acts on the very first pointerdown, so a hold
   * could never become anything else.
   *
   * Here the same discrimination the pill uses applies: stillness is a HOLD and
   * belongs to whoever is above us (dragging the element), movement is a SWIPE
   * and adjusts the value. So the gesture is decided once, in one place, and a
   * tap changes nothing.
   */
  let {
    label = '', value = 0, min = 0, max = 1, step = 0.01, log = false,
    format = (v) => String(v), disabled = false, fill = false,
    oninput = () => {},
  } = $props();

  const SLOP = 8;
  const toPos = (v) => (log ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min));
  const fromPos = (u) => {
    const raw = log ? min * Math.pow(max / min, u) : min + u * (max - min);
    return log ? raw : Math.round(raw / step) * step;
  };
  const at = $derived(Math.min(1, Math.max(0, toPos(value))));

  let trackEl;

  function down(e) {
    if (disabled) return;
    // deliberately NOT stopping propagation: the pill above needs this
    // pointerdown to arm its hold, and will cancel itself once we move
    const start = { x: e.clientX, y: e.clientY };
    let moving = false;

    const move = (ev) => {
      if (!moving) {
        if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) <= SLOP) return;
        moving = true;
      }
      ev.preventDefault();
      const r = trackEl.getBoundingClientRect();
      oninput(fromPos(Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width))));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }
</script>

<span class="sl" class:off={disabled} class:fill>
  <span class="top"><span class="lab">{label}</span><span class="val">{format(value)}</span></span>
  <span bind:this={trackEl} class="track" onpointerdown={down} role="presentation"
        style="--at:{(at * 100).toFixed(2)}%">
    <span class="on"></span><span class="knob"></span>
  </span>
</span>

<style>
  .sl { display: flex; flex-direction: column; align-items: stretch; justify-content: center;
        width: 100%; padding: 0 8px; box-sizing: border-box; }
  /* fills its tile inside a pill; keeps its own height in a plain list */
  .sl.fill { height: 100%; }
  .top { display: flex; align-items: center; justify-content: space-between; gap: 6px;
         height: 19px; flex: 0 0 19px; }
  .lab { font-size: 9px; letter-spacing: .1em; text-transform: uppercase; color: #566069;
         white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .val { font-size: 11px; color: #d6dae0; font-variant-numeric: tabular-nums; white-space: nowrap; }

  .track { position: relative; height: 12px; flex: 0 0 12px; cursor: pointer;
           touch-action: none; user-select: none; -webkit-user-select: none; }
  .track::before { content: ''; position: absolute; left: 0; right: 0; top: 5px; height: 2px;
                   background: #2b333c; border-radius: 1px; }
  .on { position: absolute; left: 0; width: var(--at); top: 5px; height: 2px;
        background: #7fd1c1; border-radius: 1px; }
  .knob { position: absolute; left: var(--at); top: 1px; width: 10px; height: 10px;
          margin-left: -5px; border-radius: 50%; background: #7fd1c1; }
  .off { opacity: .4; }
  .off .track { cursor: default; }
</style>

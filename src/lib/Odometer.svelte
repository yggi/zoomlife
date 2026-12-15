<script>
  import { fly } from 'svelte/transition';

  /**
   * A rolling-digit odometer. General on purpose — ticks, rates, zoom levels
   * and anything else that changes continuously can use it.
   *
   * Each place holds the continuous position `value / 10^p`, shows its floor,
   * and slides toward the next digit by the fraction, so the carry cascades on
   * its own exactly as a mechanical odometer does. The slide is sigmoidal, so a
   * digit sits still for most of its interval and then rolls over.
   *
   * A place changes 10x slower than the one to its right, so however fast the
   * value runs there is always SOME place ticking at a readable rate. Faster
   * places are CLOSED, faded and blurred, rather than shown as a smear, so the
   * front of legible motion just walks left as the value speeds up.
   *
   * Leading zeros are blanked but keep their column, so the block stays a fixed
   * width and the digits never shuffle sideways.
   */
  let {
    value = 0,
    rate = 0,             // units per second, for deciding what is readable
    digits = 5,           // integer places
    decimals = 3,         // fractional places
    height = 15,          // px per digit; the face scales to it
    epoch = 0,            // change this and the whole reel is replaced
    dir = 1,              // +1 pushes out to the left, -1 to the right
    hideLeading = true,
    signed = false,       // reserve the leading place for a minus
    prefix = '',          // a letter that names the axis
    signLabel = '',       // the sign slot IS the label: this when >= 0, minus when < 0
    label = 'value',
  } = $props();

  const smooth = (a, b, x) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };

  const ROLL = 110;                     // ms, the same for every digit
  const FLASH = 220;                    // ms, the tick acknowledgement
  // Natural glyph advance — squeezing them looked broken. The room comes from
  // the padding instead, and from the sign slot doubling as the label so a
  // signed odometer costs no extra column.
  // The point costs NO column: it is drawn on the boundary between two digits,
  // so 00 and 0.0 are the same width and the digits keep one even rhythm.
  const ADV = 0.6;
  const cols = $derived(digits + decimals);
  const width = $derived((cols + (prefix ? 1 : 0)) * ADV);
  const useSign = $derived(signed || !!signLabel);
  // A signed odometer spends its leading place on the sign, so the value itself
  // gets one place fewer — that is what "one leading zero or a minus" means.
  const neg = $derived(useSign && value < 0);
  const mag = $derived(Math.abs(value));

  /**
   * A roll takes a fixed amount of SCREEN time, not an amount proportional to
   * how fast that place is moving.
   *
   * Deriving the offset from the value's fraction ties the animation to the
   * clock: slow the clock and a digit stops half-rolled, which is what left
   * digits frozen in mid-state. Each place instead animates from its old digit
   * to its new one over ROLL ms whenever the digit actually changes.
   */
  let roll = $state([]);                // per place: { from, to, start }
  let beat = $state(0);                 // bumped while any roll is in flight
  let raf = 0, flashAt = -1e9, lastWhole = null;

  function pump() {
    raf = 0;
    beat++;
    const now = performance.now();
    if (roll.some((r) => now - r.start < ROLL) || now - flashAt < FLASH)
      raf = requestAnimationFrame(pump);
  }

  $effect(() => {
    const v = useSign ? Math.abs(value) : Math.max(0, value);
    const now = performance.now();
    let moved = false;
    // A tick is the integer part turning over — the .9 -> .0 crossing. Worth
    // acknowledging, because at a readable rate that IS the clock beating.
    const whole = Math.floor(v);
    if (lastWhole !== null && whole !== lastWhole) { flashAt = now; moved = true; }
    lastWhole = whole;
    for (let i = 0, p = digits - 1; p >= -decimals; p--, i++) {
      const d = ((Math.floor(v / Math.pow(10, p)) % 10) + 10) % 10;
      if (!roll[i]) roll[i] = { from: d, to: d, start: now - ROLL };
      else if (roll[i].to !== d) {
        // if a roll is still in flight, start the next one from where it is
        roll[i] = { from: roll[i].to, to: d, start: now };
        moved = true;
      }
    }
    if (moved && !raf) raf = requestAnimationFrame(pump);
  });

  $effect(() => () => cancelAnimationFrame(raf));

  const flash = $derived.by(() => {
    beat;
    const t = (performance.now() - flashAt) / FLASH;
    return t < 0 || t > 1 ? 0 : (1 - t) * (1 - t);
  });

  const places = $derived.by(() => {
    beat;                                             // recompute while rolling
    const v = useSign ? mag : Math.max(0, value), now = performance.now();
    const out = [];
    for (let i = 0, p = digits - 1; p >= -decimals; p--, i++) {
      const scale = Math.pow(10, p);
      const r = roll[i] || { from: 0, to: 0, start: now - ROLL };
      const t = Math.min(1, Math.max(0, (now - r.start) / ROLL));
      const spin = Math.abs(rate) / scale;
      // A leading zero is greyed, not hidden: the block keeps its shape and you
      // can still see how many places there are. It brightens as the value
      // climbs toward it, so the digit arrives rather than pops.
      const lead = !hideLeading || p <= 0 ? 1 : 0.24 + 0.76 * smooth(scale * 0.85, scale, v);
      out.push({
        p,
        sign: useSign && p === digits - 1,
        d: r.from,
        next: r.to,
        shift: t * t * (3 - 2 * t),                   // eased, fixed duration
        open: 1 - smooth(6, 30, spin),                // readable -> 1, smear -> 0
        lead,
      });
    }
    return out;
  });
</script>

<span class="odoWrap" style="height:{height}px; --adv:{ADV}em">
  <span class="flash" style="opacity:{(flash * 0.16).toFixed(3)}"></span>
  <span class="odo" aria-label={label}
        style="height:{height}px; font-size:{(height * 0.72).toFixed(1)}px;
               width:{width.toFixed(2)}em">
  {#key epoch}
    <span class="reel" in:fly={{ x: dir * 26, duration: 260 }}
          out:fly={{ x: -dir * 26, duration: 260 }}>
      <!-- The axis letter is a COLUMN of the reel, not a span beside it, so it
           shares the digits' box, baseline and metrics exactly. A label that
           sits outside cannot be relied on to line up with one that sits in. -->
      {#if prefix}
        <span class="col lab" style="height:{height}px; line-height:{height}px">{prefix}</span>
      {/if}
      {#each places as pl (pl.p)}
        {#if pl.p === -1}
          <span class="pt" style="height:{height}px; line-height:{height}px"><i>.</i></span>
        {/if}
        {#if pl.sign}
          <!-- The sign slot carries the label when there is one, so a signed
               value is no wider than an unsigned one. -->
          <span class="col" class:sgn={!signLabel || neg} class:lab={signLabel && !neg}
                style="height:{height}px; line-height:{height}px"
                >{neg ? '\u2212' : signLabel || '0'}</span>
        {:else}
        <span class="col" style="height:{height}px;
                                 opacity:{((0.18 + 0.82 * pl.open) * pl.lead).toFixed(3)};
                                 filter:blur({((1 - pl.open) * 1.6).toFixed(2)}px)">
          <span class="strip" style="transform:translateY({-pl.shift * 50}%)">
            <span style="height:{height}px; line-height:{height}px">{pl.d}</span>
            <span style="height:{height}px; line-height:{height}px">{pl.next}</span>
          </span>
        </span>
        {/if}
      {/each}
      </span>
    {/key}
  </span>
</span>

<style>
  /* A typewriter face rather than the UI monospace: the digits should read as
     stamped on a wheel, not as part of the surrounding chrome. */
  /* Fixed width, and the reels stack absolutely: during a level change the old
     and the new reel are both mounted, and if they laid out inline the tile
     would grow and then collapse instead of one sliding out past the other. */
  /* The flash sits OUTSIDE the clipped reel box, so it can bleed past the
     digits into the element without the reels escaping their window. */
  .odoWrap { position: relative; display: inline-block; }
  .flash { position: absolute; inset: -5px -9px; border-radius: 5px;
           background: #7fd1c1; pointer-events: none; }
  .odo { position: relative; display: inline-block; overflow: hidden;
         font-family: 'Roboto Mono', 'Droid Sans Mono', 'DejaVu Sans Mono',
                      'Liberation Mono', 'Courier New', ui-monospace, monospace;
         font-weight: 700; letter-spacing: 0;
         font-variant-numeric: tabular-nums slashed-zero;
         font-feature-settings: 'tnum' 1, 'zero' 1; }
  .reel { position: absolute; inset: 0; display: inline-flex; align-items: flex-start; }
  .col { display: block; width: var(--adv); overflow: hidden; }
  .strip { display: block; will-change: transform; }
  /* `slashed-zero` above is declarative and applies where the font carries it.
     A drawn slash was worse than a plain zero, so there is no fallback. */
  .strip span { display: block; text-align: center; color: #e2e8ee; }
  /* The axis letter is the LABEL and the digits are the value, so they differ
     by stroke rather than by spacing — no gap to burn, and the structure still
     reads at a glance. */
  /* One rule for every label, whether it is a prefix letter or a sign slot
     carrying one — they are the same thing wearing different names. */
  .col.lab { color: #6b7580; font-weight: 400; opacity: .8; text-align: center; }
  .col.sgn { text-align: center; color: #7fd1c1; }
  /* Zero WIDTH but a full line box: the glyph is real and sits on the digits'
     baseline, while costing no column, so 00 and 0.0 measure the same. A
     zero-height box put it above the reel, where overflow:hidden ate it. */
  .pt { position: relative; display: block; width: 0; }
  .pt i { position: absolute; left: -.5em; top: 0; width: 1em; text-align: center;
          font-style: normal; color: #e2e8ee; }
</style>

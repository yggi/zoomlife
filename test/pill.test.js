import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';

const raw = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
/** Guards must read CODE, not prose. A comment describing a bug has failed
 *  three of these tests by matching the very pattern it was warning about. */
const strip = (s) => s
  .replace(/<!--[\s\S]*?-->/g, '')          // markup comments too, not just JS
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\/\/[^\n]*/g, '');
const PILL = strip(raw('../src/lib/Pill.svelte'));
const BAR = strip(raw('../src/lib/PillBar.svelte'));
const ADDR = strip(raw('../src/lib/address.js'));
/**
 * The view is no longer one file. These guards are about the interface as a
 * whole, so they read all of it — Zoom plus every pill component — and a check
 * below makes sure the pill directory is actually being picked up, or the
 * concatenation could quietly shrink back to Zoom alone and everything would
 * still pass.
 */
const PILLS = readdirSync(new URL('../src/lib/pills/', import.meta.url).pathname)
  .filter((f) => f.endsWith('.svelte')).sort();
const ZOOM = [raw('../src/Zoom.svelte'), raw('../src/lib/PillBar.svelte'),
              ...PILLS.map((f) => raw(`../src/lib/pills/${f}`))].map(strip).join('\n');
const PAGES = strip(raw('../src/lib/IntroPages.svelte'));

describe('the pill widget', () => {
  it('takes its elements as data, so a pill is a configuration', () => {
    for (const kind of ["'caret'", "'slider'", "'action'"])
      expect(PILL.includes(`it.t === ${kind}`), `missing element kind ${kind}`).toBe(true);
    expect(PILL).toMatch(/items = \[\]/);
    expect(PILL).toMatch(/details = null/);
  });

  it('the pill does not move when the details open', () => {
    // DOM order is always pill-then-box; flex-direction decides which side the
    // box lands on, so the pill's position never depends on `open`.
    // The box is absolutely positioned off the wrapper, so an open pill neither
    // moves nor widens its row — which is what lets several share a corner.
    expect(PILL).toMatch(/\.wrap \{ position: relative;/);
    expect(PILL).toMatch(/\.details \{ position: absolute;/);
    expect(PILL).toMatch(/\.wrap\.up\s+\.details \{ bottom: 100%;/);
    expect(PILL).toMatch(/\.wrap\.down \.details \{ top: 100%;/);
  });

  it('squares off only the edge it shares with the box', () => {
    // Opening upward squares the TOP; downward squares the BOTTOM. Squaring
    // both would read as a box, not a tab riding an edge.
    expect(PILL).toMatch(/\.wrap\.up\s+\.pill\.open \{ padding-top: var\(--lift\)/);
    expect(PILL).toMatch(/\.wrap\.down \.pill\.open \{ padding-bottom: var\(--lift\)/);
    // radius is half the height, so the ends are true semicircles, and the box
    // uses the same figure so the two read as one object
    expect(PILL).toMatch(/--r:\{unit \/ 2\}px/);
    expect(PILL).toMatch(/min-width:\{pillW\}px/);
  });

  it('the only internal rule is the divider between elements', () => {
    expect(PILL).toMatch(/\.el \+ \.el \{ border-left: 1px solid/);
  });

  it('a readout toggles the details, and is inert without them', () => {
    expect(PILL).toMatch(/class="el" class:lift=\{dragId === it\.id\} class:tap=\{hasDetails\}/);
    // a click during or just after a drag must not also activate the element
    expect(PILL).toMatch(/const act = \(fn\) => \(e\) => \{ if \(blockClick \|\| dragId\) return;/);
    expect(PILL).toMatch(/onclick=\{act\(it\.t === 'action' \? it\.on : it\.tap === false \? null : toggle\)\}/);
    expect(PILL).toMatch(/function toggle\(\) \{ if \(hasDetails\) open = !open; \}/);
  });

  it('closes on an outside click, by containment and not identity', () => {
    // Checking the target's identity would dismiss the box whenever something
    // inside it re-rendered; and the listener is deferred or the opening click
    // would close it again.
    expect(PILL).toMatch(/!wrap\.contains\(e\.target\)/);
    expect(PILL).toMatch(/setTimeout\(\(\) => \{\s*\n\s*window\.addEventListener\('pointerdown'/);
    expect(PILL).toMatch(/removeEventListener\('pointerdown', away\)/);
  });
});

describe('one menu pill for what you consult', () => {
  const MENU = strip(raw('../src/lib/pills/MenuPill.svelte'));

  it('three actions, each opening its own section and closing the others', () => {
    // Three separate pills asked which of three boxes you were looking at; one
    // row with three states does not.
    expect(ZOOM).toMatch(/<PillBar corner="bottom right">/);
    expect(ZOOM).toMatch(/<MenuPill bind:open=\{menuOpen\}/);
    expect(MENU).toMatch(/if \(open && which === name\) \{ open = false; return; \}/);
    expect(MENU).toMatch(/which = name; open = true;/);
    for (const n of ["'help'", "'options'", "'engine'"])
      expect(MENU.includes(`act(${n}`), `missing section ${n}`).toBe(true);
  });

  it('the three pills it replaced are gone', () => {
    for (const f of ['HelpPill.svelte', 'OptionsPill.svelte', 'EnginePill.svelte'])
      expect(PILLS, `${f} should be gone`).not.toContain(f);
    expect(ZOOM).not.toMatch(/introOpen|optOpen|engOpen|optShow|optOrder/);
  });

  it('the box resizes to the section behind it', () => {
    expect(MENU).toMatch(/which === 'help'\s*\n?\s*\? 'width: min\(680px/);
    expect(MENU).toMatch(/detailsStyle=\{box\}/);
    expect(MENU).toMatch(/label=\{which\}/);
  });
});

describe('the tick odometer', () => {
  const ODO = strip(raw('../src/lib/Odometer.svelte'));
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const place = (value, p, rate) => {
    const scale = Math.pow(10, p), pos = value / scale;
    return { d: Math.floor(pos) % 10, shift: smooth(0.72, 1, pos - Math.floor(pos)),
             open: 1 - smooth(6, 30, Math.abs(rate) / scale) };
  };

  it('each place holds a continuous position, so the carry cascades on its own', () => {
    expect(place(1234.0, 0).d).toBe(4);
    expect(place(1234.0, 1).d).toBe(3);
    expect(place(1234.0, 3).d).toBe(1);
    // just before a rollover the tens digit has begun to move, the hundreds has not
    expect(place(1239.9, 0).shift).toBeGreaterThan(0.5);
    expect(place(1239.9, 1).shift).toBeGreaterThan(0);
    expect(place(1239.9, 2).shift).toBeLessThan(0.01);
  });

  it('holds still for most of an interval, then rolls', () => {
    // sigmoidal, not linear: a digit that slid steadily would never look settled
    expect(smooth(0.72, 1, 0.5)).toBe(0);
    expect(smooth(0.72, 1, 0.86)).toBeCloseTo(0.5, 1);
    expect(smooth(0.72, 1, 1.0)).toBe(1);
  });

  it('there is always a readable place, and never an unreadable one', () => {
    // Places slow by 10x to the left, so for any rate some place lands in the
    // legible band; the faster ones are closed rather than smeared.
    for (const rate of [1, 20, 400, 9000, 200000]) {
      const opens = [];
      for (let p = 0; p < 6; p++) opens.push(place(12345, p, rate).open);
      expect(opens.some((o) => o > 0.9), `rate ${rate}: nothing readable`).toBe(true);
      // whatever is spinning faster than ~30/s is shut down
      for (let p = 0; p < 6; p++)
        if (rate / Math.pow(10, p) > 30) expect(place(12345, p, rate).open).toBe(0);
    }
  });

  it('a level change replaces the whole reel rather than re-labelling it', () => {
    expect(ODO).toMatch(/\{#key epoch\}/);
    expect(ODO).toMatch(/in:fly=\{\{ x: dir \* 26/);
    expect(ODO).toMatch(/out:fly=\{\{ x: -dir \* 26/);
    // direction follows whether we went deeper or shallower
    expect(ZOOM).toMatch(/odoDir = addr\.depth > lastDepth \? 1 : -1/);
  });

  it('the pill can host a bespoke element without growing a new kind', () => {
    expect(PILL).toMatch(/\{#if it\.node\}\{@render it\.node\(\)\}/);
    expect(PILL).toMatch(/\{@render it\.node\(\)\}/);
    expect(ZOOM).toMatch(/\{ t: 'node', id: 'ticks', name: 'ticks', w: 4, tight: true, node: reel \}/);
  });
});

describe('the odometer as a general widget', () => {
  const ODO = strip(raw('../src/lib/Odometer.svelte'));
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const lead = (v, p, hide = true) => {
    const scale = Math.pow(10, p);
    return !hide || p <= 0 ? 1 : smooth(scale * 0.85, scale, v);
  };

  it('takes its size and shape as props, so it can be reused', () => {
    for (const prop of ['digits', 'decimals', 'height', 'hideLeading', 'epoch', 'dir', 'label'])
      expect(ODO.includes(prop), `odometer missing prop ${prop}`).toBe(true);
    expect(ODO).toMatch(/font-size:\{\(height \* 0\.72\)/);   // face scales to the height
  });

  it('blanks leading zeros but keeps their columns', () => {
    // A block that reflows as the value grows would shuffle sideways under the
    // eye; the width has to stay fixed.
    expect(lead(142, 4)).toBe(0);          // ten-thousands: blank
    expect(lead(142, 2)).toBe(1);          // hundreds: significant
    expect(lead(0.5, 0)).toBe(1);          // the units digit always shows
    expect(ODO).toMatch(/\* pl\.lead\)/);  // applied as opacity, not by omission
  });

  it('a leading digit fades in as the value climbs to it', () => {
    expect(lead(8400, 4)).toBe(0);
    expect(lead(9200, 4)).toBeGreaterThan(0);
    expect(lead(9200, 4)).toBeLessThan(1);
    expect(lead(10000, 4)).toBe(1);
  });

  it('is configured 5+3 for ticks and 2+3 for the rate', () => {
    expect(ZOOM).toMatch(/digits=\{5\} decimals=\{3\} height=\{27\}/);
    expect(ZOOM).toMatch(/digits=\{2\} decimals=\{3\} height=\{15\}/);
    // 27px of a 34px pill is about 80% of its height
    expect(27 / 34).toBeGreaterThan(0.75);
    expect(27 / 34).toBeLessThan(0.85);
  });

  it('a readout can host a node, so the rate can be an odometer too', () => {
    // The same face renders in the pill and in the grid, so a readout looks
    // like a readout in both and there is only one thing to change.
    expect(PILL).toMatch(/\{#snippet face\(it\)\}/);
    expect((PILL.match(/\{@render face\(it\)\}/g) || []).length).toBe(2);
    expect(ZOOM).toMatch(/\{ t: 'readout', id: 'rate', name: 'gen\/s', w: 2, label: 'gen\/s', node: rateReel \}/);
  });
});

describe('the loading screen', () => {
  const BOOT = strip(raw('../src/lib/Loading.svelte'));

  it('runs a real soup on the engine the help pages already use', () => {
    // The first thing shown is the subject itself, and it costs no extra code:
    // the engine was in the bundle for the introduction regardless.
    expect(BOOT).toMatch(/from '\.\/life-mini\.js'/);
    expect(BOOT).toMatch(/Math\.random\(\) < 0\.32/);
    expect(BOOT).toMatch(/new Life\(\{ w, h, cells \}, true\)/);   // torus
  });

  it('fades out and then unmounts, rather than lingering over the map', () => {
    expect(BOOT).toMatch(/\.boot\.out \{ opacity: 0; \}/);
    expect(BOOT).toMatch(/gone = true; cancelAnimationFrame\(raf\)/);
    // the {#if} unmounts the canvas while the COMPONENT lives on, so the loop
    // has to be stopped here and the frame guarded — onDestroy is too late
    expect(BOOT).toMatch(/if \(gone \|\| !canvas\) \{ raf = 0; return; \}/);
    expect(BOOT).toMatch(/\{#if !gone\}/);
    expect(BOOT).toMatch(/cancelAnimationFrame\(raf\)/);          // and stops its loop
  });

  it('is driven by the same busy flag the controls use', () => {
    expect(ZOOM).toMatch(/<Loading ready=\{!busy\}/);
  });
});

describe('a pill is configurable at runtime', () => {
  const SL = strip(raw('../src/lib/Slider.svelte'));

  it('anchors are permanent; anything with an id and a name can be toggled', () => {
    expect(PILL).toMatch(/const optional = \$derived\(seq\.filter\(\(id\) => byId\[id\] && !byId\[id\]\.anchor\)/);
    expect(PILL).toMatch(/const inPill = \$derived\(optional\.filter\(\(i\) => shown\[i\.id\]\)\)/);
    // play/pause is the anchor of the play pill and carries no id
    expect(ZOOM).toMatch(/\{ t: 'action', anchor: true, icon: playing/);
  });

  it('the chooser is generated from the items, not written by the consumer', () => {
    // Any pill with optional elements gets the checkbox row for free; building
    // it by hand in each consumer is how the two would drift apart.
    expect(PILL).toMatch(/\{#each inGrid as it \(it\.id\)\}/);
    expect(PILL).toMatch(/if \(!!shown\[dragId\] !== wantShown\) shown\[dragId\] = wantShown/);
    // the chooser is now the grid itself: every element that is not in the pill
    expect(PILL).toMatch(/<span class="ctitle">\{label\}<\/span>/);
    expect(PILL).toMatch(/hold to arrange/);
    expect(ZOOM).not.toMatch(/hold to arrange/);
  });

  it('a pill with only optional elements still opens', () => {
    // hasDetails must account for the generated chooser, or a pill with no
    // details snippet would have a caret that does nothing.
    expect(PILL).toMatch(/const hasDetails = \$derived\(!!details \|\| optional\.length > 0\)/);
  });

  it('the default is the ticks alone', () => {
    expect(ZOOM).toMatch(/let playShow = \$state\(\{ ticks: true, rate: false, speed: false,/);
  });

  it('the slider is two rows, and its travel can be geometric', () => {
    // Label with value on top, track beneath — the same shape as a readout, so
    // the two do not look like different species side by side in a pill.
    expect(SL).toMatch(/\.sl \{ display: flex; flex-direction: column/);
    expect(SL).toMatch(/<span class="top">/);
    const toPos = (v, min, max) => Math.log(v / min) / Math.log(max / min);
    const fromPos = (u, min, max) => min * Math.pow(max / min, u);
    expect(toPos(1, 0.1, 10)).toBeCloseTo(0.5, 9);      // x1 sits mid-throw
    expect(fromPos(0.5, 0.1, 10)).toBeCloseTo(1, 9);
    expect(fromPos(0, 0.1, 10)).toBeCloseTo(0.1, 9);
    expect(fromPos(1, 0.1, 10)).toBeCloseTo(10, 9);
  });
});

describe('elements are tiles with a width in square units', () => {
  it('the same tile serves the pill row and the details grid', () => {
    // One implementation per element, two places it can live — otherwise every
    // element needs a row form and a grid form that can disagree.
    expect(PILL).toMatch(/unit = 34/);
    expect(PILL).toMatch(/min-width:\{\(it\.w \|\| 1\) \* unit\}px/);
    expect(PILL).toMatch(/grid-column: span \{it\.w \|\| 1\}/);
    expect(ZOOM).toMatch(/w: 4, tight: true, node: reel/);   // ticks is 4:1
    expect(ZOOM).toMatch(/w: 2, label: 'gen\/s'/);  // the rate is 2:1
  });

  it('the details grid is plain CSS, not a grid library', () => {
    // repeat(auto-fill) + span + dense already reflows and expands. Both Svelte
    // grid libraries are Svelte 4 and years stale; neither is needed.
    expect(PILL).toMatch(/grid-template-columns: repeat\(var\(--cols\), var\(--unit\)\)/);
    expect(PILL).toMatch(/grid-auto-flow: dense/);
    // The dependency list is the build and test chain, nothing else. This is
    // also the gate on the drag layer: adding a dnd or grid library will fail
    // here until it is a decision rather than an accident.
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    expect(Object.keys(pkg.dependencies || {}).sort()).toEqual([
      '@sveltejs/vite-plugin-svelte', 'svelte', 'vite', 'vite-plugin-singlefile', 'vitest',
    ]);
  });
});

describe('arranging elements by drag', () => {
  it('is hand-rolled on Pointer Events, one path for mouse and touch', () => {
    // A library would bring a drop-indicator, keyboard and autoscroll model we
    // do not need, and its gestures would have to be kept from fighting the
    // map's own pointer handling underneath the pill.
    expect(PILL).toMatch(/onpointerdown=\{\(e\) => onGrab\(e, it\.id, e\.currentTarget\)\}/);
    // The listeners go on the WINDOW for the life of the drag: a tile moving
    // between zones is destroyed and recreated by the {#each}, which drops any
    // pointer capture and can leave the pointer over the map with nothing
    // listening.
    expect(PILL).toMatch(/window\.addEventListener\('pointermove', track, \{ passive: false \}\)/);
    expect(PILL).toMatch(/window\.removeEventListener\('pointermove', track\)/);
    expect(PILL).not.toMatch(/dragstart|dataTransfer/);      // no HTML5 DnD path
    expect(PILL).toMatch(/\[data-drag\] \{ touch-action: none; user-select: none/);
    // capture belongs to the wrapper, never the tile: the tile is destroyed by
    // the {#each} the moment it crosses zones, and the pointerup is then
    // delivered to a node that no longer exists
    expect(PILL).toMatch(/armed\.el\.releasePointerCapture\?\.\(armed\.pid\)/);
    expect(PILL).toMatch(/wrap\.setPointerCapture\?\.\(armed\.pid\)/);
  });

  it('the arrangement is just `shown` and `order`', () => {
    // Two pieces of ordinary state, so it can be read, written and persisted
    // without asking the widget what it thinks the layout is.
    expect(PILL).toMatch(/if \(!!shown\[dragId\] !== wantShown\) shown\[dragId\] = wantShown/);
    expect(PILL).toMatch(/order\.splice\(0, order\.length, \.\.\.merged\)/);
    expect(ZOOM).toMatch(/let playOrder = \$state\(\['ticks', 'rate', 'speed', 'reset', 'reseed'\]\)/);
  });

  it('a row is hit-tested on x, a grid on the row and then x', () => {
    expect(PILL).toMatch(/zone === 'pill' \? x < r\.left \+ r\.width \/ 2/);
    expect(PILL).toMatch(/y < r\.top \+ r\.height \/ 2 \|\| \(y <= r\.bottom && x < r\.left/);
  });

  it('anchors and the caret keep their places; only the rest are arrangeable', () => {
    expect(PILL).toMatch(/\.\.\.items\.filter\(\(i\) => i\.anchor\),\s*\n\s*\.\.\.inPill,/);
    expect(PILL).toMatch(/const inGrid = \$derived\(optional\.filter\(\(i\) => !shown\[i\.id\]\)\)/);
  });

  it('the pill row and the grid are the two zones, and dropping outside removes', () => {
    expect(PILL).toMatch(/inside\(pillEl, ev\.clientX, ev\.clientY\)\)/);
    expect(PILL).toMatch(/inside\(gridEl, ev\.clientX, ev\.clientY\)\)/);
    expect(PILL).toMatch(/else outside = true;/);
    expect(PILL).toMatch(/\{#each inGrid as it \(it\.id\)\}/);
    // dropped on the map: off the pill, and back to where the items declare
    // it, not to wherever it happened to be dragged from
    expect(PILL).toMatch(/if \(outside\) \{ shown\[dragId\] = false; restore\(dragId\); \}/);
    expect(PILL).toMatch(/function restore\(id\)/);
  });
});

describe('the odometer does not leak its animation into layout or value', () => {
  const ODO = strip(raw('../src/lib/Odometer.svelte'));

  it('a roll takes fixed screen time, not time proportional to the clock', () => {
    // Deriving the offset from the value's fraction ties the animation to the
    // clock, so slowing down leaves digits frozen half-rolled.
    expect(ODO).toMatch(/const ROLL = 110/);
    expect(ODO).toMatch(/roll\[i\] = \{ from: roll\[i\]\.to, to: d, start: now \}/);
    expect(ODO).toMatch(/\(now - r\.start\) \/ ROLL/);
    expect(ODO).not.toMatch(/shift: smooth\(0\.72, 1, f\)/);   // the old value-tied roll
  });

  it('the tile has a fixed width and the reels stack', () => {
    // Both reels are mounted during a level change; laid out inline the tile
    // would grow and then collapse instead of one sliding past the other.
    expect(ODO).toMatch(/width:\{width\.toFixed\(2\)\}em/);
    expect(ODO).toMatch(/\.reel \{ position: absolute; inset: 0;/);
    const w = (d, dec) => d * 0.66 + dec * 0.66 + (dec > 0 ? 0.34 : 0);
    expect(w(5, 3)).toBeCloseTo(5.62, 2);      // the ticks tile, in em
    expect(w(2, 3)).toBeCloseTo(3.64, 2);      // the rate tile
  });
});

describe('hold to arrange, and the corners that meet', () => {
  it('a drag begins on a hold, so a tap still activates', () => {
    // No mode to enter: a short press is a click, a movement is a scroll, and
    // stillness is a drag.
    expect(PILL).toMatch(/const HOLD = 380/);
    expect(PILL).toMatch(/const SLOP = 8/);
    expect(PILL).toMatch(/timer = setTimeout\(begin, HOLD\)/);
    expect(PILL).toMatch(/> SLOP\) release\(\)/);
    expect(PILL).not.toMatch(/editing|editable/);       // the arrange mode is gone
  });

  it('only the corners that actually meet go square', () => {
    // The pill loses the two on the shared edge; the box loses the one corner
    // the pill sits under, which is the anchored side. Squaring more than that
    // turns the outline into a slab.
    expect(PILL).toMatch(/\.wrap\.up\s+\.pill\.open \{ padding-top: var\(--lift\);\s*\n?\s*border-top-left-radius: 0/);
    // the box loses only the corner the pill sits under
    // ...and only when the pill is FLUSH with it. Once the box reaches past the
    // pill toward the screen edge the two edges no longer coincide.
    // ...and the two sides are independent, so a box the same width as its pill
    // squares BOTH bottom corners rather than only the anchored one.
    expect(PILL).toMatch(/\.wrap\.up\.sqL   \.details \{ border-bottom-left-radius: 0; \}/);
    expect(PILL).toMatch(/\.wrap\.up\.sqR   \.details \{ border-bottom-right-radius: 0; \}/);
    expect(PILL).toMatch(/const farFlush = \$derived\(Math\.abs\(boxW - edgeOfs - pillW\) < 1\.5\)/);
    const sq = (boxW, ofs, pillW) => ({ L: ofs < 1.5, R: Math.abs(boxW - ofs - pillW) < 1.5 });
    expect(sq(240, 0, 240)).toEqual({ L: true, R: true });    // same width: both
    expect(sq(330, 0, 240)).toEqual({ L: true, R: false });   // wider: only the near side
    expect(sq(330, 90, 240)).toEqual({ L: false, R: true });  // pushed to the edge
  });

  it('the details is titled with the pill it belongs to', () => {
    expect(PILL).toMatch(/<span class="ctitle">\{label\}<\/span>/);
    expect(ZOOM).toMatch(/label="play"/);
    expect(ZOOM).toMatch(/label=\{which\}/);
  });
});

describe('several pills share a corner', () => {
  it('a bar lays pills out in a row and wraps them', () => {
    // A pill positions itself relative to its bar rather than to the viewport,
    // so a corner can hold more than one without them overlapping.
    expect(BAR).toMatch(/\.bar \{ position: absolute; z-index: 5; display: flex;/);
    expect(BAR).toMatch(/max-width: calc\(100vw - 24px\)/);
    // wrap-reverse at the bottom so a new row grows away from the edge
    expect(BAR).toMatch(/\.bar\.bottom \{[^}]*flex-wrap: wrap-reverse/);
    expect(BAR).toMatch(/\.bar\.top    \{[^}]*flex-wrap: wrap/);
    expect(ZOOM).toMatch(/<PillBar corner="bottom left">/);
    expect(ZOOM).toMatch(/<PillBar corner="bottom right">/);
    expect(ZOOM).toMatch(/<PillBar corner="bottom left" offset=\{58\}>/);
  });

  it('every rendering control is in the menu, and the sidebar is gone', () => {
    const menu = strip(raw('../src/lib/pills/MenuPill.svelte'));
    for (const id of ['zoom', 'bright', 'soft', 'detail in', 'detail full',
                      'selection', 'speed base', 'boost'])
      expect(menu.includes(`'${id}'`), `menu missing ${id}`).toBe(true);
    expect(menu).toMatch(/<Slider \{label\} \{value\} \{min\} \{max\}/);
    expect(ZOOM).not.toMatch(/<summary>options<\/summary>/);
  });
});

describe('the box opens toward the screen, and elements keep their labels', () => {
  it('alignment is measured, not declared', () => {
    // A consumer that has to remember which corner it sits in will forget, and
    // a right-hand pill whose box grows rightwards goes off screen.
    expect(PILL).toMatch(/alignRight = \(r\.left \+ r\.right\) \/ 2 > window\.innerWidth \/ 2/);
    expect(PILL).toMatch(/left: calc\(-1 \* var\(--ofs\)\); right: auto;/);
    expect(PILL).toMatch(/left: auto; right: calc\(-1 \* var\(--ofs\)\);/);
    // and the squared corner follows the side it is anchored on
    expect(PILL).toMatch(/const leftSquare = \$derived\(alignRight \? farFlush : nearFlush\)/);
  });

  it('a node is a richer value, not a replacement for the label', () => {
    // gen/s supplies an odometer as its value and must still read as a two-line
    // readout, the same as one whose value is text.
    const f = PILL.slice(PILL.indexOf('{#snippet face(it)}'), PILL.indexOf('<div bind:this={wrap}'));
    expect(f).toMatch(/\{#if it\.label\}<span class="lab">\{it\.label\}<\/span>\{\/if\}/);
    expect(f).toMatch(/\{#if it\.node\}\{@render it\.node\(\)\}\{:else\}<span class="val">/);
  });

  it('the track discriminates a hold from a swipe, like the pill above it', () => {
    const SL2 = strip(raw('../src/lib/Slider.svelte'));
    // A native range input claims touch slop past its own box and acts on the
    // first pointerdown, so a hold could never become anything else. Drawn
    // instead: stillness belongs to the pill, movement adjusts the value.
    expect(SL2).not.toMatch(/type="range"/);
    expect(SL2).not.toMatch(/stopPropagation/);
    expect(SL2).toMatch(/const SLOP = 8;/);
    expect(SL2).toMatch(/if \(Math\.hypot\(ev\.clientX - start\.x, ev\.clientY - start\.y\) <= SLOP\) return;/);
    expect(SL2).toMatch(/touch-action: none/);
  });

  it('a tick flashes, and the flash is outside the clipped reel', () => {
    const ODO2 = strip(raw('../src/lib/Odometer.svelte'));
    expect(ODO2).toMatch(/const FLASH = 220/);
    expect(ODO2).toMatch(/if \(lastWhole !== null && whole !== lastWhole\) \{ flashAt = now/);
    // the reels are clipped; the flash must not be, or it cannot bleed past the
    // digits into the element
    expect(ODO2).toMatch(/\.odoWrap \{ position: relative; display: inline-block; \}/);
    expect(ODO2).toMatch(/\.flash \{ position: absolute; inset: -5px -9px;/);
    // and the pump has to keep running while it decays
    expect(ODO2).toMatch(/now - flashAt < FLASH\)\s*\n?\s*raf = requestAnimationFrame/);
  });
});

describe('the pill layout is CSS, driven by custom properties', () => {
  it('the radius travels as a property, never as an inline shorthand', () => {
    // An inline `border-radius` is a SHORTHAND and beats any stylesheet
    // longhand however specific, so every corner-squaring rule was inert. The
    // old guard passed because it checked the CSS existed, not that it won.
    expect(PILL).toMatch(/--r:\{unit \/ 2\}px/);
    expect(PILL).toMatch(/\.pill \{[\s\S]*?border-radius: var\(--r\);/);
    expect(PILL).toMatch(/\.details \{[\s\S]*?border-radius: var\(--r\);/);
    // nothing may set the shorthand inline on either box
    expect(PILL).not.toMatch(/style="border-radius:/);
    expect(PILL).not.toMatch(/border-radius:\{unit/);
  });

  it('columns snap to the widest tile, so the box is its own convex hull', () => {
    const unit = 34, GAP = 6, PAD = 24;
    const cols = (avail, maxW) => {
      const fit = Math.max(1, Math.floor((avail - PAD + GAP) / (unit + GAP)));
      return Math.max(maxW, maxW * Math.floor(fit / maxW));
    };
    // the property that matters: whole tiles fill each row, nothing left over
    const leftover = (avail, w) => {
      const c = cols(avail, w), grid = c * unit + (c - 1) * GAP;
      const tile = w * unit + (w - 1) * GAP;
      const per = Math.floor((grid + GAP) / (tile + GAP));
      return grid - (per * tile + (per - 1) * GAP);
    };
    for (const [a, w] of [[407, 4], [560, 4], [200, 4], [407, 1], [431, 2]])
      expect(leftover(a, w), `${a}px with ${w}-wide tiles`).toBe(0);
    expect(cols(200, 4)).toBe(4);           // never fewer than the widest tile
    expect(PILL).toMatch(/grid-template-columns: repeat\(var\(--cols\), var\(--unit\)\)/);
    expect(PILL).toMatch(/width: max-content/);
  });

  it('the box reaches for the screen edge but stays on its pill', () => {
    const unit = 34;
    const ofs = (room, boxW) => Math.max(0, Math.min(room, Math.max(0, boxW - unit)));
    expect(ofs(97, 300)).toBe(97);          // plenty of overlap left
    expect(ofs(400, 154)).toBe(120);        // clamped: keeps one unit on the pill
    expect(ofs(0, 300)).toBe(0);
    expect(PILL).toMatch(/edgeOfs = Math\.max\(0, Math\.min\(room, Math\.max\(0, boxW - unit\)\)\)/);
  });

  it('an open pill grows toward its box, clearing the neighbouring pills', () => {
    expect(PILL).toMatch(/\.wrap\.up\s+\.pill\.open \{ padding-top: var\(--lift\);/);
    expect(PILL).toMatch(/\.wrap\.down \.pill\.open \{ padding-bottom: var\(--lift\);/);
    expect(PILL).toMatch(/const MARGIN = 12, GAP = 6, PAD = 24, LIFT = 6;/);
  });
});

describe('a bar does not drag its pills around', () => {
  it('wrap-reverse reverses the cross axis, so the bottom bar aligns to start', () => {
    // With align-items: flex-end every pill hung from the TOP of its line and
    // was pulled upward whenever a neighbour grew by --lift.
    expect(BAR).toMatch(/\.bar\.bottom \{ flex-wrap: wrap-reverse; align-items: flex-start; \}/);
    expect(BAR).toMatch(/\.bar\.top    \{ flex-wrap: wrap; align-items: flex-start; \}/);
    expect(BAR).not.toMatch(/wrap-reverse; align-items: flex-end/);
  });

  it('the default caret is the chevron from the icon set', () => {
    expect(PILL).toMatch(/<Icon name=\{it\.icon \|\| 'chevron'\} size=\{17\} \/>/);
    expect(PILL).not.toMatch(/\u2303/);
  });
});

describe('the location pill', () => {
  const MODAL = strip(raw('../src/lib/PathModal.svelte'));

  it('sits bottom-left; play moved to the top', () => {
    expect(ZOOM).toMatch(/<PillBar corner="top left">/);
    expect(ZOOM).toMatch(/<Pill expand="down" bind:open label="play"/);
    expect(ZOOM).toMatch(/<LocationPill bind:open=\{locOpen\}/);
  });

  it('X, Y and Z are three odometers with letter prefixes', () => {
    expect(ZOOM).toMatch(/prefix="X"/);
    expect(ZOOM).toMatch(/prefix="Y"/);
    expect(ZOOM).toMatch(/signLabel="Z"/);
    expect(ZOOM).toMatch(/x=\{Math\.floor\(\(centreX % 1\) \* P\)\}/);
    expect(ZOOM).toMatch(/y=\{Math\.floor\(\(centreY % 1\) \* P\)\}/);
    // Z is the level relative to the ORIGINAL root, so it can go negative
    expect(ZOOM).toMatch(/z=\{depth - invented \+ zoom\}/);
    expect(ZOOM).toMatch(/\{ t: 'node', id: 'x', name: 'x', w: 2/);
    expect(ZOOM).toMatch(/\{ t: 'node', id: 'z', name: 'z', w: 2, tight: true/);
  });

  it('a signed odometer spends its leading place on the sign', () => {
    const ODO3 = strip(raw('../src/lib/Odometer.svelte'));
    // "one leading zero or a minus": the place is reserved either way, so the
    // block never changes width when the value crosses zero.
    expect(ODO3).toMatch(/sign: useSign && p === digits - 1/);
    expect(ODO3).toMatch(/\{neg \? '\\u2212' : signLabel \|\| '0'\}/);
    expect(ODO3).toMatch(/const mag = \$derived\(Math\.abs\(value\)\)/);
  });

  it('the slider label row is a real target, not a strip', () => {
    const SL3 = strip(raw('../src/lib/Slider.svelte'));
    // A range input claims touch slop past its own box, so a thin label meant
    // every press landed on the track: the value moved and no drag ever armed.
    expect(SL3).toMatch(/height: 19px; flex: 0 0 19px;/);
    expect(SL3).toMatch(/flex: 0 0 12px/);
    expect(PILL).toMatch(/\.el\.slider \{ padding: 0; align-items: stretch; \}/);
  });

  it('the canonical format is used everywhere it appears', () => {
    // One format for the breadcrumb and the modal: two spellings of a place
    // would be two things to keep in step.
    // Breadcrumbs is gone — the level list replaced it — so Address is now the
    // only place that knows how a place is written down.
    expect(ADDR).toMatch(/toPath\(rootLevel = 0, zoom = 0\)/);
    expect(ADDR).toMatch(/\$\{rootLevel\}:\$\{ev\.join\(','\)\}/);
    expect(ZOOM).toMatch(/addr\.toPath\(-invented, zoom\)/);
    expect(ZOOM).toMatch(/invented = Math\.max\(0, -r\.rootLevel\)/);
  });

  it('the modal pauses the clock and applies live', () => {
    // A moving target makes an edited path mean something different by the time
    // it is applied; and the map IS the preview, so there is nothing to confirm.
    expect(ZOOM).toMatch(/wasPlaying = playing; playing = false; pathOpen = true;/);
    expect(ZOOM).toMatch(/pathOpen = false; playing = wasPlaying;/);
    expect(MODAL).toMatch(/const ok = onapply\(v\)/);
    expect(MODAL).toMatch(/oninput=\{\(e\) => edit\(e\.currentTarget\.value\)\}/);
  });

  it('standing at a pasted address rebuilds the board stack by walking down', () => {
    // one walk, shared: pasting an address and noticing a stale one are the
    // same operation, so they cannot drift apart
    const fn = ZOOM.slice(ZOOM.indexOf('function rebuildBoards'), ZOOM.indexOf('function syncBoards'));
    expect(fn).toMatch(/while \(seam\.depth > k\) seam\.popBoard\(\)/);
    expect(fn).toMatch(/seam\.setParentGen\(here\.t \+ below\.t \/ T, 1\)/);
    expect(fn).toMatch(/seam\.pushBoard\(here\.x, here\.y\)/);
    expect(ZOOM).toMatch(/digits\.length > 14\) return false/);   // bounded work
    expect(ZOOM).toMatch(/rebuildBoards\(0\)/);                   // paste rebuilds all
  });
});

describe('the location details as a list of levels', () => {
  const LV = strip(raw('../src/lib/Levels.svelte'));

  it('one row per level: caret, label, surroundings, event', () => {
    expect(LV).toMatch(/<span class="car">/);
    expect(LV).toMatch(/<span class="lb">\{label\(i\)\}<\/span>/);
    expect(LV).toMatch(/<span class="env"/);
    expect(LV).toMatch(/<span class="ev">\(\{lv\.x\}, \{lv\.y\}, \{lv\.t\}\)<\/span>/);
    // Explicitly controlled, not a native <details>: the rows re-render every
    // step and each re-render re-applies `open`, so the element and the state
    // end up arguing about which is right and the caret stops responding.
    expect(LV).toMatch(/<button class="head" class:open=\{open\[i\]\}/);
    expect(LV).toMatch(/onclick=\{\(\) => \(open\[i\] = !open\[i\]\)\}/);
    expect(LV).toMatch(/\{#if open\[i\]\}/);
    expect(LV).not.toMatch(/<details/);
  });

  it('a row says what the level is doing and when, and nothing else', () => {
    // at / step / holds / within were restating the event beside them.
    expect(LV).toMatch(/<dt>state<\/dt>/);
    expect(LV).toMatch(/<dt>next<\/dt>/);
    expect(LV).toMatch(/<dt>period<\/dt>/);
    for (const gone of ['<dt>at<', '<dt>step<', '<dt>holds<', '<dt>within<'])
      expect(LV.includes(gone), `${gone} should be gone`).toBe(false);
  });

  it('times are one unit, and an imminent change reads as now', () => {
    const human = (sec) => {
      if (!Number.isFinite(sec) || sec <= 0) return '—';
      for (const [n, f] of [['y', 31557600], ['d', 86400], ['h', 3600], ['min', 60]])
        if (sec >= f) return `${Math.round(sec / f)} ${n}`;
      return sec >= 1 ? `${Math.round(sec)} s` : `${sec.toFixed(1)} s`;
    };
    expect(human(45)).toBe('45 s');
    expect(human(300)).toBe('5 min');
    expect(human(7200)).toBe('2 h');
    expect(human(400000)).toBe('5 d');
    expect(human(1e9)).toBe('32 y');
    expect(LV).toMatch(/return s <= 1 \? 'now' : human\(s\)/);
    // A row names a CELL: its period is one generation of its own layer, not
    // the layer's whole period, which belongs to the cell one level above.
    // period is the full cycle; next is one generation of it. They are
    // different quantities and were briefly collapsed into the same number.
    expect(LV).toMatch(/const periodOf = \(i\) => radix \/ rateAt\(i\)/);
    expect(LV).toMatch(/const s = \(1 - doneOf\(i\)\) \/ rateAt\(i\)/);
    expect(LV).toMatch(/levels\[i \+ 1\]\.t \/ radix : liveFrac/);
    const T = 35328;
    const rateAt = (rate, n, i) => rate / Math.pow(T, n - 1 - i);
    const period = (r, n, i) => T / rateAt(r, n, i);
    const next = (r, n, i, frac) => (1 - frac) / rateAt(r, n, i);
    // next can never equal period: it is at most one part in radix of it
    for (const i of [0, 1, 2])
      expect(next(20, 3, i, 0) * T).toBeCloseTo(period(20, 3, i), 3);
    expect(next(0.17, 2, 1, 0)).toBeCloseTo(5.88, 2);          // the lowest: seconds
    expect(period(0.17, 2, 1) / 86400).toBeCloseTo(2.4, 1);    // its cycle: days
  });

  it('each level up runs radix times slower', () => {
    expect(LV).toMatch(/rate \/ Math\.pow\(radix, levels\.length - 1 - i\)/);
    const rateAt = (rate, n, i) => rate / Math.pow(35328, n - 1 - i);
    expect(rateAt(20, 3, 2)).toBe(20);
    expect(rateAt(20, 3, 1)).toBeCloseTo(20 / 35328, 9);
  });

  it('a row shows the layer INSIDE its cell, so picture and state agree', () => {
    // The minimap used to be the layer AROUND the cell — one level up from what
    // the state described, which is what made it confusing.
    expect(ZOOM).toMatch(/if \(levelOpen\[i\]\) m\[i\] = \{ px: seam\.miniOf\(rows\[i \+ 1\], 64\)/);
    expect(ZOOM).toMatch(/for \(let i = 0; i < rows\.length - 1; i\+\+\)/);   // last row has none
    expect(LV).toMatch(/\{#if minis\[i\] && levels\[i \+ 1\]\}/);
    // the marker is where the NEXT row sits inside that layer
    expect(LV).toMatch(/left:\{\(levels\[i \+ 1\]\.x \/ 2048 \* 100\)/);
  });

  it('the row showing the current layer starts open', () => {
    // that is the second to last: its cell is the one we are inside
    expect(ZOOM).toMatch(/levelOpen = rows\.map\(\(_, i\) => i === Math\.max\(0, rows\.length - 2\)\)/);
  });

  it('the rows are computed only while the details are open', () => {
    expect(ZOOM).toMatch(/if \(!locOpen \|\| !seam \|\| !seam\.parentRoot \|\| chain\.length < 2\)/);
    expect(ZOOM).toMatch(/levelRows = rows;/);
  });
});

describe('persistent and ephemeral details', () => {
  it('play and location stay open while you work the map', () => {
    expect(PILL).toMatch(/if \(persistent\) return;/);
    expect(ZOOM).toMatch(/label="play" persistent/);
    expect(ZOOM).toMatch(/label="location" persistent/);
    // options and help are a glance and get out of the way
    expect(ZOOM).not.toMatch(/label="options" persistent/);
    expect(ZOOM).not.toMatch(/label="help" persistent/);
  });

  it('two open boxes split the height rather than one covering the other', () => {
    expect(ZOOM).toMatch(/playOpen && locOpen \? 'calc\(50vh - 30px\)' : 'calc\(78vh - 30px\)'/);
    expect(PILL).toMatch(/max-height:\$\{maxHeight\}/);
    expect(PILL).toMatch(/\.dbody \{[\s\S]*?overflow-y: auto;/);
  });
});

describe('the lowest minimap shows the viewport', () => {
  const LV2 = strip(raw('../src/lib/Levels.svelte'));

  it('draws a rectangle with its own diagonals, not a point', () => {
    expect(LV2).toMatch(/i === levels\.length - 2 && viewport/);
    expect(LV2).toMatch(/width:max\(9px, \{\(viewport\.w \* 100\)/);
    // the diagonals are the marker once the rectangle is a speck
    expect(LV2).toMatch(/linear-gradient\(to bottom right/);
    expect(LV2).toMatch(/linear-gradient\(to bottom left/);
    // clipped: at low zoom the rectangle is larger than the layer itself
    expect(LV2).toMatch(/\.map \{[\s\S]*?overflow: hidden;/);
  });

  it('the rectangle is the visible fraction of the layer', () => {
    const P = 2048;
    const frac = (zx, asp) => (Math.pow(P, 1 - Math.log(zx) / Math.log(P)) * asp) / P;
    expect(frac(1, 1)).toBeCloseTo(1, 6);        // the whole layer
    expect(frac(10, 1)).toBeCloseTo(0.1, 6);
    expect(frac(2048, 1)).toBeCloseTo(1 / 2048, 6);
    expect(frac(10, 2)).toBeCloseTo(0.2, 6);     // the long axis covers twice as much
    expect(ZOOM).toMatch(/w: \(across \* aspX\) \/ P, h: \(across \* aspY\) \/ P/);
  });

  it('the aspect it uses is the one the shader uses', () => {
    // Computed once in draw() and published, rather than measured a second time
    // somewhere that could disagree.
    expect(ZOOM).toMatch(/if \(ax !== aspX\) aspX = ax;/);
    expect(ZOOM).toMatch(/gl\.uniform2f\(uni\.uAspect, ax, ay\)/);
  });
});

describe('condensed odometer metrics', () => {
  const ODO4 = strip(raw('../src/lib/Odometer.svelte'));

  it('narrows the column and squeezes the glyph to match', () => {
    // A mono digit advances ~0.6em naturally, which wastes most of a 2-wide
    // tile. Narrowing the column alone would just overlap the glyphs.
    // Squeezing the glyphs looked broken; the room comes from the padding and
    // from the sign slot doubling as the label.
    expect(ODO4).toMatch(/const ADV = 0\.6;/);
    expect(ODO4).toMatch(/\.col \{ display: block; width: var\(--adv\)/);
    expect(ODO4).not.toMatch(/scaleX/);
    expect(PILL).toMatch(/\.el\.tight \{ padding: 0 2px; \}/);
  });

  it('the axis letter differs from the value by stroke, not by a gap', () => {
    // There is no space to spend on separating them, so the label is lighter
    // and dimmer while the digits stay bold.
    // One rule for every label: a prefix letter and a sign slot carrying one are
    // the same thing, and a label outside the reel cannot be relied on to line
    // up with one inside it.
    expect(ODO4).toMatch(/\.col\.lab \{ color: #6b7580; font-weight: 400;/);
    expect(ODO4).toMatch(/\.odo \{[\s\S]*?font-weight: 700;/);
    expect(ODO4).not.toMatch(/class="pre"/);
    // and the point is a digit-shaped cell in the digits' colour
    // the point costs no column: 00 and 0.0 are the same width
    expect(ODO4).toMatch(/\.pt \{ position: relative; display: block; width: 0; \}/);
    expect(ODO4).toMatch(/const width = \$derived\(\(cols \+ \(prefix \? 1 : 0\)\) \* ADV\)/);
  });

  it('X, Y and Z each fit a 2-wide tile at 80% height', () => {
    const ADV = 0.6, h = 27, f = h * 0.72;
    const w = (d, dec, pre) => ((d + dec) + (pre ? 1 : 0)) * ADV * f;
    const tile = (u) => u * 34 - 4;                // tight padding
    expect(w(4, 0, 1)).toBeLessThan(tile(2));      // X: label + 4 digits
    expect(w(2, 3, 0)).toBeLessThan(tile(2));      // Z: sign-as-label + 1 + . + 3
    expect(w(5, 3, 0)).toBeLessThan(tile(4));      // ticks
    expect(h / 34).toBeCloseTo(0.79, 2);           // the pill's 80%
  });
});

describe('the zero is drawn, and the sign is the label', () => {
  const O = strip(raw('../src/lib/Odometer.svelte'));

  it('a zero is a zero: no drawn slash', () => {
    // `slashed-zero` is declarative and applies where the font carries it; a
    // hand-drawn line over the glyph read worse than a plain zero.
    expect(O).not.toMatch(/span\.z::after/);
    expect(O).not.toMatch(/rotate\(-26deg\)/);
    expect(O).not.toMatch(/class:z=/);
    expect(O).toMatch(/slashed-zero/);
  });

  it('a signed odometer costs no extra column', () => {
    // The sign slot carries the label when the value is non-negative, so Z is
    // "Z0.483" above the root and "-1.483" below it — same width either way.
    expect(O).toMatch(/const useSign = \$derived\(signed \|\| !!signLabel\)/);
    expect(O).toMatch(/sign: useSign && p === digits - 1/);
    // Z keeps its leading digit: the sign slot is the FIRST of two integer
    // places, so the value reads Z0.483 rather than losing its integer place.
    const ADV = 0.6, f = 27 * 0.72;
    const zWidth = (2 + 3) * ADV * f;
    expect(zWidth).toBeLessThan(2 * 34 - 4);       // still fits a 2-wide tile
    expect(ZOOM).toMatch(/digits=\{2\} decimals=\{3\} height=\{27\}\s*\n?\s*signLabel="Z"/);
  });
});

describe('the selection is a pill', () => {
  it('exists only while something is selected, anchored by the compass', () => {
    // The thing that points at the selection is also the handle for what is
    // known about it, rather than a separate floating card.
    expect(ZOOM).toMatch(/\{#if compass\}\s*\n?\s*<PillBar corner="bottom left" offset=\{58\}>/);
    expect(ZOOM).toMatch(/<Pill expand="up" bind:open label="selection" persistent/);
    expect(ZOOM).toMatch(/\{ t: 'node', anchor: true, tight: true, node: needle \}/);
    expect(ZOOM).toMatch(/\{#snippet needle\(\)\}/);
  });

  it('carries the readings as ordinary elements', () => {
    expect(ZOOM).toMatch(/\{ t: 'readout', id: 'dist', name: 'distance', w: 2/);
    expect(ZOOM).toMatch(/\{ t: 'action', id: 'clear', name: 'clear', w: 1/);
    expect(ZOOM).toMatch(/let selShow = \$state\(\{ dist: true, clear: true \}\)/);
    // and the old floating overlay is gone, not merely hidden
    expect(ZOOM).not.toMatch(/class="compass"/);
    expect(ZOOM).not.toMatch(/\.compass \{/);
  });
});

describe('the details box has a head and only shows a chooser when there is one', () => {
  it('the heading is at the top, above whatever the box holds', () => {
    const body = PILL.slice(PILL.indexOf('<div class="dbody">'), PILL.indexOf('</style>'));
    expect(body.indexOf('class="chead"')).toBeLessThan(body.indexOf('{@render details()}'));
    expect(PILL).toMatch(/\.chead \{[\s\S]*?border-bottom: 1px solid/);
  });

  it('no chooser and no hint when everything is in the pill', () => {
    expect(PILL).toMatch(/\{#if inGrid\.length\}<span class="chint">/);
    expect(PILL).toMatch(/\{#if inGrid\.length\}\s*\n?\s*<div class="chooser">/);
    expect(PILL).toMatch(/\{:else if optional\.length\}/);
    // but it stays a drop target, so an element can be dragged back in
    expect(PILL).toMatch(/<div bind:this=\{gridEl\} class="empty">/);
  });

  it('every class the view uses has a rule', () => {
    // A style block edited by hand can lose a rule without anything failing to
    // build; the markup then renders unstyled and it is easy to miss.
    const mk = ZOOM.slice(ZOOM.indexOf('<div class="app">'));
    const style = ZOOM.slice(ZOOM.indexOf('<style>'));
    const used = new Set();
    for (const m of mk.matchAll(/class="([^"{]*)"/g))
      for (const c of m[1].split(/\s+/)) if (c) used.add(c);
    for (const m of mk.matchAll(/class:(\w+)/g)) used.add(m[1]);
    const missing = [...used].filter((c) =>
      !new RegExp(`\\.${c}[\\s{,.:]`).test(style));
    expect(missing, `classes with no rule: ${missing.join(', ')}`).toEqual([]);
  });
});

describe('the view is a hierarchy of small components', () => {
  it('every pill is its own file', () => {
    // Guards above read Zoom AND the pill components as one text. If the pill
    // directory ever stopped being found, that concatenation would silently
    // shrink back to Zoom alone and the guards would pass while testing less.
    expect(PILLS.length).toBeGreaterThanOrEqual(4);
    for (const want of ['PlayPill.svelte', 'MenuPill.svelte', 'LocationPill.svelte',
                        'SelectionPill.svelte'])
      expect(PILLS, `missing ${want}`).toContain(want);
  });

  it('a pill component owns its markup, its data and its styles', () => {
    for (const f of PILLS) {
      const src = raw(`../src/lib/pills/${f}`);
      expect(src, `${f} should mount a Pill`).toMatch(/<Pill\b/);
      expect(src, `${f} should import from the library`).toMatch(/from '\.\.\/Pill\.svelte'/);
    }
  });

  it('Zoom mounts bars and pills, and holds no pill markup of its own', () => {
    const z = strip(raw('../src/Zoom.svelte'));
    const view = z.slice(z.indexOf('<div class="app">'), z.indexOf('<style>'));
    // the one Pill left in Zoom is the selection, which is bound to the compass
    expect((view.match(/<PillBar\b/g) || []).length).toBe(4);
    expect((view.match(/<Pill\b/g) || []).length).toBeLessThanOrEqual(1);
    // and the sidebar is gone entirely, not hidden
    expect(z).not.toMatch(/class="panel"|class="burger"|panelOpen/);
  });

  it('the bar owns the corner; a pill only knows it is in one', () => {
    const bar = strip(raw('../src/lib/PillBar.svelte'));
    expect(bar).toMatch(/\.bar\.bottom \{ flex-wrap: wrap-reverse; align-items: flex-start; \}/);
    expect(bar).toMatch(/let \{ corner = 'bottom left', offset = 12, children \} = \$props\(\)/);
    expect(PILL).not.toMatch(/anchor\s*=/);          // Pill has no corner of its own
  });
});

describe('element keys are unique', () => {
  it('keys fall back to position, not to the kind', () => {
    // `it.id || it.t` gives every anchor the key "action", which is fine until
    // a pill has two of them — the menu has three.
    expect(PILL).toMatch(/\{#each visible as it, i \(it\.id \?\? `#\$\{i\}`\)\}/);
    expect(PILL).not.toMatch(/\(it\.id \|\| it\.t\)/);
  });

  it('no pill declares two elements that would key the same', () => {
    // Read each component's item literals and check the keys they produce.
    for (const f of PILLS) {
      const src = strip(raw(`../src/lib/pills/${f}`));
      const ids = [...src.matchAll(/\bid:\s*'([^']+)'/g)].map((m) => m[1]);
      expect(new Set(ids).size, `${f} repeats an element id`).toBe(ids.length);
    }
    // and the menu's three actions each carry one, so they never share a key
    const menu = strip(raw('../src/lib/pills/MenuPill.svelte'));
    expect(menu).toMatch(/t: 'action', id: name, anchor: true/);
  });
});

describe('icons come from one set', () => {
  const ICONS = raw('../src/lib/icons.js');

  it('are vendored path data, not a dependency', () => {
    // A dozen glyphs of Material Design Icons, copied from @mdi/js rather than
    // depended on: a few hundred bytes instead of a font, and the dependency
    // list stays the build chain alone.
    expect(ICONS).toMatch(/Material Design Icons/);
    expect(ICONS).toMatch(/Apache-2\.0/);
    const pkg = JSON.parse(raw('../package.json'));
    expect(Object.keys(pkg.dependencies || {})).not.toContain('@mdi/js');
  });

  it('every icon a pill names actually exists', () => {
    // A missing name renders an empty path — invisible, and easy to miss.
    const names = [...ICONS.matchAll(/^\s{2}(\w+):/gm)].map((m) => m[1]);
    expect(names.length).toBeGreaterThanOrEqual(12);
    const used = new Set();
    for (const f of PILLS)
      for (const m of strip(raw(`../src/lib/pills/${f}`)).matchAll(/icon: '([a-z]+)'/g))
        used.add(m[1]);
    for (const m of PILL.matchAll(/name=\{it\.icon \|\| '(\w+)'\}/g)) used.add(m[1]);
    expect(used.size).toBeGreaterThan(0);
    for (const n of used) expect(names, `icon "${n}" is not in the set`).toContain(n);
  });

  it('all draw on the same grid, so one component renders any of them', () => {
    const ICON = strip(raw('../src/lib/Icon.svelte'));
    expect(ICON).toMatch(/viewBox="0 0 24 24"/);
    expect(ICON).toMatch(/d=\{ICONS\[name\] \?\? ''\}/);
  });
});

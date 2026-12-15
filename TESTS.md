# Tests

## Why this file exists

A test that **fails** is loud. A test that is **deleted** is silent — the run
stays green and nothing tells you the coverage went away. That has happened
twice here:

- an anchored splice removed `syncBoard` together with five call sites; the
  build succeeded and it only surfaced at runtime on a level change
- a regex cut removed the three-marker guard entirely; the suite stayed green
  because the test was gone rather than failing

So the inventory is machine-checked, not just written down.

## How it is enforced

`test/manifest.json` records every test as `file :: describe :: it`.
`test/manifest.test.js` compares it against what is actually in the files:

| situation | result |
|---|---|
| a recorded test is missing | **fails**, naming it |
| a test exists that is not recorded | **fails**, naming it |
| counts disagree | **fails** |

Additions fail on purpose. That forces `manifest.json` and this log to be
updated in the same change that adds the test, instead of drifting apart.

Verified by deleting a test and confirming the guard names it, then restoring.

## Routine

**On every build:**

1. `npx vitest run` — all files, not a subset. A subset run cannot see a test
   that vanished from another file.
2. Check the reported **count** against the baseline below. A drop with no
   entry in the log is the signal something was cut by accident.
3. If tests changed: `node test/gen-manifest.mjs`, then add a row here.

**Guards read code, not prose.** Strip comments before matching — JS *and*
markup ones. A comment
explaining why something was removed will otherwise match the very pattern it
warns about — this has happened three times.

**When a test is deliberately removed** — because the behaviour it guarded was
replaced, not abandoned — say in the log what replaced it. "Superseded by X" is
a fine reason; "was failing" is not.

## Baseline

**224 tests, 8 files** — 2026-08-09

| file | tests | covers |
|---|---|---|
| `address.test.js` | 27 | the event chain: carries, descend/ascend inverses, relative paths, rebasing |
| `engine.test.js` | 28 | hashlife, the four canonical children, transitions, Seam board stack, glider start |
| `shader.test.js` | 52 | shader source invariants, rate law, precision, markers, panel structure |
| `life-mini.test.js` | 10 | the teaching Life engine, checked against known Life facts |
| `markdown.test.js` | 7 | the markdown subset: tokens not HTML, forgiving on bad markup |
| `intro.test.js` | 7 | the introduction CONTENT: links resolve, patterns behave as the prose claims |
| `pill.test.js` | 90 | the pill widget's structural rules, and help as one configuration of it |
| `manifest.test.js` | 3 | this guard |

### Standing invariants worth not losing

These exist because each one cost a device round trip:

- **`flat` is a reserved GLSL word** — using it failed the compile, which
  presented as a locked UI, because the boot threw before clearing `busy`
- **no backticks in shader comments** — the shader is a template literal; this
  has broken four builds
- **live cells store 255, not 1** — at 1, every mip level rounds to zero and the
  picture dies above ~×19
- **shader coordinates are rebased, never absolute** — an absolute board UV has
  about four representable float32 values across the screen at full zoom
- **every uniform declared in GLSL is located in JS** — a mismatch is a silent
  no-op, indistinguishable from a tuning problem
- **every internal helper the view calls is defined** — catches splice damage
- **two ways to reach the same state must agree** — the incremental descent and
  a rebuild from the address are checked against each other; that is what caught
  the wrong cell being entered
- **a board is the interior of the state its cell has NOW** — the stack is a
  cache of the address, and must be re-derived when a stored event moves on
- **never read a state from a buffer rendered for display** — the renderer
  quantises to its step, so its "next" is a step away, not a generation
- **Svelte reports unused CSS selectors** — treat those warnings as a to-do list;
  they find dead rules a class-name scan misses
- **every class in the markup must have a rule** — a hand-edited style block can
  lose one without the build complaining; `pill.test.js` checks this
- **a range input claims touch slop past its own box** — a thin label row beside
  one is unreachable on a phone
- **`flex-wrap: wrap-reverse` reverses the cross axis** — `align-items: flex-end`
  then means visually *top*
- **an inline shorthand beats a stylesheet longhand** — `style="border-radius:X"`
  silently disables every `border-*-radius` rule; pass such values as custom
  properties and let the cascade work
- **pointer capture belongs to something that survives** — implicit touch
  capture lands on the pointerdown target; if a list destroys it, pointerup is
  delivered to a node that no longer exists
- **a loop must stop where the element unmounts** — `onDestroy` belongs to the
  component, not to an `{#if}` block, so a canvas can be nulled while its rAF is
  still scheduled
- **every smoothstep ascends** — `smoothstep(e0, e1, x)` is undefined for
  e0 >= e1; it works by accident until the edges collapse in float32, then 0/0
  floods the screen
- **exposure is a single gain** — four independent gain paths had accumulated,
  each added to patch a symptom of the one before

## Log

| date | Δ | count | what and why |
|---|---|---|---|
| 2026-08-09 | +91 | 91 | Baseline recorded at the point the manifest guard was introduced. |
| 2026-08-09 | +3 | 91 | `manifest.test.js` — the inventory guard itself. |
| 2026-08-09 | +3 | 94 | `markers survive a pan into a neighbouring layer` — the marker prefix test was keyed to the centre board cell, so panning across a boundary hid a marker that was still on screen. Guards the shallower prefix match, the board-delta in every offset, and the offset arithmetic against a hand-worked case. |
| 2026-08-09 | +3 | 97 | `being inside the selection` — the exact-prefix rule (no sibling relaxation, since a neighbouring cell is not inside), the full-view green wash, and the compass's three states. |
| 2026-08-09 | +1 ~2 | 224 | A row's minimap is now the layer INSIDE its cell rather than the layer around it, so the picture and the `state` line describe the same object — the metacell. The marker on it is where the next row sits; the last row has no minimap, naming a plain cell with no level below it. The row showing the current layer (second to last) starts open. |
| 2026-08-09 | +1 | 223 | Descending entered the wrong cell. `centreX = board.x + fineX / P`, so `board` indexes the current board and `fine` indexes the child inside it — but the crossing pushed `fine`, opening the interior of an unrelated cell. The screen was right up to the boundary (the tiling reads per-cell kinds) and wrong immediately after. Found by making the incremental descent and a rebuild from the address disagree. |
| 2026-08-09 | +1 ~1 | 222 | The board stack was frozen at the moment of descent while the address kept moving, so once a stored digit's clock carried, the board on screen was the interior of a state that cell no longer had — the map and the minimap disagreed because the minimap was right. `rebuildBoards` re-derives from the shallowest changed level, shared with the paste path. |
| 2026-08-09 | ~5 | 221 | Level records were borrowing the renderer's buffers, which hold generation `q` and `q + step` — step is 2 at 20 gen/s and 512 when flying — so `now` was some nearby generation and `next` a whole step later, and the same cell read differently from different row positions. The shortcut is deleted; `levelInfo` always advances to the generation asked for, and the caller throttles to 4 Hz. Two guards that asserted the shortcut were replaced with ones asserting the answer does not depend on what the renderer happens to hold. |
| 2026-08-09 | +3 ~5 | 221 | MDI icon paths vendored into `icons.js` with an `Icon` component. Slider track drawn instead of a native range input — the input claimed touch slop past its box and acted on the first pointerdown, so a hold could never become a drag; the track now uses the pill's own hold-vs-swipe rule. Corners square per SIDE, so a box the width of its pill squares both. |
| 2026-08-09 | +2 ~1 | 218 | Duplicate `{#each}` key: `it.id \|\| it.t` gave every anchor the key "action", which only collided once a pill had more than one — the menu has three. Keys now fall back to position, and a guard checks no pill declares two elements that would key the same. |
| 2026-08-09 | ~10 | 216 | Help, options and engine merged into one menu pill (three actions, mutually exclusive sections). `format.js` gathers the level label, state pair and time span, each of which had four, three and two copies. `Breadcrumbs` deleted — unreferenced since the level list replaced it — and every CSS rule Svelte reports as unused stripped. |
| 2026-08-09 | +4 -2 ~20 | 216 | UI refactor. Each pill is its own component under `src/lib/pills/`, `PillBar` owns the corners, and the sidebar is gone — its last content became an engine pill. REMOVED `the panel is a stack that walks up the address one step per section` and `state sits on the things that have one: cell and metacell`: both described sidebar sections that no longer exist. `SRC`/`ZOOM` in the guards now span Zoom plus every pill component, with a new test asserting the pill directory is actually found, or that concatenation could silently shrink back to one file. Also fixed the decimal point, which had zero HEIGHT as well as zero width and was clipped away. |
| 2026-08-09 | +3 ~4 | 214 | Decimal point costs no column — drawn on the seam between digits, so `00` and `0.0` are the same width. Details heading moved to the top; the chooser only appears when something is in it. Added a guard that every class the view uses has a rule, after a hand-edited style block silently lost `.pathbox`. |
| 2026-08-09 | +2 ~6 | 211 | Selection overlay became a pill anchored by the compass. Odometer labels unified — the prefix letter is now a COLUMN of the reel rather than a span beside it, so it shares the digits' box and baseline; the decimal point is a digit-shaped cell in the digits' colour. |
| 2026-08-09 | ~3 | 209 | Removed the hand-drawn slashed zero — a plain zero reads better than the workaround, and the declarative `slashed-zero` stays for fonts that carry it. Z keeps a leading digit: the sign slot is the first of TWO integer places, so it reads Z0.483 instead of losing its integer place entirely. |
| 2026-08-09 | +2 ~6 | 209 | Reverted the glyph squeeze — it looked broken. Room comes from tight element padding and from the sign slot doubling as the label, so Z is now NARROWER than X. The slashed zero is drawn rather than asked of the font, since `slashed-zero` only applies where the family carries the feature. |
| 2026-08-09 | +3 ~4 | 207 | Condensed odometer metrics: column narrowed to 0.36em with the glyph squeezed to match, slashed zero, and the axis letter distinguished by stroke rather than a gap. X/Y/Z now fit 2-wide tiles at 80% height; ticks came down to 3-wide. |
| 2026-08-09 | ~1 | 204 | `next` and `period` are different quantities and I had collapsed them into one, so both read the same and neither depended on the tick. period is the full radix cycle of the layer, next is one generation of it — at most period/radix. The live row's fraction comes from the caller, since only it has the sub-generation clock. |
| 2026-08-09 | ~2 | 204 | `next` and `period` were the LAYER's, not the cell's — a row names a cell, whose period is one generation of its own layer (1/rate), while radix/rate belongs to the cell one level above. The whole column shifts down a level and the lowest row reads `now`. Minimap clipped. |
| 2026-08-09 | +3 ~2 | 204 | Level rows controlled explicitly instead of by a native `<details>` — the rows re-render every step and each re-render re-applied `open`, so the element and the state argued and the caret stopped responding. Lowest minimap now draws the viewport rectangle with its own diagonals. `strip()` in the guards now removes MARKUP comments too. |
| 2026-08-09 | +4 ~2 | 201 | Level rows: dropped at/step/holds/within (they restated the event beside them), added `next` and `period` in one human unit, and a live minimap per open row. Pills gained persistent vs ephemeral details, with two open boxes splitting the height. |
| 2026-08-09 | +2 ~1 | 197 | Level rows update live. The two deepest read the boards the map has already rendered rather than advancing to them again — 39ms an update became 0.03ms. One test bounds the cost, the other proves the shortcut and the full walk agree, since a fast wrong answer is the failure mode here. |
| 2026-08-09 | +7 ~1 | 195 | Location details rebuilt as a list of level-switch events, each expandable to one combined reading (a cell IS its layer seen from the other side). `Seam.levelInfo` reads a 5x5 window per level rather than a board, so the surroundings of a deep chain cost two hashlife advances each. |
| 2026-08-09 | +2 ~1 | 188 | X/Y/Z odometer elements with letter prefixes and a signed leading place; slider label row given a real share of its tile. A range input claims touch slop past its own box, so a thin label row meant every press landed on the track — the value moved and no drag ever armed. |
| 2026-08-09 | +10 | 186 | Location pill and the path modal. The breadcrumb format `0:(1024,1024,0),(23,42,123)` is now the canonical serialisation, used by the breadcrumb and the modal alike. Guards the round trip, the tolerance of half-typed input, that the root label carries invented ancestry, and that applying a pasted address rebuilds the board stack with bounded work. |
| 2026-08-09 | +2 ~2 | 176 | `flex-wrap: wrap-reverse` reverses the cross axis, so `align-items: flex-end` hung every pill from the top of its line and dragged neighbours upward; corners square only when the pill is flush with them, now that the box reaches past it; caret drawn as an SVG chevron. |
| 2026-08-09 | +4 ~5 | 174 | Pill layout turned into CSS custom properties. The corner-squaring rules had never applied: an inline `border-radius` shorthand beats any stylesheet longhand, and the old guard passed because it checked the CSS existed rather than that it won. Also: columns snap to the widest tile so the box is its own convex hull, the box reaches the screen edge while staying on its pill, and an open pill grows toward its box. |
| 2026-08-09 | +4 ~1 | 170 | Details box opens toward the screen (alignment measured, not declared); readouts keep their label when the value is a node; the slider track stops propagation so a hold does not move it; tick flash on the .9 -> .0 crossing. |
| 2026-08-09 | +2 ~12 | 166 | Pill template rewritten around ONE element face shared by the row and the grid; slider became a two-row element kind; drop-on-map returns an element to its declared place; corner bars let several pills share a corner and wrap; options moved out of the sidebar into a gear pill. Twelve guards reworded for the rewrite. One had doubled backslashes from an earlier escaping slip and was matching a literal backslash — replaced wholesale rather than patched. |
| 2026-08-09 | +3 ~2 | 164 | Hold-to-drag replaces arrange mode; pointer capture moved to the wrapper (implicit touch capture on a tile the {#each} destroys was swallowing pointerup, leaving the ghost in the air); connecting corners squared individually; details titled by the pill. |
| 2026-08-09 | ~8 | 161 | Drag moved to window listeners (a tile crossing zones is destroyed by the {#each}, dropping pointer capture); reset/reseed/speed became tiles; radii and greyed leading zeros. `pill.test.js` now strips comments from every source it reads — a comment describing a bug had matched the pattern it warned about, three times. |
| 2026-08-09 | +7 ~4 | 161 | Drag-to-arrange (hand-rolled on Pointer Events after investigating the libraries) and two odometer fixes: fixed tile width with stacked reels, and a fixed-duration roll. Guards that no HTML5 DnD path creeps in, that the arrangement is only `shown` + `order`, and that the roll is not tied to the value's fraction. |
| 2026-08-09 | +2 ~2 | 154 | Elements become tiles with a width in square units; the details box becomes a CSS Grid. One guard pins the tile model, the other pins the dependency list — which doubles as the gate on adding a drag library. |
| 2026-08-09 | +5 ~4 | 152 | Runtime-configurable pills (anchors permanent, id+name items toggled from a generated chooser), a general one-row `Slider`, and the boot-screen unmount crash. Reworded four guards for the slider moving into its own component and items gaining ids. |
| 2026-08-09 | +8 | 147 | Odometer generalised (size, digit counts, leading-zero blanking with a fade-in, mechanical face) and the loading screen. Guards the fixed-width block, the 5+3 / 2+3 configuration, and that the boot screen fades AND unmounts rather than lingering with its loop running. |
| 2026-08-09 | +6 -2 ~4 | 139 | Play pill. Added odometer tests (continuous place positions, sigmoidal roll, always-a-readable-place, reel replacement on level change) and the pill's `node` element kind. REMOVED `the instrument is a separate reusable component` and `reseed picks a new glider and is offered by the instrument` — Instrument.svelte is deleted, superseded by the pill; its reusability guard is covered by the equivalent pill test. Reworded four guards for controls that moved out of the sidebar. |
| 2026-08-09 | +9 | 135 | `pill.test.js` — the general pill widget (data-driven elements, pill does not move on open, squares only the shared edge, containment-based outside click) and the help system as a caret-only configuration of it. Also guards that the old modal and sidebar button are gone rather than hidden. |
| 2026-08-09 | +24 | 126 | Introduction feature. `life-mini` (blinker period 2, glider (1,1)/4, glider returns on an NxN torus after 4N), `markdown` (subset, forgiving), `intro` (content coherence). The content tests earned themselves immediately: the Stability page's still lifes were spaced one column apart and interacted, so they were not still. |
| 2026-08-09 | +2 ~1 | 102 | `the selection shade is written once` — the frame and the wash shade the same cell with two different literals, so intensity stepped 2.4x at the level boundary. Guards SEL_INK/SEL_FILL and the absence of the old greens. One earlier attempt at this guard scanned for green-ish literals and caught the foreground colour; replaced with an exact check. |
| 2026-08-09 | +2 ~1 | 100 | `smoothstep edges` — descending smoothstep is undefined in GLSL and collapsed at large H, flooding the view with green two levels inside a selection. Guards that no smoothstep descends and that the border band is a distance. Reworded the crosshair assertions for the ascending forms. |
| 2026-08-09 | +1 ~2 | 98 | Inside the selection now reuses `markFrame` at the selected cell's own extent instead of an ad-hoc wash. Added `the extent and centre offset are the ones the geometry demands`; reworded `washes the whole view…` → `reuses the marker at the selected cell's own extent`, and the frame count 4 → 5. |
| 2026-08-09 | ~1 | 94 | Reworded, not removed: `scales offset and size by the radix…` now expects the fine offset to include `bd.x * P`. Superseded by the neighbour fix. |

<!-- Newest entries at the bottom. Record removals with what replaced them. -->

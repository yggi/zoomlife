# quine tower

An infinitely zoomable Game of Life. Every cell of the board is itself a full
Game of Life board, forever, in both directions — and not by cheating. The
cells really are OTCA metapixels, each one 2048×2048 ordinary Life cells with a
period of 35 328 generations, so zooming in one level means descending into real
Life that really computes the cell you were just looking at.

The zoom target (`zoom.html`) is the live one. Everything else in this tree is
the harness that got it there.

    npm install
    npm test                                      # 224 tests, ~13 s
    npm run dev                                   # dev server, open /zoom.html
    npm run build:zoom                            # -> dist-zoom/zoom.html

`dist-zoom/zoom.html` is a single self-contained file, about 395 KB (107 KB
gzipped), with no external requests. Open it from disk, serve it, mail it —
it runs anywhere, because the zoom target runs on the main thread and needs no
worker, no `SharedArrayBuffer` and no cross-origin isolation.

## The idea

A metapixel is a fixed point of a *renormalization*, not of Life itself: run
Life for 35 328 generations, coarse-grain each 2048×2048 block down to the one
bit its metapixel is signalling, and you get Life again, one level up. The
OTCA metapixel is the fixed point this project is built around.

So an address in this universe is not a pair of numbers. It is a chain of
events, one per level you have descended, written in the canonical breadcrumb
form:

    0:(1024,1024,0),(23,42,123)

Level 0, at cell (1024, 1024) of that board at generation 0, then into that
cell's own board at (23, 42) at generation 123. Space is base 2048 and time is
base 35 328 — adic coordinates, with no top and no bottom. `src/lib/address.js`
is the one structure that holds this; `PathModal` lets you paste one in and
watch the map fly there.

## Layout

    zoom.html  src/zoom-main.js  src/Zoom.svelte      the zoom target
    index.html src/main.js       src/App.svelte       the original worker harness
    mini.html  src/mini.js                            a bare spawn probe, no UI

### Engine

| file | what it is |
|---|---|
| `lib/hashlife-ta.js` | hashlife with nodes in typed arrays — 64 B/node against ~323 B for the object version |
| `lib/engine.js` | the compute core; imports **no** data |
| `lib/otca-data.js` | both metapixel states as RLE (161 KB ON, 69 KB OFF) |
| `lib/blocks.js` | RLE → the two aligned 2048-blocks, chunked so no task runs long |
| `lib/shell.js` | the data-owning side; hands blocks to the engine by transfer |
| `lib/constants.js` | exists so the UI can read `FRAMES_PER_PERIOD` without pulling in 230 KB |
| `lib/seam.js` | the two sides of one zoom seam — the heart of the zoom target |
| `lib/address.js` | events, breadcrumbs, descent and ascent |

The structural claim `seam.js` exists to demonstrate: **there is no separate
state field.** A cell of the level-(l+1) board *is* a level-l metacell, and its
value is read out of that metacell's own interior. Nothing is stored twice,
which is why the tower can be infinite.

### UI

Svelte 5 with runes. The screen is the map plus four *pills* floating in the
corners — no sidebar, no panels.

| file | what it is |
|---|---|
| `lib/Pill.svelte` | the general widget: a row of elements separated by hairlines, with details that hang off it. Elements are actions, readouts, nodes, sliders and carets, each a whole number of 34 px units wide, drag-and-drop rearrangeable between the row and the details grid |
| `lib/PillBar.svelte` | one corner of the screen; pills wrap when a row runs out of width |
| `lib/pills/PlayPill.svelte` | the clock — transport, the tick reel, the rate |
| `lib/pills/LocationPill.svelte` | X/Y/Z odometers and the chain of events that got you here |
| `lib/pills/SelectionPill.svelte` | what is selected, anchored by the compass that points at it |
| `lib/pills/MenuPill.svelte` | everything you consult rather than watch: introduction, rendering, engine |
| `lib/Odometer.svelte` | rolling digits, sigmoidal, used for ticks, rates and zoom alike |
| `lib/Levels.svelte` | the address as an expandable list of level-switch events, each with a live minimap |
| `lib/Slider.svelte`, `lib/Icon.svelte`, `lib/icons.js` | a drawn track (not a native range, so hold-to-drag can be told from a swipe) and 13 vendored MDI paths |
| `lib/Loading.svelte` | a soup running under the *simple* engine, with a spinner, fading out when the real one is ready |

### Introduction

Nine markdown pages in `src/intro/`, rendered by `lib/markdown.js` — a small
subset that produces a **token tree, not an HTML string**, so nothing has to be
escaped and a ```` ```life ```` fence becomes a real running component rather
than a code block. Those widgets run `lib/life-mini.js`, an ordinary
generation-by-generation Life, deliberately *not* hashlife: the point of the
pages is to show the rules working.

### Rendering

WebGL2. The map is drawn by a shader that fades child structure in between
`detailIn` and `detailFull` screen pixels per cell, so a descent is continuous
rather than a cut. `pickStep` chooses the generations-per-frame adaptively.

## Build targets

The `index.html` harness exists because getting a worker to start inside an
opaque-origin WebView turned out to be the hard part of shipping one file.
`NOTES.md` is the measurement log from that phase — device numbers, the
warm-up ladder, why the spawn strategy has to be a build-time alias and not a
runtime branch.

| command | output | worker |
|---|---|---|
| `npm run build:zoom` | `dist-zoom/zoom.html`, one file | none needed |
| `npm run build` | `dist/`, several files | real module worker |
| `npm run build:auto` | `dist-auto/index.html`, one file | classic blob worker, main-thread fallback |
| `npm run build:sf` | `dist-sf/`, one file | inlined classic worker |
| `npm run build:mt` | `dist-mt/`, one file | none |
| `npm run probe:inline` | `mini.html` | spawn probe only |

## Tests

    npm test                  # 224 tests in 8 files
    npm run test:manifest     # regenerate test/manifest.json after a change

Two conventions hold this together and are worth keeping.

**The manifest.** `test/manifest.json` is a flat sorted list of every test name
in the suite, and `test/manifest.test.js` fails if a recorded test has vanished
or an unrecorded one has appeared. Deleting a test is then a deliberate act:
you regenerate the manifest *and* log what you removed, and why, in `TESTS.md`.
`TESTS.md` is the log of every addition and removal, and it is the file to read
before changing a test.

**Differential checking.** The project's main verification technique: derive
the same quantity two independent ways and require the answers to agree.
Border agreement between adjacent tiles, `blit` against `getCell`, incremental
descent against a full address rebuild — the bug that most needed finding
(descending into the wrong cell across a level boundary) was found exactly this
way, as 92 982 against 92 996.

## Dependencies

Five, all build-time: `svelte`, `vite`, `@sveltejs/vite-plugin-svelte`,
`vite-plugin-singlefile`, `vitest`. **Zero runtime dependencies**, and
`test/pill.test.js` asserts that exact list — the drag-and-drop, the grid, the
icons and the slider are all hand-rolled on purpose, after checking that the
Svelte 5 libraries on offer would have cost more than they saved. If you add a
package, that test fails until you decide to change it, which is the point.

(The five are listed under `dependencies` rather than `devDependencies`
because that is where the guard reads them. Moving them means editing the guard
deliberately and logging it in `TESTS.md`.)

Icons are Material Design Icons path data, vendored into `lib/icons.js` rather
than depended on, Apache-2.0, attributed in the file.

## Known rough edges

- Five Svelte compiler advisories on build, all intentional: four `bind:this`
  targets that are deliberately not `$state`, and `LifeWidget` reading its
  props once at mount. No unused CSS selectors.
- `src/App.svelte` and the worker harness predate the pill UI and still carry
  the old button-panel layout. They are kept for the spawn measurements, not
  as a second front end.
- The comment at the top of `vite.zoom.config.js` says the seam demo is static.
  It was, before the play loop; the config itself is still right.

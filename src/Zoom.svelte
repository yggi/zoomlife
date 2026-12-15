<script>
  import { Seam, pickStep, CHILD_KINDS, PERIOD } from './lib/seam.js';
  import { Address } from './lib/address.js';
  import { cacheSize } from './lib/hashlife-ta.js';
  import Pill from './lib/Pill.svelte';
  import Odometer from './lib/Odometer.svelte';
  import Loading from './lib/Loading.svelte';
  import PathModal from './lib/PathModal.svelte';
  import Levels from './lib/Levels.svelte';
  import PillBar from './lib/PillBar.svelte';
  import { levelLabel, kindPair, statePair } from './lib/format.js';
  import PlayPill from './lib/pills/PlayPill.svelte';
  import MenuPill from './lib/pills/MenuPill.svelte';
  import LocationPill from './lib/pills/LocationPill.svelte';
  import SelectionPill from './lib/pills/SelectionPill.svelte';

  const P = 2048;                       // spatial radix; one seam is 2048x

  let canvas, gl, prog, tex = {}, uni = {};
  let seam = null, info = $state(null), log = $state([]), busy = $state(true);
  let S = 2048;

  // Your settings, measured rather than guessed at.
  const DEFAULTS = {
    zoom: Math.log(40) / Math.log(2048),  // x40
    centreX: 356.5, centreY: 1981.5,
    target: 1.00, soft: 0.20,
    // Where the child structure fades in and the parent fill fades out, in
    // screen pixels per level -1 cell.
    detailIn: 2, detailFull: 10,
    speed: 0.010,                         // base: % screen/s
    speedMul: 1,                          // live multiplier on the instrument
    selSize: 30,                          // minimum selection edge, screen px
    boost: 5.0,                           // reads natural at every scale
    parentGen: 12, playing: true,
  };
  let playOpen = $state(false);
  let lastDepth = 0, odoDir = $state(1);
  // Which optional elements the play pill surfaces. Play/pause is the anchor
  // and is not in here; the ticks are the only default.
  let playShow = $state({ ticks: true, rate: false, speed: false,
                          reset: false, reseed: false });
  let playOrder = $state(['ticks', 'rate', 'speed', 'reset', 'reseed']);
  let locOpen = $state(false);
  let locShow = $state({ x: true, y: true, z: true });
  let locOrder = $state(['x', 'y', 'z']);
  let selOpen = $state(false);
  let selShow = $state({ dist: true, clear: true });
  let selOrder = $state(['dist', 'clear']);

  /**
   * The per-level records, computed only while the details are open. Each is a
   * pair of hashlife advances and a 5x5 blit, so a deep chain costs little —
   * but there is no reason to pay it while the list is closed.
   */
  $effect(() => { chain; uptime = (Date.now() - started) / 1000; });

  // Both persistent boxes open at once: split the height rather than let one
  // hide the other.
  const boxH = $derived(playOpen && locOpen ? 'calc(50vh - 30px)' : 'calc(78vh - 30px)');

  /**
   * What the screen covers, as a fraction of the layer it is in. The lowest
   * minimap draws this rather than a point, so the marker says how much you are
   * looking at as well as where.
   */
  const viewport = $derived.by(() => {
    const across = Math.pow(P, 1 - zoom);          // level -1 cells across the short axis
    return { w: (across * aspX) / P, h: (across * aspY) / P,
             x: centreX % 1, y: centreY % 1 };
  });

  let levelRows = $state([]);
  let levelOpen = $state([]);
  let levelMinis = $state({});
  let levelAt = 0, levelTimer = 0;
  const LEVEL_MS = 250;

  /**
   * Reading a level honestly costs 30-60ms, because it means advancing hashlife
   * to that exact generation rather than borrowing the renderer's buffers. So
   * this runs on a throttle rather than every frame: four times a second is
   * live enough for a 5x5 and a thumbnail, and it is RIGHT, which borrowing the
   * buffers was not.
   */
  function readLevels() {
    levelAt = performance.now();
    if (!locOpen || !seam || !seam.parentRoot || chain.length < 2) { levelRows = []; return; }
    const live = chain[chain.length - 1];
    const rows = seam.levelInfo(chain.slice(0, -1), { x: live.x, y: live.y, t: live.t });
    // The row showing the CURRENT layer is the second to last: its cell is the
    // one we are inside. The last row names a plain cell with nothing below it.
    if (levelOpen.length !== rows.length)
      levelOpen = rows.map((_, i) => i === Math.max(0, rows.length - 2));
    const m = {};
    for (let i = 0; i < rows.length - 1; i++)
      // rows[i + 1] lives in the layer INSIDE rows[i]'s cell — that is the
      // picture belonging to this row, and the one its state describes.
      if (levelOpen[i]) m[i] = { px: seam.miniOf(rows[i + 1], 64), size: 64 };
    levelMinis = m;
    levelRows = rows;
  }

  $effect(() => {
    chain; locOpen; levelOpen;                       // what should trigger a re-read
    if (!locOpen) { levelRows = []; return; }
    const due = LEVEL_MS - (performance.now() - levelAt);
    if (due > 0) {
      if (!levelTimer) levelTimer = setTimeout(() => { levelTimer = 0; readLevels(); }, due);
      return;
    }
    readLevels();
  });
  $effect(() => () => clearTimeout(levelTimer));
  let pathOpen = $state(false);
  let wasPlaying = false;
  let menuOpen = $state(false);
  const started = Date.now();
  let uptime = $state(0);

  // `zoom` is the position WITHIN the current level, always in [0,1). Crossing
  // either end re-anchors: the board is swapped and the coordinates rebase, so
  // nothing ever grows. Unlimited zoom is bookkeeping, not bigger numbers.
  let zoom = $state(DEFAULTS.zoom);
  // ONE structure for where and when. centreX/centreY/parentGen/depth are
  // mirrors of it, kept as $state so the existing reactive code is unchanged;
  // the address is the authority and every navigation mutates it.
  let addr = new Address([{ x: Math.floor(DEFAULTS.centreX), y: Math.floor(DEFAULTS.centreY),
                            t: DEFAULTS.parentGen }],
                         (DEFAULTS.centreX % 1) * P, (DEFAULTS.centreY % 1) * P, 0);
  let depth = $state(addr.depth);

  /**
   * Stand at an address given from outside: rebuild the board stack by walking
   * down from the root, re-deriving each board from the cell above it. That walk
   * is the price of random access — incremental navigation never pays it.
   */
  /**
   * Re-derive the board stack from level `k` down.
   *
   * A board is canonical(kind of the cell above it), and that kind is read at
   * the cell's OWN generation — which keeps moving. The stack was fixed at the
   * moment of descent and never revisited, so once a stored digit's clock
   * carried, the cell above changed state and the board on screen became the
   * interior of a state that cell no longer had. The address is the truth; this
   * makes the cache agree with it again.
   */
  function rebuildBoards(k = 0) {
    while (seam.depth > k) seam.popBoard();
    for (let i = k; i < addr.digits.length - 1; i++) {
      const here = addr.digits[i], below = addr.digits[i + 1];
      seam.setParentGen(here.t + below.t / T, 1);
      seam.pushBoard(here.x, here.y);
    }
    depth = seam.depth;
  }

  /**
   * Notice when a stored event has moved on and rebuild from there. Only the
   * shallowest change matters, and carries are rare — a digit ticks once per
   * full period of the level below it — so this almost never does any work.
   */
  let digitSig = null;
  function syncBoards() {
    const now = addr.digits.map((d) => `${d.x},${d.y},${d.t}`);
    if (digitSig === null) { digitSig = now; return; }
    let k = 0;
    while (k < now.length && k < digitSig.length && now[k] === digitSig[k]) k++;
    const same = k >= now.length && now.length === digitSig.length;
    digitSig = now;
    if (!same) rebuildBoards(Math.min(k, Math.max(0, now.length - 1)));
  }

  function applyPath(text) {
    const r = Address.fromPath(text);
    if (!r || r.address.digits.length > 14) return false;
    addr = r.address;
    zoom = r.zoom;
    invented = Math.max(0, -r.rootLevel);      // the label carries the ancestry
    syncAddr();
    digitSig = addr.digits.map((d) => `${d.x},${d.y},${d.t}`);
    rebuildBoards(0);
    sel = null;
    syncBoard();
    info = { ...info, ...seam.lock(centreX, centreY) };
    refreshInfo();
    return true;
  }

  function openPath() {
    wasPlaying = playing; playing = false; pathOpen = true;
  }
  function closePath() { pathOpen = false; playing = wasPlaying; }

  /** Publish the address into the reactive mirrors the view reads. */
  function syncAddr() {
    // Before publishing anything: if a stored event has moved on, the board
    // stack is describing a state that cell no longer has.
    syncBoards();
    centreX = addr.centreX; centreY = addr.centreY;
    parentGen = addr.boardGen; depth = addr.depth;
    // The breadcrumb's last entry is the fractional remainder read as an event:
    // the cell at the viewport centre and the current local step.
    if (addr.depth !== lastDepth) { odoDir = addr.depth > lastDepth ? 1 : -1; lastDepth = addr.depth; }
    chain = [...addr.digits.map((d) => ({ ...d })),
             { x: Math.floor(addr.fineX), y: Math.floor(addr.fineY), t: Math.floor(addr.fineT) }];
    maxDepth = Math.max(maxDepth, addr.depth);
  }

  /** Point the address at a fresh position, discarding any descent below. */
  function setPosition(bx, by, gen = addr.boardGen) {
    addr.digits[addr.digits.length - 1] = { x: Math.floor(bx), y: Math.floor(by), t: Math.floor(gen) };
    addr.fineX = (bx - Math.floor(bx)) * P;
    addr.fineY = (by - Math.floor(by)) * P;
    addr.fineT = (gen - Math.floor(gen)) * T;
    syncAddr();
  }
  let target = $state(DEFAULTS.target); // where the visible MEAN should sit
  let soft = $state(DEFAULTS.soft);     // blend toward a one-level-softer sample
  // ONE clock. parentGen is in parent generations; the child's phase is exactly
  // its fractional part, because one parent generation IS one child period.
  let parentGen = $state(addr.boardGen);
  let playing = $state(DEFAULTS.playing);
  let speed = $state(DEFAULTS.speed);   // screen widths per second of the visible layer
  let boost = $state(DEFAULTS.boost);   // mid-zoom multiplier; 1 at both ends
  let speedMul = $state(DEFAULTS.speedMul);
  let selSize = $state(DEFAULTS.selSize);
  let tp = 0, tc = 0, tileAmt = 0, tile2Amt = 0;
  let aspX = $state(1), aspY = $state(1);
  let dens1 = 66190 / (2048 * 2048), dens2 = 23907 / (2048 * 2048);
  // Nothing is selected until you long-press. The old always-on marker was
  // re-anchored to the view centre on every rebase with markX = centreX * S,
  // which is a level -1 FLOAT rather than an integer cell index — so the frame
  // straddled the grid by the fractional part. A selection is a cell, so it is
  // stored as integers and simply dropped when the board it belongs to changes.
  // The selection is an ADDRESS, not a cell index. Its last digit is the
  // selected cell, so it survives descending, ascending and stepping onto a
  // sibling — the three things that used to discard it.
  let sel = $state(null);
  let selChain = $state([]);        // reactive mirror, same reason as `chain`
  const MIN_SELECT_PX = 24;         // below this a cell is too small to aim at
  let detailIn = $state(DEFAULTS.detailIn);
  let detailFull = $state(DEFAULTS.detailFull);
  // TWO kinds, and they are not the same. `layerKind` is the kind of the
  // METACELL — the board cell you are inside — and it chooses the layer you see.
  // `boardKind` is what the BOARD itself is, i.e. the metalayer's identity.
  // Reading one where the other belongs reports the wrong level.
  let boardKind = $state('onon');
  let layerKind = $state('onon');
  let maxDepth = $state(0);
  let invented = $state(0);            // ancestors constructed above the original root
  let centreX = $state(addr.centreX), centreY = $state(addr.centreY);
  // The marker sits on a LEVEL -1 cell — the thing you can actually see and tap.
  // Held in level -1 cell units so it keeps precision near the board origin.
  let renderMs = $state(0);
  let childPhase = $state(0);

  const cellsAcross = $derived(Math.pow(P, 1 - zoom));

  const say = (s) => { log = [...log, s]; };

  const VERT = `#version 300 es
  const vec2 Q[3] = vec2[3](vec2(-1.,-1.), vec2(3.,-1.), vec2(-1.,3.));
  out vec2 vUv;
  // Texture row 0 uploads at t=0, which lands at the BOTTOM of the viewport.
  // Flip here so array row 0 is at the top and screen coords agree with cell
  // coords — otherwise tap targeting is mirrored about mid-height.
  void main(){ vec2 q = Q[gl_VertexID];
               vUv = vec2(q.x*0.5+0.5, 0.5-q.y*0.5);
               gl_Position = vec4(q,0.,1.); }`;

  // Rebuilt from constraints rather than patched.
  //
  // C1  Mip averaging preserves the mean, so a region's ENERGY is invariant
  //     under zoom. Anything additive injects energy and breaks that — which is
  //     why the old bloom read as gain rather than glow, and why on a magnified
  //     parent (where every tap clamped to LOD 0) it was literally a second
  //     copy of the sharp field.
  //
  // C2  Brightness can therefore only change through the TONE CURVE. Zooming
  //     into an ON cell takes the screen mean from 1.0 (a flat cell) to 1.58%
  //     (its interior), and the SAME 63x drop happens inside the child as it
  //     goes from minified to 1:1, with no seam involved. So no per-level
  //     constant can hold brightness; the normalisation must track the mean of
  //     what is actually on screen.
  //
  // C3  That mean costs one texture sample: a mip texel spanning the visible
  //     region IS that region's average. Exposure is derived, not tuned.
  //
  // C4  Tone must not clip, or the mean is destroyed again at the top end.
  //     Reinhard has an infinite shoulder — nothing reaches pure white, so an ON
  //     cell keeps internal structure and an OFF cell is never pure black.
  //
  // Falling out of this: no bloom anywhere. A magnified parent gets no glow
  // because a screen-scale blur is sub-texel there. A minified child spreads its
  // sparse cells through mip averaging alone, which is energy-preserving.
  // EVERY visible cell opens into its own child, not just the tapped one.
  //
  // Affordable because an ON metacell's interior differs from its parent's by 14
  // cells out of 4 194 304 — the interior is set by the cell's own state, and
  // neighbours only add signal traffic. So four canonical interiors suffice,
  // indexed by what the cell does between this generation and the next:
  // OFF->OFF, OFF->ON, ON->OFF, ON->ON. The two transitional ones are what make
  // a switching cell show its display grid building up or running out.
  //
  // This removes the handoff entirely. There is no crossfade between a parent
  // and one designated child any more; cells simply grow until their interiors
  // are resolvable, and uTile ramps them in by cell size. The seam stops being
  // an event.
  const FRAG = `#version 300 es
  precision highp float;
  uniform sampler2D uP0, uP1;             // the board, at gen q and q+step
  uniform sampler2D uA0, uA1, uA2, uA3;   // level -1 boards at g1,   by kind
  uniform sampler2D uB0, uB1, uB2, uB3;   // level -1 boards at g1+dt, by kind
  uniform sampler2D uG0, uG1, uG2, uG3;   // level -2 boards, by kind
  uniform vec2  uAspect, uBoardCell, uCentreJ, uCentreFrac;
  uniform vec2  uMarkOfs, uTraceOfs, uShadowOfs, uTraceFineOfs, uInsideOfs;
  uniform float uSpanFine, uTc, uTile2, uSoft, uMark, uTrace, uShadow, uCellPx,
                uTime, uExposure, uSelSize, uTraceFine, uFineIsSel, uInside,
                uInsideScale, uInsideCellPx;

  /**
   * One frame routine, two call sites. The selection and its shadow differ only
   * in colour and weight — drawing them with separate code is how they drift
   * apart.
   */
  vec3 markFrame(vec3 col, vec2 rel, vec3 ink, float amt, float fillAmt, float pulse,
                 float cellPx) {
    vec2  p = (rel - 0.5) * cellPx;
    vec2  q = abs(p);
    float h = cellPx * 0.5;                       // the cell's true half-size
    float H = max(h, uSelSize * 0.5);             // ...and the frame's minimum
    float chb = max(q.x, q.y);
    float wide = 2.5 + 1.5 * pulse;               // heavier border

    // ALL smoothsteps ascend. Written descending they are UNDEFINED in GLSL:
    // drivers compute (x-e0)/(e1-e0) and it happens to work with a negative
    // denominator, right up until the two edges collapse in float32. Inside a
    // selection two levels down the cell spans 4.19e6 layer cells, so H reaches
    // 1e7+, ulp exceeds "wide", e0 == e1, and 0/0 floods the screen. Measuring
    // distance FROM the border keeps every edge pair ordered and far apart.
    float dEdge = abs(chb - H);                   // px from the border
    float frame = 1.0 - smoothstep(wide, wide + 1.5, dEdge);
    float glow  = (1.0 - smoothstep(0.0, wide + 14.0, dEdge)) * 0.32;

    // crosshair reaches PAST the box, so a small cell still reads at a glance
    float reach = H * 2.2 + 10.0;
    float tiny = 1.0 - smoothstep(uSelSize * 0.2, uSelSize * 0.6, h);
    float arm = max((1.0 - smoothstep(0.6, 2.6, q.x)) * step(q.y, reach),
                    (1.0 - smoothstep(0.6, 2.6, q.y)) * step(q.x, reach));
    float tick = tiny * arm;

    float fill = step(q.x, h) * step(q.y, h);
    col = mix(col, ink, clamp(fill * fillAmt, 0.0, 1.0) * amt);
    return mix(col, ink, clamp(glow + tick * 0.85 + frame * (0.7 + 0.3 * pulse), 0.0, 1.0) * amt);
  }

  in vec2 vUv;
  out vec4 frag;

  const float RADIX = 2048.0;

  // The selected cell's shade. The frame around it and the wash from inside it
  // are the SAME shading of the SAME cell, so the amount is written once —
  // otherwise crossing the level boundary steps the intensity, which it did:
  // 0.18 outside against 0.075 inside, a factor of 2.4.
  const vec3  SEL_INK  = vec3(0.36, 0.96, 0.49);
  const float SEL_FILL = 0.16;

  void main(){
    // COORDINATES ARE REBASED, not absolute.
    //
    // Computing an absolute board UV and then multiplying up loses everything
    // at depth: uCell is ~0.5, whose float32 ulp is 6e-8, while the screen spans
    // 2.4e-7 of the board at full zoom — about four representable values across
    // the whole viewport. Every derived quantity then collapses into blocks, and
    // the resulting lattice is fixed in SCREEN space, which is why the mesh did
    // not move when panning.
    //
    // So work in offsets from the centre, in level -1 cells, and keep the large
    // integer part on the CPU. Exactly the rebasing the engine already uses for
    // unlimited zoom — the shader needed it too.
    vec2 d = (vUv - 0.5) * uSpanFine * uAspect;   // offset in level -1 cells
    vec2 t = uCentreFrac + d;                     // small: full precision kept
    vec2 n = floor(t);
    vec2 uv2 = t - n;                             // sub-cell position, exact

    vec2 jT = uCentreJ + n;                       // level -1 index in the board cell
    vec2 bAdj = floor(jT / RADIX);                // ...which may spill into a neighbour
    vec2 j = jT - bAdj * RADIX;
    vec2 boardCell = uBoardCell + bAdj;
    vec2 uv1 = (j + uv2) / RADIX;                 // UV into the level -1 board
    vec2 c1 = (boardCell + 0.5) / RADIX;          // the board cell's own centre

    float sc = 1.0 + uSoft * 3.0;
    vec2 d2x = dFdx(d) * sc, d2y = dFdy(d) * sc;  // gradients for uv2
    vec2 d1x = d2x / RADIX,  d1y = d2y / RADIX;   // ...and for uv1

    // --- which cell of the board are we in, and what is it doing
    float pv0 = textureLod(uP0, c1, 0.0).r;
    float pv1 = textureLod(uP1, c1, 0.0).r;
    vec4 w1 = vec4((1.0 - pv0) * (1.0 - pv1), (1.0 - pv0) * pv1,
                   pv0 * (1.0 - pv1),         pv0 * pv1);

    // --- STAGE 1: that cell's interior, dissolving across the two generations
    vec4 A = vec4(textureGrad(uA0, uv1, d1x, d1y).r, textureGrad(uA1, uv1, d1x, d1y).r,
                  textureGrad(uA2, uv1, d1x, d1y).r, textureGrad(uA3, uv1, d1x, d1y).r);
    vec4 B = vec4(textureGrad(uB0, uv1, d1x, d1y).r, textureGrad(uB1, uv1, d1x, d1y).r,
                  textureGrad(uB2, uv1, d1x, d1y).r, textureGrad(uB3, uv1, d1x, d1y).r);
    float lvl1 = dot(w1, mix(A, B, uTc));

    // --- STAGE 2: those cells open in turn, selected the SAME way stage 1 is —
    // by the pair (now, next), not by a single state.
    //
    // Selecting by state and crossfading between a static ON and a static OFF
    // interior is what hid the collapse: from outside a switching cell read as
    // a dimmed ON cell, and from inside the crossfade had already finished, so
    // the transitional board was never sampled at all. A and B already
    // carry the two generations, filtered with the right gradients.
    float s2a = clamp(dot(w1, A), 0.0, 1.0);      // this cell now
    float s2b = clamp(dot(w1, B), 0.0, 1.0);      // ...and next
    vec4 w2 = vec4((1.0 - s2a) * (1.0 - s2b), (1.0 - s2a) * s2b,
                   s2a * (1.0 - s2b),         s2a * s2b);
    float lvl2 = dot(w2, vec4(textureGrad(uG0, uv2, d2x, d2y).r,
                              textureGrad(uG1, uv2, d2x, d2y).r,
                              textureGrad(uG2, uv2, d2x, d2y).r,
                              textureGrad(uG3, uv2, d2x, d2y).r));

    float v = mix(lvl1, lvl2, uTile2);

    // --- ONE gain, computed on the CPU from fixed reference densities.
    //
    // There were four independent things moving the denominator: the cell kind
    // under each pixel (a spatial discontinuity across a board-cell edge), the
    // state of the cell under the centre (a 2.77x jump while panning), the
    // period of a transitioning kind (a breathe with the clock), and the zoom
    // ramp. Each had been added to fix a symptom of the one before. None of
    // them belongs per-pixel, and none of them should follow the content — that
    // is what made brightness wander instead of describing the field.
    float x = uExposure * v;
    float L = x / (1.0 + x);              // Reinhard: never clips

    vec3 col = mix(vec3(0.055, 0.065, 0.078), vec3(0.90, 0.95, 0.93), L);

    // --- selection, and its shadow. Offsets are differenced on the CPU in
    // double precision, so both are valid everywhere on screen.
    //
    // The shadow is the selected cell's LOCAL position drawn in whatever layer
    // you are in — the tower is self-similar, so that coordinate means something
    // at every depth. When the selection is genuinely in this layer the real
    // frame is drawn instead, at the same place.
    float pulse = 0.5 + 0.5 * sin(uTime * 2.2);
    // shadow first, then trace, then the selection itself on top
    col = markFrame(col, uShadowOfs + d, vec3(0.95, 0.68, 0.25), uShadow * 0.70, 0.08, 0.45, uCellPx);
    col = markFrame(col, uTraceOfs  + d, vec3(0.42, 0.86, 0.98), uTrace * 0.90, 0.12, pulse, uCellPx);

    // The FINE trace: the sub-cell inside the traced cell where the path
    // continues. Its cell is 1/RADIX of a layer cell, so both its offset and
    // its size scale by RADIX. One level above the selection this marker IS the
    // selection, so it stays green — which is why zooming out no longer loses it.
    col = markFrame(col, uTraceFineOfs + d * RADIX,
                    mix(vec3(0.42, 0.86, 0.98), SEL_INK, uFineIsSel),
                    uTraceFine, 0.20, pulse, uCellPx / RADIX);

    col = markFrame(col, uMarkOfs + d, SEL_INK, uMark, SEL_FILL, pulse, uCellPx);

    // Inside the selection: the SAME marker, drawn at the selected cell's own
    // extent. From within, that cell spans P^(n-m) cells of this layer, so its
    // fill covers the viewport — which is the wash — and its border is still
    // there to be found by panning to the edge. One call does both jobs, so the
    // overlay cannot drift from the frame it is meant to be.
    col = markFrame(col, uInsideOfs + d * uInsideScale, SEL_INK,
                    uInside, SEL_FILL, pulse, uInsideCellPx);

    frag = vec4(col, 1.0);
  }`;




  const KINDS = ['offoff', 'offon', 'onoff', 'onon'];
  // 10 units: board x2, level -1 boards x4 x2 generations, level -2 x2.
  // 14 units: board x2, level -1 x4 x2 generations, level -2 x4.
  const UNIT = { p0: 0, p1: 1, a0: 2, a1: 3, a2: 4, a3: 5, b0: 6, b1: 7, b2: 8, b3: 9,
                 g0: 10, g1: 11, g2: 12, g3: 13 };
  const TEXNAME = Object.keys(UNIT);

  function compile(src, type) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src); gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
    return sh;
  }

  function initGL() {
    // preserveDrawingBuffer plus a continuous rAF loop: drawing only on input
    // leaves the buffer undefined after each composite, and mobile drivers
    // clear it — a flash while dragging and black otherwise.
    gl = canvas.getContext('webgl2',
      { antialias: false, alpha: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL2 unavailable');
    prog = gl.createProgram();
    gl.attachShader(prog, compile(VERT, gl.VERTEX_SHADER));
    gl.attachShader(prog, compile(FRAG, gl.FRAGMENT_SHADER));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    for (const n of ['uP0','uP1','uA0','uA1','uA2','uA3','uB0','uB1','uB2','uB3',
                     'uG0','uG1','uG2','uG3','uAspect','uBoardCell','uCentreJ','uCentreFrac','uMarkOfs',
                     'uSpanFine','uTc','uTile2','uSoft','uMark','uTrace','uShadow',
                     'uTraceOfs','uShadowOfs','uTraceFineOfs','uTraceFine','uFineIsSel',
                     'uInside','uInsideOfs','uInsideScale','uInsideCellPx',
                     'uCellPx','uTime','uExposure','uSelSize'])
      uni[n] = gl.getUniformLocation(prog, n);
    ['uP0','uP1','uA0','uA1','uA2','uA3','uB0','uB1','uB2','uB3','uG0','uG1','uG2','uG3']
      .forEach((n, i) => gl.uniform1i(uni[n], i));
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.bindVertexArray(gl.createVertexArray());
    for (const k of TEXNAME) {
      tex[k] = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex[k]);
      // Children are sampled at fract(cellCoord), so REPEAT keeps bilinear taps
      // correct at cell borders instead of clamping and darkening the seams.
      const wrap = (k === 'p0' || k === 'p1') ? gl.CLAMP_TO_EDGE : gl.REPEAT;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    }
  }

  function upload(which, data, side) {
    gl.activeTexture(gl.TEXTURE0 + UNIT[which]);
    gl.bindTexture(gl.TEXTURE_2D, tex[which]);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, side, side, 0, gl.RED, gl.UNSIGNED_BYTE, data);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  function draw() {
    if (!gl || !info) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, canvas.width, canvas.height);

    const w2 = canvas.width || 1, h2 = canvas.height || 1;
    const shortPx = Math.min(w2, h2);
    const ax = w2 >= h2 ? w2 / h2 : 1, ay = w2 >= h2 ? 1 : h2 / w2;
    // Board is one level above the viewer: span = P^(-u-1).
    const span = Math.pow(P, -zoom - 1);
    const cellPx = shortPx / (span * S * S);     // screen px per LEVEL -1 cell
    // Stage 2 draws the interior of a level -1 cell, so it must wait until that
    // cell is big enough to hold one. Ramping at 2-8 px meant a 24 px cell was
    // already drawing its whole 2048^2 interior minified 85x — every cell a
    // smudge of its own rails, which is the fine mesh.
    // The two ends of the handover, both tunable. Earlier ramps once produced a
    // mesh, but that turned out to be float32 precision loss rather than the
    // ramp — so these can now sit where they actually look right.
    tile2Amt = smooth(detailIn, Math.max(detailIn + 1, detailFull), cellPx);
    tileAmt = 1;                                 // the board is never displayed

    // Split the centre so the shader only ever sees small numbers: the board
    // cell and the level -1 index are exact integers, the fraction is in [0,1),
    // and the marker arrives as an offset differenced in double precision.
    const bcx = Math.floor(centreX), bcy = Math.floor(centreY);
    const fineX = (centreX - bcx) * S, fineY = (centreY - bcy) * S;
    const jx = Math.floor(fineX), jy = Math.floor(fineY);
    gl.uniform2f(uni.uBoardCell, bcx, bcy);
    gl.uniform2f(uni.uCentreJ, jx, jy);
    gl.uniform2f(uni.uCentreFrac, fineX - jx, fineY - jy);
    // Real frame only when the selection is in THIS layer; otherwise its local
    // coordinate is drawn as a shadow, which is meaningful at any depth.
    // Both frames are placed in LAYER-local coordinates: the offset from the
    // view centre to the marked cell, measured in level -1 cells.
    // Each marker is placed in LAYER-local coordinates: the offset from the view
    // centre to its cell, in level -1 cells.
    const sm = selMarks;
    const bd = sm ? sm.bd : { x: 0, y: 0 };
    // Offsets carry the board-cell difference, so a marker in a neighbouring
    // layer is placed correctly instead of vanishing.
    const ofs = (c) => (c
      ? [(centreX % 1) * P - (c.x + bd.x * P), (centreY % 1) * P - (c.y + bd.y * P)]
      : [1e9, 1e9]);
    const [ax2, ay2] = ofs(sm && sm.actual);
    const [tx2, ty2] = ofs(sm && sm.trace);
    const [sx2, sy2] = ofs(sm && sm.shadow);
    gl.uniform2f(uni.uMarkOfs, ax2, ay2);
    gl.uniform2f(uni.uTraceOfs, tx2, ty2);
    gl.uniform2f(uni.uShadowOfs, sx2, sy2);
    gl.uniform1f(uni.uTrace, sm && sm.trace ? 1 : 0);
    gl.uniform1f(uni.uShadow, sm && sm.shadow ? 1 : 0);

    // The fine trace lives in sub-cell units, so its offset scales by P. It
    // fades with tile2Amt: below the detail-in threshold there is no child
    // detail to point at, and the two frames have converged anyway.
    const f = sm && sm.fine;
    const fx = f ? ((centreX % 1) * P - (f.cell.x + bd.x * P + f.sub.x / P)) * P : 1e9;
    const fy = f ? ((centreY % 1) * P - (f.cell.y + bd.y * P + f.sub.y / P)) * P : 1e9;
    gl.uniform2f(uni.uTraceFineOfs, fx, fy);
    gl.uniform1f(uni.uTraceFine, f ? 0.95 * tile2Amt : 0);
    gl.uniform1f(uni.uFineIsSel, f && f.isSel ? 1 : 0);
    // The selected cell, seen from within: extent P^(n-m) of this layer's cells,
    // and the centre's position inside it built from the digits between.
    let iox = 1e9, ioy = 1e9, iScale = 0, iCellPx = 1;
    if (sm && sm.inside) {
      const nn = chain.length - 1, mm = selChain.length - 1;
      let px2 = (centreX % 1) * P, py2 = (centreY % 1) * P;
      for (let i = mm + 1; i <= nn - 1; i++) {
        const w = Math.pow(P, nn - i);
        px2 += chain[i].x * w; py2 += chain[i].y * w;
      }
      const extent = Math.pow(P, nn - mm);
      iox = px2 / extent; ioy = py2 / extent;
      iScale = 1 / extent; iCellPx = extent * cellPx;
    }
    gl.uniform2f(uni.uInsideOfs, iox, ioy);
    gl.uniform1f(uni.uInsideScale, iScale);
    gl.uniform1f(uni.uInsideCellPx, iCellPx);
    gl.uniform1f(uni.uInside, sm && sm.inside ? 1 : 0);
    gl.uniform2f(uni.uAspect, ax, ay);
    if (ax !== aspX) aspX = ax;
    if (ay !== aspY) aspY = ay;
    gl.uniform1f(uni.uSpanFine, Math.pow(P, 1 - zoom));   // level -1 cells across
    gl.uniform1f(uni.uTc, tc);
    gl.uniform1f(uni.uTile2, tile2Amt);
    gl.uniform1f(uni.uSoft, soft);
    // Reference densities are fixed, so the gain depends only on the zoom ramp:
    // smooth, monotone, and identical for every pixel.
    gl.uniform1f(uni.uExposure, target / Math.max(1e-4, dens1 + (dens2 - dens1) * tile2Amt));
    gl.uniform1f(uni.uMark, selMarks && selMarks.actual ? 1 : 0);
    gl.uniform1f(uni.uCellPx, cellPx);
    gl.uniform1f(uni.uSelSize, selSize);
    gl.uniform1f(uni.uTime, (performance.now() - t0Clock) / 1000);
    for (const k of TEXNAME) {
      gl.activeTexture(gl.TEXTURE0 + UNIT[k]); gl.bindTexture(gl.TEXTURE_2D, tex[k]);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  const T = 35328;

  /**
   * Hold SCREEN speed constant, and anchor it on whichever layer is visible.
   *
   * The previous law, rho = V * T^(-s), anchored on the child being comfortable
   * at s=1 — but below the handoff the visible layer is the PARENT, and its rate
   * had already fallen by T^0.79 = 5000x by the time the handoff arrived. What
   * must be held constant is motion across the screen, and the number of parent
   * cells on screen scales as P^(1-s), not T^(-s). Factor 2048 per seam, not
   * 35328.
   *
   * After the handoff the same target is applied to the CHILD, whose cells are
   * another 2048x smaller. Switching anchors costs exactly the T/P = 17.25
   * breathing factor derived earlier, so the two branches are blended in log
   * space by the same w the crossfade uses.
   */
  const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
  /**
   * Anchor switch, retimed from measurement.
   *
   * Every rate you called good sits at 8-13 px/s of whatever is visible; every
   * bad one is outside that band. So constant screen speed was the right
   * invariant — but the switch from parent-anchored to child-anchored was
   * driven by tileAmt, which reaches 1 at cellPx = 8 (about x11). That dropped
   * the rate by the 17.25 breathing factor while the parent was still the thing
   * being watched: x20 and x400 both landed near 3 px/s.
   *
   * The switch belongs at the far end, where the child's structure actually
   * becomes what you track. smoothstep(0.70, 1.0, zoom) reproduces all four of
   * your good readings; tileAmt does not, and should not have been reused for
   * this.
   *
   * `boost` is the mid-zoom hump you asked for: 1 at both ends by construction,
   * so it cannot disturb the anchored endpoints. At 2 it reproduces the 3.3
   * gen/s you liked at x10 (the flat law gives 2.05).
   */
  const anchorMix = $derived(smooth(0.70, 1.0, zoom));
  const midBoost = $derived(1 + (boost - 1) * Math.pow(Math.sin(Math.PI * zoom), 2));
  // The law targets the layer you WATCH. After the anchor moved up a level, the
  // board sits above that, so its own clock must run T times slower — the law
  // was right, it was pointed one level off. Symptom: 20 gen/s of board against
  // 723517 gen/s of everything visible.
  const watchedRate = $derived.by(() => {
    const across = Math.pow(P, 1 - zoom);          // watched cells across screen
    return speed * speedMul * across * Math.pow(P / T, anchorMix) * midBoost;
  });
  const parentRate = $derived(watchedRate / T);    // the board's own clock
  const childRate = $derived(watchedRate);         // level -1: what you see

  function stepClock(dt) {
    // The address ticks in level -1 generations, which is the rate we already
    // compute for the layer being watched — so the clock and the position now
    // share one carry chain instead of a float and a stack.
    if (playing && dt > 0) { addr.tick(childRate * dt); syncAddr(); }
    const t0 = performance.now();
    let touched = false;

    // Only advance a level that is actually on screen. At s=0 the child was
    // being re-rendered every single frame for something invisible — that was
    // the 28 fps.
    // The parent is ALWAYS advanced — its cell values are what the children are
    // indexed by, so skipping it when the child filled the screen froze the
    // child's macro state no matter how far the clock was scrubbed.
    const Pr = seam.setParentGen(parentGen, pickStep(parentRate));
    for (const i of Pr.changed) upload(i ? 'p1' : 'p0', seam.P[i].buf, S);
    tp = Pr.t; touched ||= Pr.changed.length > 0;

    // Only render the kinds actually on screen. The viewport spans at most one
    // board cell, so that is usually one kind and at worst four at a corner —
    // which is why two tiling levels cost about what one board did.
    if (tileAmt > 0.004) {
      const Cr = seam.setChildBoards(parentGen, pickStep(childRate), visibleKinds());
      for (const k of Cr.changed) {
        upload('a' + KINDS.indexOf(k), seam.c1[k].a, S);
        upload('b' + KINDS.indexOf(k), seam.c1[k].b, S);
      }
      tc = Cr.t; childPhase = Cr.gen; touched ||= Cr.changed.length > 0;
      const d = seam.densities();          // fixed references, refreshed when
      dens1 = d.d1; dens2 = d.d2;          // the canonical boards are re-rendered
      if (tile2Amt > 0.004) {
        const Gr = seam.setGrandBoards(Cr.g1, pickStep(childRate * T));
        for (const k of Gr.changed) upload('g' + KINDS.indexOf(k), seam.c2[k].buf, S);
        touched ||= Gr.changed.length > 0;
      }
    }
    if (touched) { renderMs = performance.now() - t0; refreshInfo(); }
    else updateCentreCell();          // panning moves the cell without a board change
  }

  function refreshInfo() {
    // seam.state/stateNext describe the board cell, which the panel now reads
    // as the layer's state through layerKind — kept only for the marker lock.
    boardKind = seam.boardKind;
    if (seam.P[0].gen >= 0) layerKind = seam.kindAt(centreX, centreY);
    maxDepth = Math.max(maxDepth, depth);
    updateCentreCell();
  }

  function rebuild(tx = centreX, ty = centreY) {
    info = seam.lock(tx, ty);
    S = info.side;
    stepClock(0);
    refreshInfo();
    draw();
  }

  // Drag pans, a press that does not move selects. One pointer, both gestures,
  // distinguished by distance travelled rather than by a mode.
  let dragging = false, moved = 0, lastX = 0, lastY = 0;
  const TAP_SLOP = 6;                       // px below which a press is a tap
  const pointers = new Map();               // for pinch
  let pinchDist = 0;

  /**
   * Zoom by dz about a focus point in screen fractions (0..1), keeping whatever
   * is under the focus fixed. Crossing a level boundary swaps the board and
   * rebases the coordinates; `zoom` returns to [0,1) and `centre` to [0,2048),
   * so neither ever grows however deep you go.
   */
  /**
   * Rebuild the board after a carry has moved us onto a sibling.
   *
   * `crossBoundary` used to detect this by watching for the centre leaving
   * [0, 2048) and then doing ascend / step / descend by hand. With the address
   * that case IS a digit carrying past the board level, so it is reported by the
   * carry itself and only the board has to be swapped.
   */
  function refreshBoard() {
    if (seam.popBoard()) {
      const n = addr.digits.length;
      const above = addr.digits[n - 2], here = addr.digits[n - 1];
      seam.setParentGen(above.t + here.t / T, 1);
      seam.pushBoard(above.x, above.y);           // the cell whose interior this is
    }
    syncBoard();
  }

  /** Re-render and upload the board after it has been swapped. */
  function syncBoard() {
    const Pr = seam.setParentGen(parentGen, pickStep(parentRate));
    for (const i of Pr.changed) upload(i ? 'p1' : 'p0', seam.P[i].buf, S);
    tp = Pr.t;
  }

  /** Which level -1 kinds the viewport actually touches. */
  function visibleKinds() {
    const span = Math.pow(P, -zoom - 1), [ax, ay] = aspect();
    const set = new Set();
    for (const dx of [-0.5, 0.5]) for (const dy of [-0.5, 0.5]) {
      const x = centreX + dx * span * ax * S, y = centreY + dy * span * ay * S;
      if (x < 0 || x >= S || y < 0 || y >= S) { KINDS.forEach((k) => set.add(k)); break; }
      set.add(seam.kindAt(x, y));
    }
    return [...set];
  }

  /**
   * Zoom about a focus point. Everything is expressed in level -1 cells so it
   * goes straight through the address; keeping the focus fixed is a pan by the
   * change in visible extent, and crossing a level is descend / ascend on the
   * chain rather than coordinate surgery.
   */
  function zoomBy(dz, fx = 0.5, fy = 0.5) {
    if (!seam || !info) return;
    const [ax, ay] = aspect();
    const before = Math.pow(P, 1 - zoom);          // level -1 cells across
    zoom += dz;
    const after = Math.pow(P, 1 - zoom);
    const reach = addr.pan((fx - 0.5) * (before - after) * ax,
                           (fy - 0.5) * (before - after) * ay);

    let boardChanged = reach >= 2;
    while (zoom >= 1) {                            // deeper
      // The cell to enter is the one we are IN — digits[last], which is what
      // `board` names — not the fine offset within it. `centreX = board.x +
      // fineX / P` says so: `board` indexes the current board, `fine` indexes
      // the child inside it. Descending on `fine` opened the interior of an
      // unrelated cell, which is why the map changed content at the boundary
      // while everything derived from the address stayed put.
      seam.pushBoard(addr.board.x, addr.board.y);  // kind read BEFORE descending
      addr.descend();
      zoom -= 1; boardChanged = true;
    }
    while (zoom < 0) {                             // shallower
      if (seam.popBoard()) {
        addr.ascend();
      } else {
        // Nothing above: invent an ancestor and RECORD it, so the invented
        // history is permanent and coming back down lands where you left.
        // Inventing a head shifts every index by one, so EVERY stored address
        // has to be rebased with the same event. Without this the prefix test
        // compares level -1 against level 0 and the selection appears to vanish.
        const ev = seam.inventAncestor();
        addr.prepend(ev);
        addr.ascend();
        if (sel) { sel.prepend(ev); selChain = sel.digits.map((d) => ({ ...d })); }
        invented += 1;
      }
      zoom += 1; boardChanged = true;
    }

    syncAddr();
    if (boardChanged) syncBoard();
    info = { ...info, ...seam.lock(centreX, centreY) };
  }

  function onWheel(e) {
    e.preventDefault();
    const r = canvas.getBoundingClientRect();
    zoomBy(-e.deltaY * 0.0012,
           (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  }

  function aspect() {
    const r = canvas.getBoundingClientRect();
    return r.width >= r.height ? [r.width / r.height, 1] : [1, r.height / r.width];
  }

  /** Board-cell position under the pointer (float, sub-cell precision). */
  function cellUnder(e) {
    const r = canvas.getBoundingClientRect();
    const u = (e.clientX - r.left) / r.width, v = (e.clientY - r.top) / r.height;
    const span = Math.pow(P, -zoom - 1), [ax, ay] = aspect();
    return [(centreX / S + (u - 0.5) * span * ax) * S,
            (centreY / S + (v - 0.5) * span * ay) * S];
  }

  let holdTimer = null;
  function cancelHold() { if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; } }

  /** Select the cell under the pointer, if it is big enough to aim at. */
  function selectAt(e) {
    const shortPx = Math.min(canvas.width, canvas.height);
    const cellPx = shortPx / Math.pow(P, 1 - zoom);
    if (cellPx < MIN_SELECT_PX) { say(`zoom in to select (cells are ${cellPx.toFixed(1)} px)`); return; }
    const [cx, cy] = cellUnder(e);
    // Build the selection the same way the position is built: take the current
    // address, put the tapped cell in the fractional part, and descend so that
    // cell becomes the last digit.
    const a = addr.clone();
    a.digits[a.digits.length - 1] = { x: Math.floor(cx), y: Math.floor(cy), t: a.board.t };
    a.fineX = (cx - Math.floor(cx)) * P;
    a.fineY = (cy - Math.floor(cy)) * P;
    a.descend();
    sel = a; selChain = a.digits.map((d) => ({ ...d }));
    info = { ...info, ...seam.lock(cx, cy) };
    refreshInfo();
  }

  function onPointerDown(e) {
    if (busy || !info) return;
    canvas.setPointerCapture?.(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) { cancelHold(); pinchDist = spread(); dragging = false; return; }
    dragging = true; moved = 0; lastX = e.clientX; lastY = e.clientY;
    cancelHold();
    holdTimer = setTimeout(() => { holdTimer = null; if (moved <= TAP_SLOP) selectAt(e); }, 450);
  }

  function spread() {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function onPointerMove(e) {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      const d = spread();
      if (pinchDist > 0 && d > 0) {
        const r = canvas.getBoundingClientRect();
        const [a, b] = [...pointers.values()];
        // Pinch ratio in log-2048 space, about the midpoint between the fingers.
        zoomBy(Math.log(d / pinchDist) / Math.log(P),
               ((a.x + b.x) / 2 - r.left) / r.width, ((a.y + b.y) / 2 - r.top) / r.height);
      }
      pinchDist = d;
      return;
    }
    if (!dragging) return;
    const dx = e.clientX - lastX, dy = e.clientY - lastY;
    lastX = e.clientX; lastY = e.clientY;
    moved += Math.hypot(dx, dy);
    if (moved > TAP_SLOP) cancelHold();
    const r = canvas.getBoundingClientRect();
    const span = Math.pow(P, -zoom - 1), [ax, ay] = aspect();
    // Drag distance in screen fractions goes through the same span AND aspect
    // the shader uses, so the image tracks the finger exactly at any zoom and
    // any window shape.
    // Panning is addition with carry: leaving a board is a digit rolling over,
    // not a special case to detect afterwards.
    const before = addr.board.x + ',' + addr.board.y;
    addr.pan(-(dx / r.width) * span * ax * S * P, -(dy / r.height) * span * ay * S * P);
    syncAddr();
    if (addr.board.x + ',' + addr.board.y !== before) {
      syncBoard();                       // sibling board; the selection still holds
      info = { ...info, ...seam.lock(centreX, centreY) };
    }
  }

  function onPointerUp(e) {
    cancelHold();
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinchDist = 0;
    if (!dragging) return;
    dragging = false;
    canvas.releasePointerCapture?.(e.pointerId);
    // A tap alone no longer selects — selection is a long press, so that
    // panning and aiming cannot be confused with each other.
  }

  /** New starting glider, everything else back to defaults. */
  function reseed() {
    if (!seam) return;
    reset();
    const st = seam.findStart(Math.floor(centreX), Math.floor(centreY));
    DEFAULTS.centreX = st.centreX; DEFAULTS.centreY = st.centreY;
    setPosition(st.centreX, st.centreY);
    sel = null;
    info = { ...info, ...seam.lock(centreX, centreY) };
    syncBoard(); refreshInfo();
    say('reseed: ' + st.on + ' in cell ' + st.cell.x + ',' + st.cell.y +
        (st.gliders ? ', ' + st.gliders + ' found' : ''));
  }

  function reset() {
    while (seam && seam.depth > 0) seam.popBoard();   // back to the bootstrap board
    addr = new Address([{ x: Math.floor(DEFAULTS.centreX), y: Math.floor(DEFAULTS.centreY),
                          t: Math.floor(DEFAULTS.parentGen) }],
                       (DEFAULTS.centreX % 1) * P, (DEFAULTS.centreY % 1) * P, 0);
    syncAddr();
    zoom = DEFAULTS.zoom;
    invented = 0;
    sel = null;
    target = DEFAULTS.target; soft = DEFAULTS.soft; speed = DEFAULTS.speed;
    boost = DEFAULTS.boost; playing = DEFAULTS.playing;
    speedMul = DEFAULTS.speedMul; selSize = DEFAULTS.selSize;
    detailIn = DEFAULTS.detailIn; detailFull = DEFAULTS.detailFull;
    if (seam && info) { info = { ...info, ...seam.lock(centreX, centreY) }; refreshInfo(); }
  }

  // --- instrument readings -------------------------------------------------
  // The chain records everything, including invented ancestry, so "how far down
  // am I" and "how much history is there" are now two different numbers.
  // Ascending past the original root prepends an invented head, so the chain
  // can be longer than the depth. Both numbers are meaningful now.
  const ancestry = $derived(invented > 0 ? `${invented} invented` : 'remembered');
  const totalMag = $derived(Math.pow(P, depth + zoom));

  /** Where the selection lies relative to the view centre. */
  const compass = $derived.by(() => {
    if (!sel || !canvas || !selChain.length) return null;
    // Point at the selection where it actually is in THIS layer: the real cell
    // when we are in its layer, otherwise its local coordinate as a shadow.
    const sm = selMarks;
    const t = (sm && (sm.trace || sm.actual || sm.shadow)) || selChain[selChain.length - 1];
    const dx = t.x + 0.5 - (centreX % 1) * P, dy = t.y + 0.5 - (centreY % 1) * P;
    const cells = Math.hypot(dx, dy);
    const shortPx = Math.min(canvas.width || 1, canvas.height || 1);
    const cellPx = shortPx / Math.pow(P, 1 - zoom);
    const px = cells * cellPx / (Math.min(devicePixelRatio || 1, 2));
    // Three states: standing on it, within it, or pointing at it.
    const r = relToSel;
    const mode = r && r.same ? 'here'
               : (selMarks && selMarks.inside) ? 'inside'
               : 'bearing';
    return {
      mode,
      angle: Math.atan2(dy, dx) * 180 / Math.PI,
      cells,
      offScreen: px > shortPx / 2,
      label: cells < 1000 ? `${cells.toFixed(1)} cells`
           : cells < 1e6 ? `${(cells / 1000).toFixed(1)}k cells`
           : `${(cells / 1e6).toFixed(2)}M cells`,
    };
  });

  // Depth, position and step were three readings of ONE number; the breadcrumb
  // below shows that number instead.
  // digits reactively: addr is a plain object, so mirror the chain on sync
  let chain = $state([]);

  /**
   * The cell at the centre of the viewport, read from the LAYER (level -1).
   *
   * PUSHED, not derived. seam.c1 is a plain object, so Svelte cannot see it
   * change: a derived evaluated once at boot before the boards existed, cached
   * null, and only recomputed when a reactive dependency happened to move —
   * which is why it filled in on a level change and not before.
   */
  let centreCell = $state(null);
  function updateCentreCell() {
    const e = seam && seam.c1 && seam.c1[layerKind];
    if (!e || e.gen < 0) { centreCell = null; return; }
    const x = Math.floor((centreX % 1) * P), y = Math.floor((centreY % 1) * P);
    const i = y * S + x;
    centreCell = { x, y, now: e.a[i] ? 1 : 0, next: e.b[i] ? 1 : 0,
                   step: Math.floor((parentGen % 1) * T) };
  }

  /** State is a transition, so it always reads the same way. A cell gives it
   *  as two booleans, a kind gives it as a name; both render identically. */

  /** Where we are, as an address whose last digit is the cell under the centre. */
  function hereAddress() {
    const a = addr.clone();
    a.descend();
    return a;
  }

  const sgn = (v) => `${v > 0 ? '+' : ''}${v}`;

  const relToSel = $derived.by(() => {
    if (!sel || !chain.length) return null;
    const r = Address.relative(hereAddress(), sel);
    const parts = [];
    if (r.up) parts.push(`up ${r.up}`);
    if (r.dx || r.dy) parts.push(`(${sgn(r.dx)}, ${sgn(r.dy)})`);
    if (r.down) parts.push(`down ${r.down}`);
    return { ...r, text: parts.length ? parts.join(' · ') : 'here',
             dist: Math.hypot(r.dx, r.dy) };
  });

  /**
   * THREE independent markers, not three modes of one.
   *
   *   shadow  every layer except the selection's own, at the selection's
   *           deepest local coordinates — where it would be if this were its
   *           level. The tower is self-similar, so that means something at any
   *           depth.
   *   actual  only in the selection's own layer, at those same coordinates.
   *           This is what you see when you make a selection or return to it.
   *   trace   on levels above the selection that lie on its path, at the cell
   *           to descend into next. These layers show the shadow as well.
   *
   * Matching ignores t: the same cell at a later moment is the same cell.
   */
  const selMarks = $derived.by(() => {
    if (!sel || !selChain.length || !chain.length) return null;
    const n = chain.length - 1;                    // index of this layer's cells
    const m = selChain.length - 1;                 // index of the selected cell

    // Match one level SHALLOWER than the layer itself. The viewport is capped at
    // one board cell, so up to a 2x2 block of sibling layers is on screen at
    // once and the shader already draws all of it — keying the markers to the
    // centre cell alone lost them the moment a pan crossed a boundary, while
    // they were still plainly visible.
    let prefixOk = m >= n;
    for (let i = 0; prefixOk && i < n - 1; i++)
      if (selChain[i].x !== chain[i].x || selChain[i].y !== chain[i].y) prefixOk = false;

    // Whatever board cell the selection sits in, expressed relative to ours.
    // A distant one just produces a large offset and lands off-screen.
    const bd = n >= 1 && prefixOk
      ? { x: selChain[n - 1].x - chain[n - 1].x, y: selChain[n - 1].y - chain[n - 1].y }
      : { x: 0, y: 0 };
    const sibling = bd.x !== 0 || bd.y !== 0;

    // Are we INSIDE the selection — deeper than it, on its path? That is an
    // exact prefix match: a neighbouring board cell is emphatically not inside,
    // so the sibling relaxation must not apply here.
    let inside = m < n;
    for (let i = 0; inside && i <= m; i++)
      if (selChain[i].x !== chain[i].x || selChain[i].y !== chain[i].y) inside = false;

    const isSelLayer = prefixOk && m === n;
    const onPath = prefixOk && m > n;
    return {
      bd, sibling, inside,
      actual: isSelLayer ? selChain[n] : null,
      trace:  onPath ? selChain[n] : null,
      // Two-stage trace: the cell to descend into, AND the sub-cell inside it
      // where the path carries on. The coarse frame covers the whole metacell,
      // so without this the exact spot is visible as child detail but unmarked.
      fine:   onPath ? { cell: selChain[n], sub: selChain[n + 1], isSel: m === n + 1 } : null,
      shadow: isSelLayer ? null : selChain[m],
      below:  m - n, isSelLayer, onPath,
    };
  });

  const lvlLabel = (i) => levelLabel(-invented, i);

  const t0Clock = performance.now();
  let frames = 0, lastFps = $state(0), fpsT = 0, lastT = 0;
  function loop(t) {
    const dt = lastT ? Math.min(0.1, (t - lastT) / 1000) : 0; lastT = t;
    if (seam && info) stepClock(dt);
    draw(); frames++;
    if (t - fpsT > 500) { lastFps = Math.round(frames * 1000 / (t - fpsT)); frames = 0; fpsT = t; }
    requestAnimationFrame(loop);
  }

  // A throw anywhere in here used to leave busy=true forever: every slider
  // disabled, the rAF loop never started, blank canvas, no message. That is
  // exactly how a GLSL compile error presented. So the render loop starts
  // before anything that can fail, and busy is cleared in a finally.
  (async () => {
    try {
      const yieldFn = () => new Promise((r) => requestAnimationFrame(() => r()));
      say('building the seam…');
      seam = await Seam.create(yieldFn, (s) => say(s));
      initGL();
      canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); say('WEBGL CONTEXT LOST'); });
      requestAnimationFrame(loop);       // paints from here on, whatever happens
      say('rendering the parent interior (2048x2048)...');
      await yieldFn();
      rebuild();
      const st = seam.findStart(DEFAULTS.centreX, DEFAULTS.centreY);
      DEFAULTS.centreX = st.centreX; DEFAULTS.centreY = st.centreY;
      setPosition(st.centreX, st.centreY);
      info = { ...info, ...seam.lock(centreX, centreY) };
      syncBoard(); refreshInfo();
      say('start: ' + st.on + ' in cell ' + st.cell.x + ',' + st.cell.y +
          ' (' + st.kind + ')' + (st.gliders ? ', ' + st.gliders + ' found' : ''));
      say('ready - every visible cell opens into one of ' + CHILD_KINDS.length + ' canonical children');
      say('canvas ' + canvas.width + 'x' + canvas.height + ' device px');
    } catch (err) {
      say('BOOT FAILED: ' + (err && err.message ? err.message : String(err)));
    } finally {
      busy = false;                      // controls are never left locked
    }
  })();
</script>

<Loading ready={!busy} note={log.length ? log[log.length - 1] : ''} />
<PathModal open={pathOpen} path={addr.toPath(-invented, zoom)}
           onclose={closePath} onapply={applyPath} />

<div class="app">
  <canvas bind:this={canvas}
          onpointerdown={onPointerDown} onpointermove={onPointerMove}
          onpointerup={onPointerUp} onpointercancel={onPointerUp}
          onwheel={onWheel}></canvas>

  {#if compass}
    <PillBar corner="bottom left" offset={58}>
      <SelectionPill bind:open={selOpen} shown={selShow} order={selOrder}
                     {compass} rel={relToSel} chain={selChain} marks={selMarks}
                     rootLevel={-invented} onclear={() => (sel = null)} />
    </PillBar>
  {/if}

  <PillBar corner="top left">
    <PlayPill bind:open={playOpen} shown={playShow} order={playOrder} maxHeight={boxH}
              bind:playing bind:speedMul
              ticks={(parentGen % 1) * T} rate={childRate} radix={T}
              epoch={depth} dir={odoDir} {busy}
              onreset={reset} onreseed={reseed} />
  </PillBar>

  <PillBar corner="bottom left">
    <LocationPill bind:open={locOpen} shown={locShow} order={locOrder} maxHeight={boxH}
                  x={Math.floor((centreX % 1) * P)} y={Math.floor((centreY % 1) * P)}
                  z={depth - invented + zoom} {P}
                  levels={levelRows} levelOpen={levelOpen} minis={levelMinis}
                  {viewport} liveFrac={((parentGen % 1) * T) % 1}
                  rootLevel={-invented} rate={childRate} radix={T}
                  onpath={openPath} />
  </PillBar>

  <PillBar corner="bottom right">
    <MenuPill bind:open={menuOpen} {busy} {P} info={info || {}} {log} {uptime}
              {zoom} onzoom={zoomBy}
              bind:target bind:soft bind:detailIn bind:detailFull
              bind:selSize bind:speed bind:boost />
  </PillBar>
</div>

<style>
  :global(html), :global(body) { margin: 0; height: 100%; overflow: hidden;
    background: #0d0f12; color: #d6dae0;
    font: 13px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; }

  .app { position: fixed; inset: 0; }
  canvas { position: absolute; inset: 0; width: 100%; height: 100%;
           display: block; background: #000; touch-action: none; cursor: grab; }
  canvas:active { cursor: grabbing; }

</style>

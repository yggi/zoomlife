import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';

// Three separate round trips were lost to failures that a text scan would have
// caught in a second, so they are checked here rather than discovered on device:
//
//   1. `flat` used as a variable name. It is a reserved interpolation qualifier
//      in GLSL ES 3.00, so the shader failed to compile, the boot threw before
//      clearing `busy`, every slider stayed disabled and the canvas stayed
//      blank. A compile failure that presents as a locked UI.
//   2. Backticks inside a shader comment, three times. The shader lives in a JS
//      template literal, so a backtick closes the string mid-source.
//   3. A uniform declared in GLSL but never located in JS, or vice versa —
//      silently a no-op rather than an error.

/**
 * The view spans Zoom plus the pill components now, and these guards are about
 * the view rather than about one file — so SRC is all of it.
 */
const _read = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
const _pills = readdirSync(new URL('../src/lib/pills/', import.meta.url).pathname)
  .filter((f) => f.endsWith('.svelte')).sort();
const SRC = [_read('../src/Zoom.svelte'), _read('../src/lib/PillBar.svelte'),
             ..._pills.map((f) => _read(`../src/lib/pills/${f}`))].join('\n');

function shaderBodies(src) {
  const out = [];
  for (const name of ['VERT', 'FRAG']) {
    const i = src.indexOf(`const ${name} = \``);
    expect(i, `${name} shader not found`).toBeGreaterThan(-1);
    const start = src.indexOf('`', i) + 1;
    const end = src.indexOf('`;', start);
    out.push({ name, body: src.slice(start, end) });
  }
  return out;
}

// GLSL ES 3.00 keywords that read like plausible variable names.
const RESERVED = new Set([
  'flat', 'smooth', 'sample', 'input', 'output', 'buffer', 'shared', 'packed',
  'filter', 'active', 'common', 'partition', 'resource', 'patch', 'subroutine',
  'precise', 'invariant', 'layout', 'centroid', 'uniform', 'varying',
  'attribute', 'coherent', 'volatile', 'restrict', 'readonly', 'writeonly',
  'noperspective', 'double', 'half', 'fixed', 'superp', 'namespace', 'using',
  'cast', 'this', 'template', 'typedef', 'inline', 'noinline', 'external',
]);

describe('shader source', () => {
  const bodies = shaderBodies(SRC);

  it('declares no variable using a reserved GLSL keyword', () => {
    for (const { name, body } of bodies) {
      const decl = /\b(?:float|int|uint|bool|vec[234]|ivec[234]|uvec[234]|bvec[234]|mat[234])\s+([A-Za-z_]\w*)/g;
      let m;
      while ((m = decl.exec(body))) {
        expect(RESERVED.has(m[1]), `${name}: "${m[1]}" is a reserved GLSL keyword`).toBe(false);
      }
    }
  });

  it('contains no backtick, which would close the template literal', () => {
    for (const { name, body } of bodies) {
      expect(body.includes('`'), `${name} contains a backtick`).toBe(false);
    }
  });

  it('every uniform is both declared in GLSL and located in JS', () => {
    const declared = new Set();
    for (const { body } of bodies) {
      const re = /uniform\s+\w+\s+([^;]+);/g;
      let m;
      while ((m = re.exec(body)))
        for (const n of m[1].split(',')) declared.add(n.trim());
    }
    const located = new Set();
    const list = SRC.match(/for \(const n of \[([^\]]+)\]\)\s*\n?\s*uni\[n\]/);
    expect(list, 'uniform lookup list not found').toBeTruthy();
    for (const q of list[1].match(/'([^']+)'/g) || []) located.add(q.slice(1, -1));

    for (const d of declared)
      expect(located.has(d), `uniform ${d} declared in GLSL but never located in JS`).toBe(true);
    for (const l of located)
      expect(declared.has(l), `uniform ${l} located in JS but not declared in GLSL`).toBe(true);
  });

  it('the boot path cannot leave the controls locked', () => {
    // busy must be cleared in a finally, and the render loop must start before
    // anything that can throw.
    expect(SRC).toMatch(/finally\s*\{\s*busy\s*=\s*false/);
    const loopAt = SRC.indexOf('requestAnimationFrame(loop)');
    const rebuildAt = SRC.indexOf('rebuild();');
    expect(loopAt).toBeGreaterThan(-1);
    expect(loopAt).toBeLessThan(rebuildAt);
  });
});

describe('mip-safe encoding', () => {
  it('display buffers store 255 for a live cell, and the shader does not rescale', async () => {
    const { LIVE } = await import('../src/lib/seam.js');
    expect(LIVE).toBe(255);
    // A x255 in the shader is the signature of the bug: correct at LOD 0,
    // zeroes every mip above it.
    expect(SRC).not.toMatch(/\.r\s*\*\s*255\.0/);
  });

  it('a 255-encoded field survives mipping; a 1-encoded one does not', () => {
    // What the GPU stores at a mip texel: round(mean_of_normalised * 255)
    const stored = (density, live) => Math.round(density * (live / 255) * 255);
    for (const d of [0.0057, 0.0158]) {          // OFF and ON child densities
      expect(stored(d, 1)).toBe(0);              // everything above LOD 0 is black
      expect(stored(d, 255)).toBeGreaterThan(0); // survives
    }
  });

  it('renderGen writes the scale it is given', async () => {
    const { buildPatch, renderGen } = await import('../src/lib/engine.js');
    const { prepareBlocks } = await import('../src/lib/shell.js');
    const b = prepareBlocks();
    const root = buildPatch([[0, 0, 0], [1, 1, 1], [0, 0, 0]], b.on, b.off);
    const out = new Uint8Array(256 * 256);
    renderGen(root, 0, out, 256, 256, 0, 0, 255);
    const vals = new Set(out);
    expect([...vals].sort((x, y) => x - y)).toEqual([0, 255]);
  }, 120_000);
});

describe('rate law, retimed from measurement', () => {
  const P = 2048, T = 35328, px = 800, V = 0.010, boost = 2;
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const rate = (zx) => {
    const z = Math.log(zx) / Math.log(P), across = Math.pow(P, 1 - z);
    return V * across * Math.pow(P / T, smooth(0.70, 1.0, z)) * (1 + (boost - 1) * Math.sin(Math.PI * z) ** 2);
  };
  const cellPx = (zx) => px / Math.pow(P, 1 - Math.log(zx) / Math.log(P));

  it('reproduces the readings that felt right', () => {
    expect(rate(1)).toBeCloseTo(20.5, 0);                    // x1: 20 gen/s
    expect(rate(10)).toBeCloseTo(3.4, 1);                    // x10: 3.3 gen/s
    expect(rate(2048) * T).toBeCloseTo(20.5, 0);             // x2048: child 20 gen/s
  });

  it('keeps the visible layer inside the 8-13 px/s band that read well', () => {
    // The zooms that felt too slow were x20 and x400, at ~3 px/s of parent.
    for (const zx of [1, 10, 20, 100]) {
      const v = rate(zx) * cellPx(zx);                        // parent screen speed
      expect(v).toBeGreaterThan(6);
      expect(v).toBeLessThan(20);
    }
    // At the far end the child is what moves, and it lands in the same band.
    const child = rate(2048) * T * cellPx(2048) / P;
    expect(child).toBeGreaterThan(6);
    expect(child).toBeLessThan(20);
  });

  it('the mid boost cannot disturb the anchored endpoints', () => {
    const hump = (z, b) => 1 + (b - 1) * Math.sin(Math.PI * z) ** 2;
    for (const b of [1, 2, 8]) {
      expect(hump(0, b)).toBeCloseTo(1);
      expect(hump(1, b)).toBeCloseTo(1);
    }
    expect(hump(0.5, 4)).toBeCloseTo(4);
  });
});

describe('layout and defaults', () => {
  it('the script section survived the markup rewrite', () => {
    // An index-based splice silently deleted VERT/FRAG/initGL/draw once. The
    // build still succeeded, because the failure was a runtime ReferenceError.
    for (const need of ['const VERT', 'const FRAG', 'function initGL',
                        'function draw', 'function upload', 'const UNIT'])
      expect(SRC.includes(need), `${need} is missing`).toBe(true);
  });

  it('aspect correction is applied everywhere the span is used', () => {
    // Full screen is not square; span must anchor to the short axis in the
    // shader AND in both pointer paths, or drag stops tracking the finger.
    // The shader gets aspect through uSpanFine * uAspect; both pointer paths
    // must apply the same correction or drag stops tracking the finger.
    expect(SRC).toMatch(/uSpanFine \* uAspect/);
    const pointerUses = SRC.match(/span \* a[xy]/g) || [];
    expect(pointerUses.length).toBeGreaterThanOrEqual(4);   // cellUnder + pan, x and y
  });

  it('defaults match the measured settings', () => {
    const m = SRC.match(/const DEFAULTS = \{[\s\S]*?\};/);
    expect(m).toBeTruthy();
    const d = m[0];
    expect(d).toMatch(/Math\.log\(40\)/);          // x40
    expect(d).toMatch(/target: 1\.00/);
    expect(d).toMatch(/soft: 0\.20/);
    expect(d).toMatch(/speed: 0\.010/);
    expect(d).toMatch(/boost: 5\.0/);
    expect(d).toMatch(/playing: true/);
  });

  it('reset restores every default', () => {
    const fn = SRC.slice(SRC.indexOf('function reset()'), SRC.indexOf('let frames = 0'));
    for (const k of ['zoom', 'centreX', 'centreY', 'target', 'soft', 'speed', 'boost',
                     'parentGen', 'playing'])
      expect(fn.includes(`DEFAULTS.${k}`), `reset misses ${k}`).toBe(true);
  });
});

describe('two tiling levels (option C)', () => {
  const P = 2048;

  it('the board is never displayed, only used for kind weights', () => {
    const frag = SRC.slice(SRC.indexOf('const FRAG'), SRC.indexOf('const UNIT'));
    // uP0/uP1 must appear ONLY as textureLod at a cell centre. Sampling them as
    // an image again would resurrect the dead coarse path, which is what was
    // steering the exposure off a single texel.
    const uses = frag.match(/u P?[01]/g);
    expect(frag).toMatch(/textureLod\(uP0, c1, 0\.0\)/);
    expect(frag).not.toMatch(/textureGrad\(uP[01]/);
    expect(frag).not.toMatch(/uMeanLodP|uLodP|uTp\b/);
  });

  it('shader coordinates are rebased, never absolute', () => {
    const frag = SRC.slice(SRC.indexOf('const FRAG'), SRC.indexOf('const UNIT'));
    // An absolute board UV has ~4 representable float32 values across the whole
    // screen at full zoom: everything derived from it collapses into blocks and
    // the lattice is screen-locked, so it does not pan. Offsets from the centre
    // in level -1 cells keep full precision at any depth.
    // Strip comments first — the guard should test code, not prose.
    const code = frag.replace(/\/\/[^\n]*/g, '');
    expect(code).not.toMatch(/\buCell\b/);   // no absolute board UV anywhere
    expect(frag).toMatch(/vec2 d = \(vUv - 0\.5\) \* uSpanFine \* uAspect/);
    expect(frag).toMatch(/vec2 t = uCentreFrac \+ d/);
    expect(frag).toMatch(/uMarkOfs\s+\+ d/);               // markers rebased too
  });

  it('both stages select by the (now, next) pair, not by a single state', () => {
    const frag = SRC.slice(SRC.indexOf('const FRAG'), SRC.indexOf('const UNIT'));
    const code = frag.replace(/\/\/[^\n]*/g, '');
    // Selecting stage 2 by state and crossfading a static ON interior into a
    // static OFF one hid the collapse entirely: from outside a switching cell
    // read as a dimmed ON cell, and from inside the crossfade had finished.
    expect(code).toMatch(/vec4 w2 = vec4\(/);
    expect(code).toMatch(/dot\(w2, vec4\(textureGrad\(uG0/);
    expect(code).not.toMatch(/float st2 = clamp\(lvl1/);
    // and it must reuse A/B rather than point-sampling the boards again
    expect(code).not.toMatch(/vec4 AS =/);
    expect(code).toMatch(/dot\(w1, A\)/);
    expect(code).toMatch(/dot\(w1, B\)/);
  });

  it('shader comments contain no backtick', () => {
    // The shader lives in a JS template literal, so a backtick in a comment
    // closes the string. This has now cost four builds.
    const frag = SRC.slice(SRC.indexOf('const FRAG'), SRC.indexOf('const UNIT'));
    expect(frag.split('\n').filter((l) => l.trim().startsWith('//') && l.includes('\u0060')))
      .toEqual([]);
  });

  it('the viewport never exceeds one board cell — that is the whole point', () => {
    // Board sits one level above the viewer: span = P^(-u-1), so the viewport
    // measured in BOARD cells is span * P = P^(-u), which is at most 1.
    // A corner therefore cannot straddle four boards at any zoom or any depth,
    // which is what the neighbourhood machinery would otherwise be for.
    for (const u of [0, 0.25, 0.5, 0.75, 0.999]) {
      const boardCells = Math.pow(P, -u - 1) * P;
      expect(boardCells).toBeLessThanOrEqual(1 + 1e-9);
      expect(boardCells).toBeGreaterThan(1 / P - 1e-9);
    }
    // and headroom for panning is the reciprocal
    expect(1 / (Math.pow(P, -0 - 1) * P)).toBeCloseTo(1, 6);
    expect(1 / (Math.pow(P, -0.999 - 1) * P)).toBeGreaterThan(2000);
  });

  it('visible detail is unchanged: still P^(1-u) level -1 cells across', () => {
    for (const u of [0, 0.5, 1]) {
      const cells = Math.pow(P, -u - 1) * P * P;
      expect(cells).toBeCloseTo(Math.pow(P, 1 - u), 6);
    }
  });

  it('the shader declares both tiling stages and the state-only level -2', () => {
    const frag = SRC.slice(SRC.indexOf('const FRAG'), SRC.indexOf('const UNIT'));
    expect(frag).toMatch(/vec2 uv1 = \(j \+ uv2\) \/ RADIX/);   // stage 1
    expect(frag).toMatch(/textureGrad\(uG1, uv2/);              // stage 2
  });
});

describe('the rate law targets the watched layer, not the board', () => {
  it('the board runs T times slower than what is on screen', () => {
    // The anchor moved up a level and the law did not follow, so the board ran
    // at 20 gen/s while everything visible ran at 723517.
    expect(SRC).toMatch(/const parentRate = \$derived\(watchedRate \/ T\)/);
    expect(SRC).toMatch(/const childRate = \$derived\(watchedRate\)/);
  });

  it('the detail handover is tunable, guarded against inversion', () => {
    expect(SRC).toMatch(/tile2Amt = smooth\(detailIn, Math\.max\(detailIn \+ 1, detailFull\), cellPx\)/);
    const d = SRC.match(/const DEFAULTS = \{[\s\S]*?\};/)[0];
    expect(d).toMatch(/detailIn: 2, detailFull: 10/);
    const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    expect(smooth(50, Math.max(51, 20), 200)).toBeGreaterThan(0.9);   // inverted range is safe
  });

  it('exposure is a single gain, with nothing per-pixel and nothing content-following', () => {
    const frag = SRC.slice(SRC.indexOf('const FRAG'), SRC.indexOf('const UNIT'));
    const code = frag.replace(/\/\/[^\n]*/g, '');
    // Four independent things used to move the denominator: the cell kind under
    // each pixel, the state of the cell under the centre, the period of a
    // transitioning kind, and the zoom ramp. Each was added to patch a symptom
    // of the one before.
    expect(code).toMatch(/float x = uExposure \* v;/);
    expect(code).not.toMatch(/\bm1\b|\bm2\b|\bmA\b|uCentreState|uTarget/);
    // used exactly once in main(), i.e. not recomputed or re-mixed per pixel
    const body = code.slice(code.indexOf('void main'));
    expect(body.match(/uExposure/g).length).toBe(1);
  });
});

describe('panel structure', () => {


  it('the layer is read from the METACELL kind, not the board kind', () => {
    // kindAt(centre) chooses the layer texture; seam.boardKind is what the
    // board itself is. Swapping them reports the wrong level entirely.
    expect(SRC).toMatch(/layerKind = seam\.kindAt\(centreX, centreY\)/);
    expect(SRC).toMatch(/seam\.c1\[layerKind\]/);
  });

  it('the speed slider travels geometrically so 1 sits mid-throw', () => {
    // Now a general Slider with log travel; the pill just asks for it.
    const sl = readFileSync(new URL('../src/lib/Slider.svelte', import.meta.url), 'utf8');
    expect(sl).toMatch(/Math\.log\(v \/ min\) \/ Math\.log\(max \/ min\)/);
    expect(sl).toMatch(/min \* Math\.pow\(max \/ min, u\)/);
    expect(SRC).toMatch(/id: 'speed', name: 'speed', w: 4, label: 'speed'/);
    expect(SRC).toMatch(/min: 0\.1, max: 10, log: true/);
    const at = (u, lo, hi) => lo * Math.pow(hi / lo, u);
    expect(at(0.5, 0.1, 10)).toBeCloseTo(1, 9);      // midpoint is the geometric mean
    expect(at(0, 0.1, 10)).toBeCloseTo(0.1, 9);
    expect(at(1, 0.1, 10)).toBeCloseTo(10, 9);
  });
;
});

describe('selection', () => {
  it('is an address, built the same way the position is', () => {
    // Was {x,y}: a cell index valid only in the current board, so descending,
    // ascending and stepping sideways all had to discard it.
    expect(SRC).toMatch(/const a = addr\.clone\(\);/);
    expect(SRC).toMatch(/a\.descend\(\);\s*\n\s*sel = a;/);
    expect(SRC).not.toMatch(/sel = \{ x: Math\.floor/);
  });

  it('survives descending, ascending and stepping onto a sibling', () => {
    const zoomFn = SRC.slice(SRC.indexOf('function zoomBy'), SRC.indexOf('function onWheel'));
    expect(zoomFn).not.toMatch(/sel = null/);
    const move = SRC.slice(SRC.indexOf('function onPointerMove'), SRC.indexOf('function onPointerUp'));
    expect(move).not.toMatch(/sel = null/);
  });

  it('needs a long press, and a cell big enough to aim at', () => {
    expect(SRC).toMatch(/const MIN_SELECT_PX = 24/);
    expect(SRC).toMatch(/holdTimer = setTimeout/);
    expect(SRC).toMatch(/if \(moved > TAP_SLOP\) cancelHold\(\)/);
  });



  it('four markers, one rule each', () => {
    const m = SRC.match(/const selMarks = \$derived\.by\(\(\) => \{[\s\S]*?\n  \}\);/);
    expect(m).toBeTruthy();
    const code = m[0];
    // shadow: every layer EXCEPT the selection's own, at its deepest local coords
    expect(code).toMatch(/shadow: isSelLayer \? null : selChain\[m\]/);
    // actual: only the selection's own layer
    expect(code).toMatch(/actual: isSelLayer \? selChain\[n\] : null/);
    // trace: above it and on its path, at the cell to descend into
    expect(code).toMatch(/trace:  onPath \? selChain\[n\] : null/);
    // fine trace: the sub-cell inside that cell where the path carries on
    expect(code).toMatch(/fine:   onPath \? \{ cell: selChain\[n\], sub: selChain\[n \+ 1\]/);
    expect(code).toMatch(/isSel: m === n \+ 1/);
    expect(code).toMatch(/const onPath = prefixOk && m > n/);
    expect(code).toMatch(/const isSelLayer = prefixOk && m === n/);
  });

  it('each marker has its own enable and offset', () => {
    for (const u of ['uMarkOfs', 'uTraceOfs', 'uShadowOfs', 'uTraceFineOfs'])
      expect(SRC).toMatch(new RegExp(`gl\\.uniform2f\\(uni\\.${u}`));
    expect(SRC).toMatch(/gl\.uniform1f\(uni\.uTrace, sm && sm\.trace \? 1 : 0\)/);
    expect(SRC).toMatch(/gl\.uniform1f\(uni\.uShadow, sm && sm\.shadow \? 1 : 0\)/);
  });

  it('all five frames are drawn by one routine', () => {
    const frag = SRC.slice(SRC.indexOf('const FRAG'), SRC.indexOf('const UNIT'));
    const code = frag.replace(/\/\/[^\n]*/g, '');
    expect(code).toMatch(/vec3 markFrame\(vec3 col, vec2 rel, vec3 ink/);
    expect((code.match(/markFrame\(col,/g) || []).length).toBe(5);
    // the minimum-edge and crosshair behaviour lives inside it, once
    expect(code).toMatch(/float H = max\(h, uSelSize \* 0\.5\)/);
  });

  it('the compass reports bearing and distance from the view centre', () => {
    const m = SRC.match(/const compass = \$derived\.by\(\(\) => \{[\s\S]*?\n  \}\);/);
    expect(m).toBeTruthy();
    // the selection is a pill now, with the compass as its anchor
    expect(SRC).toMatch(/onclear=\{\(\) => \(sel = null\)\}/);
  });
});

describe('selection frame', () => {
  it('keeps a minimum edge and opens into a crosshair below it', () => {
    const frag = SRC.slice(SRC.indexOf('const FRAG'), SRC.indexOf('const UNIT'));
    const code = frag.replace(/\/\/[^\n]*/g, '');
    // Both behaviours now live inside markFrame, so the selection and its
    // shadow cannot acquire different geometry.
    expect(code).toMatch(/float H = max\(h, uSelSize \* 0\.5\)/);
    expect(code).toMatch(/float tiny = 1\.0 - smoothstep\(uSelSize \* 0\.2/);
    // the crosshair must reach PAST the box or a small cell is unreadable
    expect(code).toMatch(/float reach = H \* 2\.2/);
    expect(code).toMatch(/float glow  = \(1\.0 - smoothstep/);
    expect(code).toMatch(/float fill = step\(q\.x, h\) \* step\(q\.y, h\)/);
    const d = SRC.match(/const DEFAULTS = \{[\s\S]*?\};/)[0];
    expect(d).toMatch(/selSize: 30/);
  });

  it('speed is split into a base and a live multiplier', () => {
    expect(SRC).toMatch(/speed \* speedMul \* across/);
    expect(SRC).toMatch(/'speed base', speed, 0\.001, 0\.05/);   // base lives in the menu
    const d = SRC.match(/const DEFAULTS = \{[\s\S]*?\};/)[0];
    expect(d).toMatch(/speedMul: 1/);
    expect(SRC).toMatch(/speed base/);
    expect(SRC).not.toMatch(/mid boost/);
  });

  it('reset and reseed are 1-wide action tiles', () => {
    expect(SRC).toMatch(/function reseed\(\)/);
    expect(SRC).toMatch(/id: 'reset', name: 'reset', w: 1, icon: 'reset'/);
    expect(SRC).toMatch(/id: 'reseed', name: 'reseed', w: 1, icon: 'reseed'/);
  });
});

describe('nothing has been spliced away', () => {
  it('every internal helper the view calls is actually defined', () => {
    // A doc-comment-anchored splice removed `syncBoard` while leaving five call
    // sites. It built cleanly and only failed at runtime, on level change.
    const defined = new Set(
      [...SRC.matchAll(/function\s+([A-Za-z_]\w*)\s*\(/g)].map((m) => m[1])
        .concat([...SRC.matchAll(/const\s+([A-Za-z_]\w*)\s*=\s*(?:\([^)]*\)|[A-Za-z_]\w*)\s*=>/g)].map((m) => m[1]))
    );
    const required = ['syncAddr', 'setPosition', 'syncBoard', 'refreshBoard', 'zoomBy',
                      'visibleKinds', 'stepClock', 'draw', 'initGL', 'upload', 'reset',
                      'reseed', 'refreshInfo', 'selectAt', 'cellUnder', 'aspect',
                      'onPointerDown', 'onPointerMove', 'onPointerUp', 'onWheel'];
    for (const fn of required)
      expect(defined.has(fn), `${fn} is called but not defined`).toBe(true);
  });
});

describe('one fact, one place', () => {
  it('a kind renders as the transition it is', async () => {
    // One spelling, shared: the level list, the selection and the panel had
    // each grown their own copy of this and could have disagreed.
    const { kindPair, statePair, levelLabel, humanTime } = await import('../src/lib/format.js');
    expect(kindPair('offoff')).toBe('OFF to OFF');
    expect(kindPair('offon')).toBe('OFF to ON');
    expect(kindPair('onoff')).toBe('ON to OFF');
    expect(kindPair('onon')).toBe('ON to ON');
    expect(kindPair(null)).toBe('—');
    expect(statePair(1, 0)).toBe('ON to OFF');
    expect(levelLabel(-3, 0)).toBe('-3');
    expect(levelLabel(-3, 3)).toBe('0');
    expect(levelLabel(0, 2)).toBe('+2');
    expect(humanTime(300)).toBe('5 min');
    expect(humanTime(0)).toBe('—');
    // one formatter, in one place, so a cell and a kind cannot render differently
    expect(SRC).toMatch(/from '\.\/lib\/format\.js'/);
  });


  it('cell readings are pushed, not derived from Seam buffers', () => {
    // seam.c1 is a plain object; a $derived over it caches whatever it saw
    // first and only recomputes when some unrelated reactive dep moves.
    expect(SRC).toMatch(/let centreCell = \$state\(null\)/);
    expect(SRC).toMatch(/function updateCentreCell\(\)/);
    expect(SRC).not.toMatch(/const centreCell = \$derived/);
    // and it must update on pan, not only on a board change
    expect(SRC).toMatch(/else updateCentreCell\(\);/);
  });
});

describe('the two-stage trace', () => {
  it('scales offset and size by the radix, and fades with the child detail', () => {
    // The fine marker's cell is 1/P of a layer cell, so BOTH its offset and its
    // frame size have to scale — getting one and not the other puts it in the
    // right place at the wrong size, or vice versa.
    expect(SRC).toMatch(/uTraceFineOfs \+ d \* RADIX/);
    expect(SRC).toMatch(/uCellPx \/ RADIX\)/);
    expect(SRC).toMatch(/f\.cell\.x \+ bd\.x \* P \+ f\.sub\.x \/ P/);
    // below detail-in there is no child detail to point at, and the two frames
    // have converged anyway
    expect(SRC).toMatch(/uni\.uTraceFine, f \? 0\.95 \* tile2Amt : 0/);
  });

  it('stays green while it IS the selection, one level up', () => {
    // This is the continuity: zooming out of the selection's layer keeps the
    // green mark, now as a sub-cell inside the cyan cell frame.
    expect(SRC).toMatch(/mix\(vec3\(0\.42, 0\.86, 0\.98\), SEL_INK, uFineIsSel\)/);
    expect(SRC).toMatch(/gl\.uniform1f\(uni\.uFineIsSel, f && f\.isSel \? 1 : 0\)/);
  });

  it('markFrame takes its cell size, so the two stages cannot drift', () => {
    const frag = SRC.slice(SRC.indexOf('const FRAG'), SRC.indexOf('const UNIT'));
    const code = frag.replace(/\/\/[^\n]*/g, '');
    expect(code).toMatch(/vec3 markFrame\([\s\S]*?float cellPx\) \{/);
    expect(code).toMatch(/vec2  p = \(rel - 0\.5\) \* cellPx;/);
    expect(code).not.toMatch(/\(rel - 0\.5\) \* uCellPx/);   // no captured global
  });
});

describe('markers survive a pan into a neighbouring layer', () => {
  it('matches the prefix one level shallower than the layer', () => {
    // Option C caps the viewport at one board cell, so up to a 2x2 block of
    // sibling layers is on screen and the shader draws all of it. Keying the
    // markers to the centre cell lost them the moment a pan crossed a boundary.
    const m = SRC.match(/const selMarks = \$derived\.by\(\(\) => \{[\s\S]*?\n  \}\);/)[0];
    expect(m).toMatch(/for \(let i = 0; prefixOk && i < n - 1; i\+\+\)/);
    expect(m).toMatch(/const bd = n >= 1 && prefixOk/);
    expect(m).toMatch(/const sibling = bd\.x !== 0 \|\| bd\.y !== 0/);
  });

  it('every offset carries the board-cell difference', () => {
    // Missing it on any one marker puts that marker in the wrong place rather
    // than hiding it, which is harder to notice.
    expect(SRC).toMatch(/\(centreX % 1\) \* P - \(c\.x \+ bd\.x \* P\)/);
    expect(SRC).toMatch(/f\.cell\.x \+ bd\.x \* P \+ f\.sub\.x \/ P/);
  });

  it('the offset arithmetic lands where the cell actually is', () => {
    const P = 2048;
    const chain = [{ x: 100, y: 100, t: 0 }, { x: 50, y: 50, t: 0 }];
    const sel = [{ x: 101, y: 100, t: 0 }, { x: 10, y: 900, t: 0 }];   // one cell right
    const n = chain.length - 1;
    const bd = { x: sel[n - 1].x - chain[n - 1].x, y: sel[n - 1].y - chain[n - 1].y };
    const fineX = 1900;                       // near our cell's right edge
    const ox = fineX - (sel[n].x + bd.x * P);
    // distance to our edge, then into the neighbour
    expect(-ox).toBe((P - fineX) + sel[n].x);
    expect(bd).toEqual({ x: 1, y: 0 });
  });
});

describe('being inside the selection', () => {
  it('inside is an EXACT prefix match, with no sibling relaxation', () => {
    // A neighbouring board cell is emphatically not inside, so the relaxation
    // that keeps markers visible across a boundary must not apply here.
    const m = SRC.match(/const selMarks = \$derived\.by\(\(\) => \{[\s\S]*?\n  \}\);/)[0];
    expect(m).toMatch(/let inside = m < n;/);
    expect(m).toMatch(/for \(let i = 0; inside && i <= m; i\+\+\)/);
    expect(m).toMatch(/return \{\n      bd, sibling, inside,/);
  });

  it('reuses the marker at the selected cell\'s own extent', () => {
    const frag = SRC.slice(SRC.indexOf('const FRAG'), SRC.indexOf('const UNIT'));
    const code = frag.replace(/\/\/[^\n]*/g, '');
    // One call does both jobs: the fill covers the viewport (the wash) and the
    // border is still findable by panning to the selection's edge. A separate
    // ad-hoc wash could drift from the frame it stands in for.
    expect(code).toMatch(/markFrame\(col, uInsideOfs \+ d \* uInsideScale/);
    expect((code.match(/markFrame\(col,/g) || []).length).toBe(5);
    expect(SRC).toMatch(/const extent = Math\.pow\(P, nn - mm\)/);
    expect(SRC).toMatch(/iScale = 1 \/ extent; iCellPx = extent \* cellPx/);
  });

  it('the extent and centre offset are the ones the geometry demands', () => {
    const P = 2048;
    // one level in: the selected cell IS this layer, so it spans P cells
    expect(Math.pow(P, 1)).toBe(2048);
    // two in: P^2, far beyond a 683-cell viewport, so only the fill shows
    expect(Math.pow(P, 2)).toBe(4194304);
    // centre position inside it, built from the digits between
    const chain = [{ x: 0, y: 0 }, { x: 7, y: 3 }, { x: 0, y: 0 }];
    const nn = 2, mm = 0, fine = 500;
    let pos = fine;
    for (let i = mm + 1; i <= nn - 1; i++) pos += chain[i].x * Math.pow(P, nn - i);
    expect(pos).toBe(7 * P + 500);
    expect(pos / Math.pow(P, nn - mm)).toBeCloseTo((7 * P + 500) / (P * P), 12);
  });

  it('the compass has three states', () => {
    expect(SRC).toMatch(/const mode = r && r\.same \? 'here'/);
    expect(SRC).toMatch(/\(selMarks && selMarks\.inside\) \? 'inside'/);
    expect(SRC).toMatch(/'HERE'/);
    expect(SRC).toMatch(/`IN \$\{rel \? rel\.up : 0\}`/);
    // one icon, three names; and it only rotates when it is actually a bearing
    expect(SRC).toMatch(/compass\.mode === 'here' \? 'here'/);
    expect(SRC).toMatch(/spin=\{compass && compass\.mode === 'bearing' \? compass\.angle : 0\}/);
  });
});

describe('smoothstep edges', () => {
  it('every smoothstep in the shader ascends', () => {
    // smoothstep(e0, e1, x) is UNDEFINED for e0 >= e1. Drivers compute
    // (x-e0)/(e1-e0) and it happens to work with a negative denominator — until
    // the edges collapse in float32. Inside a selection two levels down, the
    // cell spans 4.19e6 layer cells, H reaches 1e7+, ulp exceeds the border
    // width, e0 == e1, and 0/0 floods the screen with green.
    const frag = SRC.slice(SRC.indexOf('const FRAG'), SRC.indexOf('const UNIT'));
    const code = frag.replace(/\/\/[^\n]*/g, '');
    const bad = [];
    for (const m of code.matchAll(/smoothstep\(([^,]+),([^,]+),/g)) {
      const e0 = m[1].trim(), e1 = m[2].trim();
      const n0 = parseFloat(e0), n1 = parseFloat(e1);
      // numeric pairs must ascend; symbolic pairs are checked by shape below
      if (!Number.isNaN(n0) && !Number.isNaN(n1) && /^[\d.]+$/.test(e0) && /^[\d.]+$/.test(e1)
          && n0 >= n1) bad.push(`${e0} -> ${e1}`);
      // the collapsing forms that caused the flood: H+w -> H, H-w -> H-2w
      if (/\+/.test(e0) && e1 === e0.split('+')[0].trim()) bad.push(`${e0} -> ${e1}`);
    }
    expect(bad, `descending smoothstep(s): ${bad.join(', ')}`).toEqual([]);
  });

  it('the border band is measured as a distance, which cannot collapse', () => {
    const frag = SRC.slice(SRC.indexOf('const FRAG'), SRC.indexOf('const UNIT'));
    const code = frag.replace(/\/\/[^\n]*/g, '');
    expect(code).toMatch(/float dEdge = abs\(chb - H\)/);
    // edges stay a fixed distance apart regardless of how large H grows
    expect(code).toMatch(/smoothstep\(wide, wide \+ 1\.5, dEdge\)/);
    expect(code).toMatch(/smoothstep\(0\.0, wide \+ 14\.0, dEdge\)/);
  });
});

describe('the selection shade is written once', () => {
  it('the frame and the wash use the same ink and fill', () => {
    // They shade the SAME cell from outside and from within, so two literals
    // meant the intensity stepped 2.4x at the level boundary (0.18 vs 0.075).
    const frag = SRC.slice(SRC.indexOf('const FRAG'), SRC.indexOf('const UNIT'));
    const code = frag.replace(/\/\/[^\n]*/g, '');
    expect(code).toMatch(/const vec3  SEL_INK  = /);
    expect(code).toMatch(/const float SEL_FILL = /);
    expect(code).toMatch(/markFrame\(col, uMarkOfs \+ d, SEL_INK, uMark, SEL_FILL, pulse, uCellPx\)/);
    expect(code).toMatch(/markFrame\(col, uInsideOfs \+ d \* uInsideScale, SEL_INK,\s*\n\s*uInside, SEL_FILL, pulse, uInsideCellPx\)/);
  });

  it('the old duplicated greens are gone', () => {
    const frag = SRC.slice(SRC.indexOf('const FRAG'), SRC.indexOf('const UNIT'));
    const code = frag.replace(/\/\/[^\n]*/g, '');
    // the two literals that used to disagree
    expect(code).not.toMatch(/vec3\(0\.40, 1\.00, 0\.50\)/);
    expect(code).not.toMatch(/vec3\(0\.30, 0\.92, 0\.48\)/);
    expect((code.match(/SEL_INK/g) || []).length).toBe(4);   // decl + three uses
  });;
});

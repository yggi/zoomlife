/**
 * How this universe is written down.
 *
 * These are the shared spellings — a level's name, a cell's transition, a span
 * of time. Each had drifted into three or four copies across the view, which is
 * how two parts of the same interface end up disagreeing about what to call the
 * same thing.
 */

/** A level's name relative to the root: `0`, `+2`, `-3`. */
export const levelLabel = (rootLevel, i = 0) => {
  const L = rootLevel + i;
  return L === 0 ? '0' : L > 0 ? `+${L}` : `${L}`;
};

/** A transition, from a pair of states. */
export const statePair = (now, next) =>
  `${now ? 'ON' : 'OFF'} to ${next ? 'ON' : 'OFF'}`;

/** The same, from a kind string such as `onoff`. */
export const kindPair = (k) =>
  k ? statePair(k.startsWith('on'), k.endsWith('on')) : '—';

/**
 * A span of seconds in ONE unit, the largest that fits — 4.7 days reads as
 * "5 d". Precision past the leading unit is noise at these scales, where a
 * layer's period can be 2 years or 70000.
 */
export const humanTime = (sec) => {
  if (!Number.isFinite(sec) || sec <= 0) return '—';
  for (const [n, f] of [['y', 31557600], ['d', 86400], ['h', 3600], ['min', 60]])
    if (sec >= f) return `${Math.round(sec / f)} ${n}`;
  return sec >= 1 ? `${Math.round(sec)} s` : `${sec.toFixed(1)} s`;
};

/** A count of cells, abbreviated once it stops being countable. */
export const cells = (n) =>
  n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : `${Math.round(n)}`;

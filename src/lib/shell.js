// shell.js — the data-owning side. Only the main thread imports this.
import { blocks, blocksAsync } from './blocks.js';
import * as E from './engine.js';

export * from './engine.js';

/** Derive the two blocks once; hand them to the engine (or to a worker). */
export function prepareBlocks() {
  const b = blocks();
  return { on: b.on, off: b.off };
}

/** Yielding variant, for the load phase. */
export async function prepareBlocksAsync(yieldFn, onProgress) {
  const b = await blocksAsync(yieldFn, onProgress);
  return { on: b.on, off: b.off, worstTaskMs: b.worstTaskMs };
}

export function buildPatchLocal(states) {
  const b = prepareBlocks();
  return E.buildPatch(states, b.on, b.off);
}

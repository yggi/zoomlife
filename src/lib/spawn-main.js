// spawn-main.js — main thread only, no worker code in the bundle at all.
import { MainThreadWorker } from './main-thread-worker.js';
export { capabilities } from './caps.js';

const attempts = [];
export function spawnLog() { return attempts; }

export async function spawnShellWorker() {
  attempts.length = 0;
  attempts.push({ name: 'main thread (no worker)', ok: true, ms: 0 });
  return { worker: new MainThreadWorker(), strategy: 'main-thread' };
}

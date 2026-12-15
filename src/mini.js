// Minimal probe: ONLY the ?worker&inline form, nothing that could emit a chunk.
import ShellWorker from './worker/shell.worker.js?worker&inline';
const out = document.getElementById('out');
const w = new ShellWorker();
w.onerror = (e) => { out.textContent = 'worker error: ' + (e.message || e.type); };
w.onmessage = (e) => { out.textContent = JSON.stringify(e.data, null, 1); };
w.postMessage({ type: 'init', states: [[0,0,0],[1,1,1],[0,0,0]], w: 512, h: 512 });

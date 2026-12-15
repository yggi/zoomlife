import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { viteSingleFile } from 'vite-plugin-singlefile';

// SharedArrayBuffer requires cross-origin isolation. These headers make it
// available on the dev server and under `vite preview`; they CANNOT be set for
// a file:// document, so the single-file build will always fall back to
// transferable ArrayBuffers. That is the point of measuring both.
const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

export default defineConfig(({ mode }) => ({
  plugins: [svelte(), ...(['singlefile','mainthread','auto'].includes(mode) ? [viteSingleFile()] : [])],
  // Build-time choice of worker spawn strategy. It cannot be a runtime branch:
  // referencing `new URL('./w.js', import.meta.url)` anywhere in the module
  // graph makes Vite emit a standalone worker chunk, single-file or not.
  resolve: {
    alias: {
      // singlefile  -> inlined blob module worker (served origins only)
      // mainthread   -> no worker; required for opaque origins (about:, data:,
      //                 Android WebView) where blob workers cannot be used
      // default      -> real worker via new URL + import.meta.url
      '#spawn': mode === 'auto' ? '/src/lib/spawn-auto.js'
              : mode === 'singlefile' ? '/src/lib/spawn-inline.js'
              : mode === 'mainthread' ? '/src/lib/spawn-main.js'
              : '/src/lib/spawn-url.js',
    },
  },
    // Chrome Android at a content:// origin starts blob CLASSIC workers but not
  // blob MODULE workers, so the inlined worker must be classic. Confirmed by
  // the probe: blobClassic ok, blobModule error event.
  worker: { format: 'iife' },
  server: { headers: isolation },
  preview: { headers: isolation },
  build: {
    target: 'es2022',
    assetsInlineLimit: ['singlefile','mainthread','auto'].includes(mode) ? 100_000_000 : 4096,
    rollupOptions: { output: { codeSplitting: !['singlefile','mainthread','auto'].includes(mode) } },
  },
  test: { environment: 'node', include: ['test/**/*.test.js'] },
}));

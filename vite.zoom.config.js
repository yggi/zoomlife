import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { viteSingleFile } from 'vite-plugin-singlefile';

// The seam demo runs entirely on the main thread: it is static (no time loop),
// so there is nothing to keep off the main thread once the two interiors are
// rendered. That also means it works in every environment, including the app
// WebView where no worker can start.
export default defineConfig({
  plugins: [svelte(), viteSingleFile()],
  build: {
    target: 'es2022', outDir: 'dist-zoom', assetsInlineLimit: 100_000_000,
    rollupOptions: { input: 'zoom.html', output: { codeSplitting: false } },
  },
});

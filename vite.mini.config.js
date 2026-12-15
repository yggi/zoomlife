import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
export default defineConfig({
  plugins: [viteSingleFile()],
  worker: { format: 'es' },
  build: {
    target: 'es2022', outDir: 'dist-mini', assetsInlineLimit: 100_000_000,
    rollupOptions: { input: 'mini.html', output: { codeSplitting: false } },
  },
});

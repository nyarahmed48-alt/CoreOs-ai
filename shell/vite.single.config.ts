// Builds CoreOs Shell as ONE self-contained HTML file (code, styles and
// fonts inlined) that opens by double-click, with no server or internet.
import { defineConfig, mergeConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import base from './vite.config';

export default mergeConfig(base, defineConfig({
  plugins: [viteSingleFile()],
  build: { outDir: 'dist-single', assetsInlineLimit: 100_000_000 },
}));

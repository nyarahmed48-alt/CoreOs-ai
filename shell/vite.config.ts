import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset paths so the shell can be served from any folder,
  // or opened from a USB stick on a shop PC.
  base: './',
  build: { target: 'es2020', cssCodeSplit: false },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});

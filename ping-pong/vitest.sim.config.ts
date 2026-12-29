import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['tests/**/*.sim.ts'], testTimeout: 600_000, reporters: ['default'], silent: false, disableConsoleIntercept: true } });

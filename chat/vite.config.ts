import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig(({ mode }) => ({
  // Only "npm run build:demo" swaps in the stand-in; the real app never contains it.
  resolve: { alias: mode === "demo" ? [{ find: /^\.\/supabase$/, replacement: fileURLToPath(new URL("./demo/supabase.ts", import.meta.url)) }] : [] },
  plugins: [react(), tailwindcss()],
  // Only names starting VITE_ reach the browser. Never give a secret that prefix.
  build: { target: "es2022" },
  test: {
    include: ["test/**/*.test.{ts,tsx}"],
    fileParallelism: false, // the database tests share one Postgres
  },
}));

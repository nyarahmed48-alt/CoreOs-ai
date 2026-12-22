import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Only names starting VITE_ reach the browser. Never give a secret that prefix.
  build: { target: "es2022" },
  test: {
    include: ["test/**/*.test.{ts,tsx}"],
    fileParallelism: false, // the database tests share one Postgres
  },
});

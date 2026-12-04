import { defineConfig } from "vitest/config";
import { playtestAnnotations } from "./tools/annotations-plugin.mjs";

// Relative base so the build works under any GitHub Pages path.
export default defineConfig({
  base: "./",
  // Dev server only: saves the playtest notes taken with F into playtest/ (tools/annotations-plugin.mjs).
  plugins: [playtestAnnotations()],
  build: {
    target: "es2022",
    rollupOptions: { input: { main: "index.html", gallery: "gallery.html" } },
  },
  // The solver-backed generator tests take seconds on CI runners.
  test: { environment: "node", include: ["src/**/*.test.ts"], testTimeout: 300_000 },
});

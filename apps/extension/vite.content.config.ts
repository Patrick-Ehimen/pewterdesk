import { resolve } from "node:path";
import { defineConfig } from "vite";

// The hover cards' content script, as one self-contained classic script:
// Chrome runs content scripts without module loading, so nothing may be split
// into chunks. Built after vite.config.ts, into the same dist/.
export default defineConfig({
  build: {
    target: "es2022",
    outDir: "dist",
    emptyOutDir: false,
    lib: {
      entry: resolve(__dirname, "src/content/index.ts"),
      formats: ["iife"],
      name: "pewterdeskCards",
      fileName: () => "content.js",
    },
  },
});

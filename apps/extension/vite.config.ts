/// <reference types="vitest/config" />
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// PewterDesk for Chrome (Manifest V3): the pages and the service worker. The
// content script is built on its own (vite.content.config.ts), as one classic
// script, since Chrome won't load a content script that imports chunks.
//
// The venue adapters are the web terminal's worker over crates/wasm, so run
// scripts/build-wasm.sh first (`make extension` does).
const page = (name: string) => resolve(__dirname, `${name}.html`);

export default defineConfig({
  plugins: [react()],
  // Extension pages are served from the extension's root, not a server path.
  base: "",
  worker: { format: "es" },
  build: {
    target: "es2022",
    outDir: "dist",
    emptyOutDir: true,
    // No inline data URLs for scripts: the extension's CSP allows 'self' only.
    assetsInlineLimit: 0,
    rollupOptions: {
      input: {
        popup: page("popup"),
        sidepanel: page("sidepanel"),
        options: page("options"),
        welcome: page("welcome"),
        offscreen: page("offscreen"),
        background: resolve(__dirname, "src/background/index.ts"),
      },
      output: {
        // The manifest names the service worker by a fixed path.
        entryFileNames: (chunk) =>
          chunk.name === "background" ? "background.js" : "assets/[name]-[hash].js",
      },
    },
  },
  test: { environment: "node" },
});

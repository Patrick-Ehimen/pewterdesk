/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { touchKeepsAutoFit } from "../desktop/vite.touch";

// The web terminal: the desktop's frontend over crates/wasm. Run
// scripts/build-wasm.sh first (`make dev-terminal` does).
export default defineConfig({
  plugins: [react(), touchKeepsAutoFit()],
  // Served as is in dev, so the plugin above reaches it, as in the desktop's.
  optimizeDeps: { exclude: ["openalgo-charts"] },
  worker: { format: "es" },
  server: {
    port: 5180,
    strictPort: true,
    // As vercel.json does for the deployed site.
    proxy: {
      "/logos/hyperliquid": {
        target: "https://app.hyperliquid.xyz",
        changeOrigin: true,
        rewrite: (path) => path.replace("/logos/hyperliquid", "/coins"),
      },
    },
  },
  build: {
    target: "es2022",
    // As in the desktop's: bundled token logos are fetched, so stay files.
    assetsInlineLimit: (file) => (file.includes("/assets/tokens/") ? false : undefined),
  },
});

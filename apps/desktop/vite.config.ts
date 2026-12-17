/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { touchKeepsAutoFit } from "./vite.touch";

// Tauri expects a fixed dev port (see devUrl in src-tauri/tauri.conf.json)
// and should own the terminal output.
// `tauri android dev` names the address the tablet reaches this machine on;
// on the desktop it's unset and the server stays on localhost.
const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [react(), touchKeepsAutoFit()],
  // Served as is in dev, so the plugin above reaches it (pre-bundled
  // dependencies skip plugins).
  optimizeDeps: { exclude: ["openalgo-charts"] },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1421 } : undefined,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  build: {
    target: "es2022",
    // The bundled token logos stay files, however small: `bundledLogo`
    // fetches them, and the CSP's connect-src allows 'self' but not data:,
    // so an inlined one would fail to load in the built app.
    assetsInlineLimit: (file) => (file.includes("/assets/tokens/") ? false : undefined),
    // Two pages: the app, and the launch splash window's own tiny page.
    rollupOptions: {
      input: { main: "index.html", splash: "splash.html" },
    },
  },
  test: {
    // Vitest stubs CSS imports to "" by default; the theme test reads the
    // brand tokens as text (?raw) to check every theme is defined.
    css: { include: [/pewterdesk-tokens\.css/] },
  },
});

/// <reference types="vitest/config" />
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The lite edition (`src/lib/edition.ts`) is built without the features it
// locks: the app imports them only through `@pd/locked`, which is their real
// code in a full build and stand-ins that hold none of it in a lite one.
const lite = process.env.VITE_PEWTERDESK_EDITION === "lite";
const locked = fileURLToPath(
  new URL(lite ? "./src/edition/lite.ts" : "./src/edition/full.ts", import.meta.url),
);

// Tauri expects a fixed dev port (see devUrl in src-tauri/tauri.conf.json)
// and should own the terminal output.
export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@pd/locked": locked } },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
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

import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

/**
 * `pnpm dev` serves the app at http://localhost:5173 with instant reload.
 * It borrows a deployed stack's /config.json (Cognito client) and /api, so sign-in and saved
 * joseki work locally. Default: staging. Point elsewhere with JOSEKI_BACKEND=<url>, or set
 * JOSEKI_BACKEND=none to run with browser storage only.
 */
const backend = process.env.JOSEKI_BACKEND ?? "https://da8pamjl4ents.cloudfront.net";
const proxy = backend === "none" ? undefined : {
  "/api": { target: backend, changeOrigin: true, secure: true },
  "/config.json": { target: backend, changeOrigin: true, secure: true },
};

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, strictPort: true, proxy },
  // `vite preview` (the local browser tests) would otherwise inherit the proxy above; keep it self-contained.
  preview: { proxy: {} },
});

import { defineConfig } from "@playwright/test";

/*
 * Browser smoke tests.
 *   Local build:   pnpm --filter @joseki/web e2e            (serves dist/ with vite preview)
 *   Deployed site: BASE_URL=https://... pnpm --filter @joseki/web e2e
 */
const deployed = process.env.BASE_URL;

export default defineConfig({
  testDir: "e2e",
  timeout: 30_000,
  retries: deployed ? 2 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: deployed ?? "http://localhost:4173",
    viewport: { width: 1280, height: 900 },
    channel: process.env.PW_CHANNEL || undefined,
    trace: "retain-on-failure",
  },
  webServer: deployed ? undefined : { command: "pnpm exec vite preview --port 4173 --strictPort", url: "http://localhost:4173", reuseExistingServer: true },
});

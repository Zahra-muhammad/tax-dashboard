import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests in a real browser against the running app and the
 * Supabase project in .env.local (demo data loaded with `npm run seed`).
 *   npx playwright install chromium   (once)
 *   npm run test:e2e
 */
const PORT = Number(process.env.E2E_PORT ?? 3000);

export default defineConfig({
  testDir: "./e2e",
  // only on a Supabase project marked "test" (npm run project:mark-test); the run stops otherwise
  globalSetup: "./e2e/global-setup.ts",
  // archive everything the tests made ("[TEST] …" records) when the run ends
  globalTeardown: "./e2e/global-teardown.ts",
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  // the JSON results let `npm run legal:check` show the main flows' browser tests in its section 9 table
  reporter: process.env.CI
    ? [["github"], ["html", { open: "never" }], ["json", { outputFile: "test-results/e2e-results.json" }]]
    : [["list"], ["json", { outputFile: "test-results/e2e-results.json" }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    // the app's animations (counting numbers, pages gliding in) are off with "reduce motion",
    // so a test never reads a figure half-way through counting up
    contextOptions: { reducedMotion: "reduce" },
  },
  projects: [
    { name: "laptop", use: { ...devices["Desktop Chrome"], viewport: { width: 1366, height: 800 } }, grepInvert: /@phone/ },
    { name: "phone", use: { ...devices["Pixel 7"] }, grep: /@phone/ },
  ],
  webServer: {
    command: process.env.CI ? `npm run start -- -p ${PORT}` : `npm run dev -- -p ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    // the browser tests never ask Claude: no cost, nothing sent, the same answers every time
    env: { ASSISTANT_API_KEY: "" },
  },
});

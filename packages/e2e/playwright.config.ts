import { defineConfig, devices } from "@playwright/test"

export default defineConfig({
  testDir: "./test/ui",
  testMatch: "**/*.spec.ts",
  // Starts MongoDB + the real API + the UI dev server, and exports E2E_API_URL / E2E_UI_URL
  globalSetup: "./src/playwright.globalSetup.ts",
  outputDir: "./test-results",
  reporter: [["list"]],
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  use: {
    trace: "retain-on-failure",
    screenshot: "only-on-failure"
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } }
  ]
})

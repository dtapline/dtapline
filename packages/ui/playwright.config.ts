import { defineConfig, devices } from "@playwright/test"

export default defineConfig({
  testDir: "./test/smoke",
  testMatch: "**/*.spec.ts",
  // Starts MongoDB + the real API + the UI dev server, and exports SMOKE_API_URL / SMOKE_UI_URL
  globalSetup: "./test/smoke/playwright.globalSetup.ts",
  outputDir: "./test-results",
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : [["list"]],
  forbidOnly: !!process.env.CI,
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

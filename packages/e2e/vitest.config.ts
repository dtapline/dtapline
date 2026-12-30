import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    include: ["test/cli/**/*.test.ts"],
    globalSetup: ["./src/vitest.globalSetup.ts"],
    testTimeout: 60_000,
    hookTimeout: 180_000,
    // Spawns real processes against one shared server: keep it deterministic
    fileParallelism: false,
    sequence: { concurrent: false }
  }
})

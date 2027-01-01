import { configDefaults, defineConfig, mergeConfig } from "vitest/config"
import viteConfig from "./vite.config.js"

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      // Playwright specs: run through `pnpm test:smoke` (playwright.config.ts), not Vitest
      exclude: [...configDefaults.exclude, "test/smoke/**"]
    }
  })
)

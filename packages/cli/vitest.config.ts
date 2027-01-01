import { configDefaults, mergeConfig, type UserConfigExport } from "vitest/config"
import shared from "../../vitest.shared.js"

const config: UserConfigExport = {
  test: {
    // Spawns the real CLI and API: runs through `pnpm test:smoke` (vitest.smoke.config.ts), not `pnpm test`
    exclude: [...configDefaults.exclude, "test/smoke/**"]
  }
}

export default mergeConfig(shared, config)

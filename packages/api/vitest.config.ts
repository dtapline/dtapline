import { mergeConfig, type UserConfigExport } from "vitest/config"
import shared from "../../vitest.shared.js"

const config: UserConfigExport = {
  test: {
    // Generous per-test timeout: the smoke suites import the full `AppLive` graph (plus the AWS SDK clients) and
    // build its runtime on the first request. That is CPU-bound cold-start work: ~1-2 s alone, but 3-4x that
    // wall-clock when a full parallel run (and a busy host) competes for CPU, which exceeds vitest's 5 s default.
    testTimeout: 30_000,
    globalSetup: ["../../mongodb.setup.ts"]
  }
}

export default mergeConfig(shared, config)

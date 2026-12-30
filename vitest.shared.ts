import * as path from "node:path"
import aliases from "vite-tsconfig-paths"
import type { ViteUserConfig } from "vitest/config"

const alias = (name: string) => ({
  [`@dtapline/${name}/test`]: path.join(__dirname, "packages", name, "test"),
  [`@dtapline/${name}`]: path.join(__dirname, "packages", name, "src")
})

const config: ViteUserConfig = {
  esbuild: {
    target: "es2020"
  },
  optimizeDeps: {
    exclude: ["bun:sqlite"]
  },
  plugins: [aliases()],
  server: {
    watch: {
      ignored: ["**/.direnv/**"]
    }
  },
  test: {
    setupFiles: [path.join(__dirname, "vitest.setup.ts")],
    fakeTimers: {
      toFake: undefined
    },
    sequence: {
      concurrent: true
    },
    alias: {
      ...alias("domain")
    },
    include: ["test/**/*.test.{ts,tsx}"],
    exclude: [
      "**/node_modules/**",
      "**/dist/**",
      "**/build/**",
      "**/.direnv/**"
    ],
    coverage: {
      provider: "v8",
      reporter: ["html"],
      reportsDirectory: "coverage",
      exclude: [
        "node_modules/",
        "dist/",
        "build/",
        "coverage/",
        "**/*.d.ts",
        "**/*.config.*",
        "**/vitest.setup.*",
        "**/vitest.shared.*"
      ]
    }
  }
}

export default config

import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    projects: ["packages/domain", "packages/api", "packages/cli", "packages/ui"],
    exclude: [
      "**/node_modules/**",
      "**/dist/**",
      "**/build/**",
      "**/.direnv/**"
    ]
  }
})

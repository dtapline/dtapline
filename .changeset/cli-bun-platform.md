---
"@dtapline/cli": patch
---

Run the CLI on the Bun platform (`@effect/platform-bun` and the fetch-based HTTP client) instead of `@effect/platform-node`, matching the compiled Bun binary that is shipped. Adds a `start` script (`bun src/index.ts`).

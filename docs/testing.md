# Testing Guide

## Framework

`@effect/vitest` for all packages

## Test Structure

```typescript
import { describe, expect, it } from "@effect/vitest"

describe("TodosRepository", () => {
  it("should create a todo", () => {
    // Arrange
    const todo = { title: "Test", completed: false }
    
    // Act
    const result = createTodo(todo)
    
    // Assert
    expect(result.title).toBe("Test")
  })
})
```

## Location & Naming

- Tests: `packages/*/test/` directory
- Naming: `*.test.ts`

## Configuration

- Shared config: `vitest.shared.ts`
- Package configs: `packages/*/vitest.config.ts` (`packages/cli` excludes its `test/smoke` directory, and `packages/ui` does the same in the `test` block of its `vite.config.ts`: those run through their own runner, see below)
- Workspace config: `vitest.workspace.ts`

## Smoke tests

"Smoke" is the one name for the higher-level tests that exercise the real product, in three flavours, one per package:

|               | api                                                      | cli                                                        | ui                                                                  |
| ------------- | -------------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------- |
| What          | Calls the real app (HTTP, Lambda handlers) in-process    | Spawns the real CLI against a spawned real API             | Playwright (Chromium) against the Vite UI and a spawned real API    |
| Location      | `packages/api/test/smoke/*.smoke.test.ts`                | `packages/cli/test/smoke/*.test.ts`                        | `packages/ui/test/smoke/*.spec.ts`                                  |
| Run alone     | `pnpm --filter @dtapline/api test:smoke`                 | `pnpm --filter @dtapline/cli test:smoke`                   | `pnpm --filter @dtapline/ui test:smoke`                             |
| Part of `pnpm test` | Yes                                                | No                                                         | No                                                                  |
| Prerequisites | None beyond `pnpm install`                               | Bun                                                        | Playwright's Chromium                                               |
| In CI         | Yes (Test job, `pnpm test`)                              | Not for now                                                | Not for now                                                         |

`pnpm test:smoke` at the root is `pnpm -r --workspace-concurrency=1 test:smoke`: it runs the `test:smoke` script of every package that has one (api, cli and ui), one package at a time. Plain `pnpm -r test:smoke` would run them concurrently, which works (each starts its own in-memory MongoDB and takes free ports), but then an interrupt (Ctrl-C) can land while the api's Vitest is still shutting down and leave one orphaned Vitest worker behind for about a minute.

Only the api smoke tests run in CI (as part of `pnpm test`). The cli and ui smoke tests are run locally, with `test:smoke`, for now.

What separates the flavours is whether anything has to be **spawned**. The api smoke tests run inside the Vitest worker
with an in-memory MongoDB replica set (`mongodb.setup.ts`, `inject("mongoUri")`). The cli and ui smoke tests start real
processes (an in-memory MongoDB replica set, the API server and, for the UI, the Vite dev server), so they are not part
of `pnpm test` / `pnpm vitest run`: `packages/cli/vitest.config.ts` and the `test` block of `packages/ui/vite.config.ts`
exclude their `test/smoke` directories, and each has its own runner (`packages/cli/vitest.smoke.config.ts`,
`packages/ui/playwright.config.ts`). Their global setup files sit at the package roots (`packages/cli/vitest.globalSetup.ts`,
`packages/ui/playwright.globalSetup.ts`).

### api smoke tests (`pnpm --filter @dtapline/api test:smoke`)

Besides the REST smoke tests built on `_testApp.ts` (supertest, in-process HTTP):

- `lambda.smoke.test.ts` invokes the real `handler` exported by `src/lambda.ts` (the real `AppLive`, configuration
  read from environment variables) with synthetic API Gateway HTTP API (payload 2.0) events: sign-up, authenticated
  GET/POST with the session cookie, and the 401/404 error paths. With `WS_API_URL`/`WS_CONNECTIONS_TABLE` unset,
  `AppLive` itself selects the no-op broadcast service, so nothing talks to AWS.
- `websocket.smoke.test.ts` runs the WebSocket handler logic (`src/Websocket/handler.ts`), composed like
  `websocket-lambda.ts` (`LambdaHandler.make` with a handler and a layer) but with an in-memory Effect layer in place
  of the DynamoDB `ConnectionsStoreLive`. Session validation uses a real Better Auth session in MongoDB.

Both set their environment (unique database name, auth secret, ...) before importing the Lambda module, because
`lambda.ts` reads `CORS_ORIGINS` at import time. Shared helpers live in `_lambdaTestKit.ts`.

### cli and ui smoke tests

Prerequisites (one-time):

```bash
# Bun runs the CLI (`pnpm --filter @dtapline/cli start` is `bun src/index.ts`)
bun --version

# Playwright's Chromium (downloaded to ~/Library/Caches/ms-playwright, or the platform equivalent)
pnpm --filter @dtapline/ui exec playwright install chromium
```

- **cli** (`pnpm --filter @dtapline/cli test:smoke`, Vitest, `packages/cli/test/smoke`). A global setup starts an
  in-memory MongoDB replica set and spawns the real API (`packages/api/src/server.ts`, through `tsx`, like `pnpm dev`)
  on a free port. The tests run the CLI (`pnpm --filter @dtapline/cli start -- ...`) against it: `--help`, `deploy`
  (then checking the deployment through the API) and `deploy` with a bad API key.
- **ui** (`pnpm --filter @dtapline/ui test:smoke`, Playwright, Chromium only, `packages/ui/test/smoke`). The global
  setup starts MongoDB, the API and the UI's Vite dev server (`VITE_API_BASE_URL` points at that API), then one flow
  signs up, creates a project, an environment, a service and an API key, posts a deployment to the webhook and checks it
  appears in the matrix, failing on any console error. The UI's realtime WebSocket (served by a separate API Gateway
  Lambda in production, not by `server.ts`) is answered inside the browser with `page.routeWebSocket`.

The stack both suites start (MongoDB, API, Vite, process management, a small API client) lives in the private
`@dtapline/test-utils` package (`packages/test-utils`, imported as `@dtapline/test-utils/stack`, `/processes` and
`/apiClient`). It has no tests of its own.

Everything is torn down at the end: each spawned server is its own process group and the whole group is killed,
also when the runner is interrupted (Ctrl-C / SIGINT, SIGTERM, SIGHUP) or exits abnormally; only a runner killed with
SIGKILL can leave servers behind.
The harness starts `server.ts` on a free port by passing it a valid `PORT` environment variable (an integer between 1 and 65535).

Useful switches: `DTAPLINE_SMOKE_VERBOSE=1` echoes the output of the spawned servers. Playwright output
(`packages/ui/test-results/`, `playwright-report/`) is git-ignored (the HTML report is only written when `CI` is set:
`CI=1 pnpm --filter @dtapline/ui test:smoke` gives it locally).

Smoke assertions deliberately stick to observable behaviour (HTTP status and JSON, CLI exit code and output, UI text)
so that they keep describing the product across internal refactors.

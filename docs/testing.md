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
- Package configs: `packages/*/vitest.config.ts`
- Workspace config: `vitest.workspace.ts`

## Smoke vs. e2e

Dtapline has two kinds of higher-level tests. What separates them is whether anything has to be **spawned**.

|                | Smoke                                                         | E2E                                                                |
| -------------- | ------------------------------------------------------------- | ------------------------------------------------------------------ |
| Runs           | In-process inside the Vitest worker                           | Real processes: API server, UI dev server, CLI, Chromium           |
| MongoDB        | In-memory replica set via `mongodb.setup.ts` (`inject("mongoUri")`) | In-memory replica set started by the e2e global setup        |
| Location       | `packages/api/test/smoke/*.smoke.test.ts`                     | `packages/e2e` (`@dtapline/e2e`)                                   |
| Command        | `pnpm test` (also in CI), or `pnpm test:smoke` for only these | `pnpm test:e2e` only (not part of `pnpm test`, not run in CI)      |
| Prerequisites  | None beyond `pnpm install`                                    | Bun, Playwright's Chromium (see below)                             |

### Smoke tests (`pnpm test:smoke`)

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

### E2E tests (`pnpm test:e2e`)

Prerequisites (one-time):

```bash
# Bun runs the CLI (`pnpm --filter @dtapline/cli start` is `bun src/index.ts`)
bun --version

# Playwright's Chromium (downloaded to ~/Library/Caches/ms-playwright, or the platform equivalent)
pnpm --filter @dtapline/e2e exec playwright install chromium
```

`pnpm test:e2e` runs both suites in `packages/e2e` one after the other:

- `test:cli` – Vitest (`packages/e2e/test/cli`). A global setup starts an in-memory MongoDB replica set and spawns the
  real API (`packages/api/src/server.ts`, through `tsx`, like `pnpm dev`) on a free port. The tests run the CLI
  (`pnpm --filter @dtapline/cli start -- ...`) against it: `--help`, `deploy` (then checking the deployment through the
  API) and `deploy` with a bad API key.
- `test:ui` – Playwright, Chromium only (`packages/e2e/test/ui`). The global setup starts MongoDB, the API and the UI's
  Vite dev server (`VITE_API_BASE_URL` points at that API), then one flow signs up, creates a project, an environment, a
  service and an API key, posts a deployment to the webhook and checks it appears in the matrix, failing on any console
  error. The UI's realtime WebSocket (served by a separate API Gateway Lambda in production, not by `server.ts`) is
  answered inside the browser with `page.routeWebSocket`.

Everything is torn down at the end: each spawned server is its own process group and the whole group is killed,
also when the runner is interrupted (Ctrl-C / SIGINT, SIGTERM, SIGHUP) or exits abnormally; only a runner killed with
SIGKILL can leave servers behind.
The harness starts `server.ts` on a free port by passing it a valid `PORT` environment variable (an integer between 1 and 65535).

Useful switches: `DTAPLINE_E2E_VERBOSE=1` echoes the output of the spawned servers; `pnpm --filter @dtapline/e2e test:cli`
and `pnpm --filter @dtapline/e2e test:ui` run one half. `packages/e2e` is excluded from the root Vitest workspace
(`vitest.workspace.ts`), so `pnpm test` / `pnpm vitest run` never start it. Playwright output (`test-results/`,
`playwright-report/`) is git-ignored.

E2E assertions deliberately stick to observable behaviour (HTTP status and JSON, CLI exit code and output, UI text)
so that they keep describing the product across internal refactors.

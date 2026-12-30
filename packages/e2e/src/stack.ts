import { createServer } from "node:net"
import * as path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { inspect } from "node:util"
import { setup as setupMongo, teardown as teardownMongo } from "vitest-mongodb"
import type { ManagedProcess } from "./processes.js"
import { spawnManaged } from "./processes.js"

export const e2eRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
export const repoRoot = path.resolve(e2eRoot, "..", "..")

const AUTH_SECRET = "e2e-secret-key-for-end-to-end-tests-only"

/** Origin the API trusts when no other is given (the usual Vite dev server origin) */
export const DEFAULT_ORIGIN = "http://localhost:5173"

/** Asks the OS for a currently free TCP port. */
export const getFreePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const server = createServer()
    server.unref()
    server.once("error", reject)
    server.listen(0, "127.0.0.1", () => {
      const address = server.address()
      server.close(() => {
        if (address !== null && typeof address === "object") resolve(address.port)
        else reject(new Error("Could not determine a free port"))
      })
    })
  })

/** Polls until `check` resolves truthy; fails early if the process dies or the timeout passes. */
const waitUntilReady = async (
  description: string,
  managed: ManagedProcess,
  check: () => Promise<boolean>,
  timeoutMs = 120_000
) => {
  const deadline = Date.now() + timeoutMs
  let lastProblem = "no attempt made"
  while (Date.now() < deadline) {
    if (managed.hasExited()) {
      throw new Error(`${description} exited before becoming ready:\n${managed.output()}`)
    }
    const ready = await check().catch((error: unknown) => {
      lastProblem = inspect(error, { depth: 2 })
      return false
    })
    if (ready) return
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error(
    `${description} was not ready after ${timeoutMs}ms (last problem: ${lastProblem}):\n${managed.output()}`
  )
}

/**
 * Readiness probe. The per-request timeout matters: the API server opens its port before its
 * request handler is attached, and a request that arrives in that window is accepted but never answered.
 */
const isOk = async (url: string) => {
  const response = await fetch(url, { signal: AbortSignal.timeout(2_000) })
  if (!response.ok) throw new Error(`${url} answered ${response.status}`)
  return true
}

/** Environment for spawned servers: a minimal, explicit one so nothing leaks in from the developer's shell. */
const baseEnv = (): Record<string, string | undefined> => ({
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  TMPDIR: process.env.TMPDIR
})

export interface RunningMongo {
  readonly uri: string
  readonly stop: () => Promise<void>
}

/** Starts an in-memory MongoDB replica set (same configuration as the repo's mongodb.setup.ts). */
export const startMongo = async (): Promise<RunningMongo> => {
  await setupMongo({
    type: "replSet",
    serverOptions: {
      binary: { version: "7.0.24" },
      replSet: { count: 1, storageEngine: "wiredTiger" }
    }
  })
  return { uri: globalThis.__MONGO_URI__, stop: teardownMongo }
}

export interface RunningApi {
  readonly url: string
  readonly stop: () => Promise<void>
}

export interface ApiOptions {
  readonly mongoUri: string
  /** Origins allowed by CORS / Better Auth trusted origins (default: DEFAULT_ORIGIN) */
  readonly corsOrigins?: ReadonlyArray<string>
}

/**
 * Spawns the REAL API server (packages/api/src/server.ts, via the same tsx runner as `pnpm dev`)
 * on a free port, against the given MongoDB, and waits until it answers requests.
 */
export const startApi = async (options: ApiOptions): Promise<RunningApi> => {
  const port = await getFreePort()
  const url = `http://localhost:${port}`

  const dbUri = new URL(options.mongoUri)
  dbUri.pathname = `/e2e-${Date.now()}-${Math.floor(Math.random() * 1000000)}`

  const preload = pathToFileURL(path.join(e2eRoot, "src", "apiPortPreload.mjs")).href

  const api = spawnManaged(
    "api",
    path.join(repoRoot, "node_modules", ".bin", "tsx"),
    [path.join(repoRoot, "packages", "api", "src", "server.ts")],
    {
      // Not packages/api, so a developer's local packages/api/.env can't leak into the run (server.ts loads ./.env)
      cwd: e2eRoot,
      env: {
        ...baseEnv(),
        NODE_OPTIONS: `--import ${preload}`,
        DTAPLINE_E2E_API_PORT: String(port),
        MONGODB_URI: dbUri.toString(),
        AUTH_SECRET,
        AUTH_URL: url,
        CORS_ORIGINS: (options.corsOrigins ?? [DEFAULT_ORIGIN]).join(","),
        SELF_HOSTED: "false"
      }
    }
  )

  try {
    await waitUntilReady(`API server (port ${port})`, api, () => isOk(`${url}/api/auth/ok`))
  } catch (error) {
    await api.stop()
    throw error
  }
  return { url, stop: api.stop }
}

export interface RunningUi {
  readonly url: string
  readonly stop: () => Promise<void>
}

/** Spawns the UI's Vite dev server on a free port, pointed at the given API (VITE_API_BASE_URL). */
export const startUi = async (options: { readonly port: number; readonly apiUrl: string }): Promise<RunningUi> => {
  const url = `http://localhost:${options.port}`
  const uiRoot = path.join(repoRoot, "packages", "ui")

  const ui = spawnManaged(
    "ui",
    path.join(uiRoot, "node_modules", ".bin", "vite"),
    ["--host", "localhost", "--port", String(options.port), "--strictPort"],
    {
      cwd: uiRoot,
      env: {
        ...baseEnv(),
        VITE_API_BASE_URL: options.apiUrl
      }
    }
  )

  try {
    await waitUntilReady("UI dev server", ui, () => isOk(url))
  } catch (error) {
    await ui.stop()
    throw error
  }
  return { url, stop: ui.stop }
}

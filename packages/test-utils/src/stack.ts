import { randomBytes } from "node:crypto"
import { createServer } from "node:net"
import * as path from "node:path"
import { fileURLToPath } from "node:url"
import { inspect } from "node:util"
import { setup as setupMongo, teardown as teardownMongo } from "vitest-mongodb"
import type { ManagedProcess } from "./processes.js"
import { spawnManaged } from "./processes.js"

export const testUtilsRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
export const repoRoot = path.resolve(testUtilsRoot, "..", "..")

/** Signing key for the spawned API: random per run, so no secret-looking constant lives in the repo */
const AUTH_SECRET = randomBytes(32).toString("hex")

/** Origin the API trusts when no other is given (the usual Vite dev server origin) */
export const DEFAULT_ORIGIN = "http://localhost:5173"

export interface PortReservation {
  readonly port: number
  /** Frees the port (idempotent); call it right before handing the port to the server that will bind it */
  readonly release: () => Promise<void>
}

/**
 * Asks the OS for a currently free TCP port and keeps it bound until released. The probe binds the wildcard
 * address, like the servers that will use the port do, so a port that is only taken on another interface is
 * not handed out.
 */
export const reservePort = (): Promise<PortReservation> =>
  new Promise((resolve, reject) => {
    const server = createServer()
    server.unref()
    server.once("error", reject)
    server.listen(0, () => {
      const address = server.address()
      if (address === null || typeof address !== "object") {
        server.close()
        reject(new Error("Could not determine a free port"))
        return
      }
      let released: Promise<void> | undefined
      const release = () => (released ??= new Promise<void>((done) => {
        server.close(() => done())
      }))
      resolve({ port: address.port, release })
    })
  })

/** Asks the OS for a currently free TCP port (not held; the caller binds it right away). */
export const getFreePort = async (): Promise<number> => {
  const reservation = await reservePort()
  await reservation.release()
  return reservation.port
}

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
  dbUri.pathname = `/smoke-${Date.now()}-${Math.floor(Math.random() * 1000000)}`

  const api = spawnManaged(
    "api",
    path.join(repoRoot, "node_modules", ".bin", "tsx"),
    [path.join(repoRoot, "packages", "api", "src", "server.ts")],
    {
      // Not packages/api, so a developer's local packages/api/.env can't leak into the run (server.ts loads ./.env)
      cwd: testUtilsRoot,
      env: {
        ...baseEnv(),
        PORT: String(port),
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

/**
 * Spawns the UI's Vite dev server on a reserved port, pointed at the given API (VITE_API_BASE_URL).
 * The reservation is released right before the server starts, to keep the window for a port race small.
 * Every VITE_* variable the UI reads is set explicitly, so a developer's packages/ui/.env* cannot leak in.
 */
export const startUi = async (
  options: { readonly port: PortReservation; readonly apiUrl: string }
): Promise<RunningUi> => {
  const url = `http://localhost:${options.port.port}`
  const uiRoot = path.join(repoRoot, "packages", "ui")

  await options.port.release()
  const ui = spawnManaged(
    "ui",
    path.join(uiRoot, "node_modules", ".bin", "vite"),
    ["--host", "localhost", "--port", String(options.port.port), "--strictPort"],
    {
      cwd: uiRoot,
      env: {
        ...baseEnv(),
        VITE_API_BASE_URL: options.apiUrl,
        // Empty = not configured: the UI derives the WebSocket URL from the API base URL
        VITE_WS_URL: "",
        VITE_DISABLE_SOCIAL_LOGIN: "false"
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

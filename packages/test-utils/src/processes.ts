import type { ChildProcess } from "node:child_process"
import { spawn } from "node:child_process"

const MAX_CAPTURED_OUTPUT = 64 * 1024

export interface ManagedProcess {
  readonly name: string
  readonly child: ChildProcess
  /** Combined stdout/stderr captured so far (bounded) */
  readonly output: () => string
  readonly stdout: () => string
  readonly stderr: () => string
  readonly hasExited: () => boolean
  /** Terminates the whole process tree (SIGTERM, then SIGKILL after a grace period) */
  readonly stop: () => Promise<void>
}

const live = new Set<ManagedProcess>()

const killGroup = (child: ChildProcess, signal: NodeJS.Signals) => {
  if (child.pid === undefined) return
  try {
    // Negative pid = the whole process group (the child is spawned as a group leader)
    process.kill(-child.pid, signal)
  } catch {
    // The group is already gone
  }
}

const killAll = () => {
  for (const managed of live) killGroup(managed.child, "SIGKILL")
}

let cleanupInstalled = false

/**
 * Last-resort cleanup so an interrupted or crashed runner never leaves servers behind. 'exit' alone is not
 * enough: Vitest and Playwright runners terminated by Ctrl-C (SIGINT), `pnpm` (SIGTERM) or a closed terminal
 * (SIGHUP) die from the signal without emitting 'exit'. Installed by the first spawn, so it is registered in
 * whichever process actually spawns the groups (the Vitest main process, the Playwright runner, a test worker).
 */
const installCleanup = () => {
  if (cleanupInstalled) return
  cleanupInstalled = true
  process.on("exit", killAll)
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    const onSignal = () => {
      killAll()
      process.off(signal, onSignal)
      // Only re-raise when nobody else handles the signal, so the runner's own graceful shutdown still works
      if (process.listenerCount(signal) === 0) process.kill(process.pid, signal)
    }
    process.on(signal, onSignal)
  }
}

export interface SpawnOptions {
  readonly cwd: string
  readonly env: Record<string, string | undefined>
}

/**
 * Spawns a command as the leader of its own process group, so the entire tree
 * (pnpm -> tsx -> node, vite -> esbuild, ...) can be terminated together.
 */
export const spawnManaged = (name: string, command: string, args: ReadonlyArray<string>, options: SpawnOptions) => {
  installCleanup()
  const child = spawn(command, [...args], {
    cwd: options.cwd,
    env: options.env,
    detached: true,
    stdio: ["ignore", "pipe", "pipe"]
  })

  let captured = ""
  let capturedStdout = ""
  let capturedStderr = ""
  const append = (current: string, chunk: Buffer) => (current + chunk.toString("utf8")).slice(-MAX_CAPTURED_OUTPUT)
  const echo = (chunk: Buffer) => {
    if (process.env.DTAPLINE_SMOKE_VERBOSE) process.stderr.write(`[${name}] ${chunk.toString("utf8")}`)
  }
  child.stdout?.on("data", (chunk: Buffer) => {
    captured = append(captured, chunk)
    capturedStdout = append(capturedStdout, chunk)
    echo(chunk)
  })
  child.stderr?.on("data", (chunk: Buffer) => {
    captured = append(captured, chunk)
    capturedStderr = append(capturedStderr, chunk)
    echo(chunk)
  })

  let exited = false
  const exitPromise = new Promise<void>((resolve) => {
    child.once("close", () => {
      exited = true
      resolve()
    })
    child.once("error", () => {
      exited = true
      resolve()
    })
  })

  const managed: ManagedProcess = {
    name,
    child,
    output: () => captured,
    stdout: () => capturedStdout,
    stderr: () => capturedStderr,
    hasExited: () => exited,
    stop: async () => {
      killGroup(child, "SIGTERM")
      const forced = setTimeout(() => killGroup(child, "SIGKILL"), 10_000)
      await exitPromise
      clearTimeout(forced)
      // Anything in the group that outlived the leader
      killGroup(child, "SIGKILL")
      live.delete(managed)
    }
  }
  live.add(managed)
  return managed
}

/** Runs a command to completion and collects its output (used for the CLI under test). */
export const runToCompletion = async (
  name: string,
  command: string,
  args: ReadonlyArray<string>,
  options: SpawnOptions & { readonly timeoutMs: number }
) => {
  const managed = spawnManaged(name, command, args, options)
  const exitCode = await new Promise<number | null>((resolve) => {
    const timer = setTimeout(() => {
      killGroup(managed.child, "SIGKILL")
    }, options.timeoutMs)
    managed.child.once("close", (code) => {
      clearTimeout(timer)
      resolve(code)
    })
  })
  await managed.stop()
  return { exitCode, output: managed.output(), stdout: managed.stdout(), stderr: managed.stderr() }
}

import { makeApiClient } from "@dtapline/test-utils/apiClient"
import { runToCompletion } from "@dtapline/test-utils/processes"
import { DEFAULT_ORIGIN, repoRoot } from "@dtapline/test-utils/stack"
import * as fs from "node:fs/promises"
import * as os from "node:os"
import * as path from "node:path"
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest"

// The CLI keeps its session under ~/.config/dtapline: point it at a throwaway home so the tests
// can never read or write the developer's real one. Corepack (which provides `pnpm`) caches its
// downloads under the home too, so it keeps using the real cache instead of downloading pnpm again.
const corepackHome = process.env.COREPACK_HOME ?? path.join(os.homedir(), ".cache", "node", "corepack")
let homeDir: string

beforeAll(async () => {
  homeDir = await fs.mkdtemp(path.join(os.tmpdir(), "dtapline-smoke-home-"))
})

afterAll(async () => {
  await fs.rm(homeDir, { recursive: true, force: true })
})

/** Runs the real CLI exactly as documented: `pnpm --filter @dtapline/cli start -- <args>` (bun src/index.ts). */
const runCli = (args: ReadonlyArray<string>) => {
  const { DTAPLINE_API_KEY: _key, DTAPLINE_SERVER_URL: _url, ...env } = process.env
  return runToCompletion("cli", "pnpm", ["--filter", "@dtapline/cli", "start", "--", ...args], {
    cwd: repoRoot,
    env: { ...env, HOME: homeDir, XDG_CONFIG_HOME: path.join(homeDir, ".config"), COREPACK_HOME: corepackHome },
    timeoutMs: 90_000
  })
}

describe("dtapline CLI against a real API server", () => {
  it("--help lists the commands and exits 0", async () => {
    const result = await runCli(["--help"])

    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain("deploy")
    expect(result.stdout).toContain("login")
    expect(result.stdout).toContain("dashboard")
  })

  it("deploy reports a deployment that is then visible through the API", async () => {
    const apiUrl = inject("smokeApiUrl")
    const api = makeApiClient(apiUrl, DEFAULT_ORIGIN)
    await api.signUp(`cli-smoke-${Date.now()}@example.com`)
    const project = await api.createProject("CLI Smoke Project")
    const apiKey = await api.createApiKey(project.id, "cli-smoke")
    const commitSha = "0123456789abcdef0123456789abcdef01234567"

    const result = await runCli([
      "deploy",
      "production",
      "cli-service",
      commitSha,
      "--api-key",
      apiKey,
      "--server-url",
      apiUrl
    ])

    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain("Deployment recorded successfully")

    const { deployments, total } = await api.listDeployments(project.id)
    expect(total).toBe(1)
    expect(deployments[0]).toMatchObject({
      commitSha,
      status: "success",
      environment: { slug: "production" },
      service: { slug: "cli-service" }
    })
  })

  it("deploy with a bad API key exits non-zero with a readable error", async () => {
    const apiUrl = inject("smokeApiUrl")

    const result = await runCli([
      "deploy",
      "production",
      "cli-service",
      "deadbeefdeadbeefdeadbeefdeadbeefdeadbeef",
      "--api-key",
      "cm_this_is_not_a_valid_api_key",
      "--server-url",
      apiUrl
    ])

    expect(result.exitCode).not.toBe(0)
    expect(result.output).toContain("Failed to report deployment")
    expect(result.output).toContain("Invalid API key")
    expect(result.output).not.toContain("Deployment recorded successfully")
  })
})

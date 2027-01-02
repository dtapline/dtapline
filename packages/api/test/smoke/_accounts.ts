import type { ApiKeyResponse } from "@dtapline/domain/ApiKey"
import type { Environment } from "@dtapline/domain/Environment"
import type { Project } from "@dtapline/domain/Project"
import type { Service } from "@dtapline/domain/Service"
import { Effect } from "effect"
import type { TestApp, TestServer } from "./_testApp.js"
import { authRequest, bearerRequest, signUp } from "./_testApp.js"

export interface ProjectData {
  readonly project: Project
  readonly service: Service
  readonly apiKey: { readonly id: string; readonly key: string }
  readonly deploymentId: string
}

/** A signed-up user with a small, complete set of data of their own. */
export interface Account {
  readonly agent: TestApp
  readonly userId: string
  readonly email: string
  readonly environments: { readonly production: Environment; readonly staging: Environment }
  /** Project with a service, an API key, a deployment and a version pattern */
  readonly main: ProjectData
  /** A second project of the same user, with its own service, API key and deployment */
  readonly other: ProjectData
}

const body = <T>(response: { readonly status: number; readonly body: unknown }, expected = 200): T => {
  if (response.status !== expected) {
    throw new Error(`Expected status ${expected}, got ${response.status}: ${JSON.stringify(response.body)}`)
  }
  return response.body as T
}

const seedProject = (
  agent: TestApp,
  name: string,
  serviceSlug: string
): Effect.Effect<ProjectData> =>
  Effect.gen(function*() {
    const { project } = body<{ project: Project }>(yield* authRequest(agent, "POST", "/api/v1/projects", { name }))
    const projectPath = `/api/v1/projects/${project.id}`

    const { service } = body<{ service: Service }>(
      yield* authRequest(agent, "POST", `${projectPath}/services`, { slug: serviceSlug, name: serviceSlug })
    )
    const apiKey = body<typeof ApiKeyResponse.Type>(
      yield* authRequest(agent, "POST", `${projectPath}/api-keys`, { name: "CI key" })
    )
    body(
      yield* bearerRequest(agent, "POST", "/api/v1/deployments", apiKey.key!, {
        environment: "production",
        service: serviceSlug,
        commitSha: "abc123def456",
        version: "1.0.0"
      })
    )
    const { deployments } = body<{ deployments: Array<{ id: string }> }>(
      yield* authRequest(agent, "GET", `${projectPath}/deployments`)
    )
    body(yield* authRequest(agent, "GET", `${projectPath}/version-patterns`))

    return {
      project,
      service,
      apiKey: { id: apiKey.id, key: apiKey.key! },
      deploymentId: deployments[0]!.id
    }
  })

/** Signs up a user and gives them environments, two projects and everything that hangs off them. */
export const seedAccount = (server: TestServer, label: string): Effect.Effect<Account> =>
  Effect.gen(function*() {
    const agent = server.newAgent()
    const email = `${label}-${Date.now()}-${Math.floor(Math.random() * 1000000)}@example.com`
    const user = yield* signUp(agent, email)

    const production = body<{ environment: Environment }>(
      yield* authRequest(agent, "POST", "/api/v1/environments", { slug: "production", name: "Production" })
    ).environment
    const staging = body<{ environment: Environment }>(
      yield* authRequest(agent, "POST", "/api/v1/environments", { slug: "staging", name: "Staging" })
    ).environment

    const main = yield* seedProject(agent, `${label} main`, "api")
    const other = yield* seedProject(agent, `${label} other`, "worker")

    return {
      agent,
      userId: user.id,
      email,
      environments: { production, staging },
      main,
      other
    }
  })

/** Everything an account can read through the API, for comparing before and after a request. */
export const readAccount = (account: Account): Effect.Effect<Record<string, unknown>> =>
  Effect.gen(function*() {
    const get = (path: string) =>
      authRequest(account.agent, "GET", path).pipe(
        Effect.map((response) => ({ status: response.status, body: response.body }))
      )
    const snapshot: Record<string, unknown> = {
      projects: yield* get("/api/v1/projects"),
      environments: yield* get("/api/v1/environments")
    }
    for (const [name, data] of [["main", account.main], ["other", account.other]] as const) {
      const path = `/api/v1/projects/${data.project.id}`
      snapshot[name] = {
        project: yield* get(path),
        matrix: yield* get(`${path}/matrix`),
        deployments: yield* get(`${path}/deployments`),
        services: yield* get(`${path}/services`),
        apiKeys: yield* get(`${path}/api-keys`),
        versionPattern: yield* get(`${path}/version-patterns`)
      }
    }
    return snapshot
  })

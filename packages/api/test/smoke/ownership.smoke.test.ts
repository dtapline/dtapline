import { DtaplineApi } from "@dtapline/domain/Api"
import type { Environment } from "@dtapline/domain/Environment"
import { HttpApi } from "@effect/platform"
import { Effect } from "effect"
import { beforeAll, describe, expect, it } from "vitest"
import type { Account } from "./_accounts.js"
import { readAccount, seedAccount } from "./_accounts.js"
import { authRequest, useTestServer } from "./_testApp.js"

/**
 * Requests made by one user against resources of another user (or against a path that mixes ids
 * of different projects). Every one of them must answer as if the resource did not exist (404 with
 * the regular not-found error) and must leave the data of both users as it was.
 *
 * The table is checked against the API definition: a new endpoint has to get a row here.
 */

interface World {
  readonly a: Account
  readonly b: Account
}

interface Request {
  readonly method: "GET" | "POST" | "PUT" | "DELETE"
  readonly path: string
  readonly body?: unknown
}

interface ForeignCase {
  /** `group.endpoint`, as named in the API definition */
  readonly endpoint: string
  readonly label: string
  /** Who makes the request */
  readonly actor: "a" | "b"
  readonly request: (w: World) => Request
  /** The `_tag` of the not-found error the response must carry */
  readonly error: string
}

const project = (id: string) => `/api/v1/projects/${id}`

const rows: ReadonlyArray<ForeignCase> = [
  // ---- projects
  {
    endpoint: "projects.getProject",
    label: "another user's project",
    actor: "b",
    request: (w) => ({ method: "GET", path: project(w.a.main.project.id) }),
    error: "ProjectNotFound"
  },
  {
    endpoint: "projects.updateProject",
    label: "another user's project",
    actor: "b",
    request: (w) => ({ method: "PUT", path: project(w.a.main.project.id), body: { name: "renamed" } }),
    error: "ProjectNotFound"
  },
  {
    endpoint: "projects.deleteProject",
    label: "another user's project",
    actor: "b",
    request: (w) => ({ method: "DELETE", path: project(w.a.main.project.id) }),
    error: "ProjectNotFound"
  },
  {
    endpoint: "projects.getMatrix",
    label: "another user's project",
    actor: "b",
    request: (w) => ({ method: "GET", path: `${project(w.a.main.project.id)}/matrix` }),
    error: "ProjectNotFound"
  },
  {
    endpoint: "projects.getDeployments",
    label: "another user's project",
    actor: "b",
    request: (w) => ({ method: "GET", path: `${project(w.a.main.project.id)}/deployments` }),
    error: "ProjectNotFound"
  },
  {
    endpoint: "projects.getDeployments",
    label: "own project filtered by another user's environment",
    actor: "b",
    request: (w) => ({
      method: "GET",
      path: `${project(w.b.main.project.id)}/deployments?environmentId=${w.a.environments.production.id}`
    }),
    error: "EnvironmentNotFound"
  },
  {
    endpoint: "projects.getDeployments",
    label: "own project filtered by a service of another user",
    actor: "b",
    request: (w) => ({
      method: "GET",
      path: `${project(w.b.main.project.id)}/deployments?serviceId=${w.a.main.service.id}`
    }),
    error: "ServiceNotFound"
  },
  {
    endpoint: "projects.getDeployment",
    label: "another user's project and deployment",
    actor: "b",
    request: (w) => ({
      method: "GET",
      path: `${project(w.a.main.project.id)}/deployments/${w.a.main.deploymentId}`
    }),
    error: "ProjectNotFound"
  },
  {
    endpoint: "projects.getDeployment",
    label: "own project with another user's deployment",
    actor: "b",
    request: (w) => ({
      method: "GET",
      path: `${project(w.b.main.project.id)}/deployments/${w.a.main.deploymentId}`
    }),
    error: "DeploymentNotFound"
  },
  {
    endpoint: "projects.getDeployment",
    label: "another user's project with own deployment",
    actor: "a",
    request: (w) => ({
      method: "GET",
      path: `${project(w.a.main.project.id)}/deployments/${w.b.main.deploymentId}`
    }),
    error: "DeploymentNotFound"
  },
  {
    endpoint: "projects.getDeployment",
    label: "a deployment of another project of the same user",
    actor: "a",
    request: (w) => ({
      method: "GET",
      path: `${project(w.a.main.project.id)}/deployments/${w.a.other.deploymentId}`
    }),
    error: "DeploymentNotFound"
  },
  {
    endpoint: "projects.compareEnvironments",
    label: "another user's project and environments",
    actor: "b",
    request: (w) => ({
      method: "GET",
      path: `${
        project(w.a.main.project.id)
      }/compare?env1=${w.a.environments.production.id}&env2=${w.a.environments.staging.id}`
    }),
    error: "ProjectNotFound"
  },
  {
    endpoint: "projects.compareEnvironments",
    label: "own project with another user's environments",
    actor: "b",
    request: (w) => ({
      method: "GET",
      path: `${
        project(w.b.main.project.id)
      }/compare?env1=${w.a.environments.production.id}&env2=${w.a.environments.staging.id}`
    }),
    error: "EnvironmentNotFound"
  },
  {
    endpoint: "projects.compareEnvironments",
    label: "own project with one environment of another user",
    actor: "b",
    request: (w) => ({
      method: "GET",
      path: `${
        project(w.b.main.project.id)
      }/compare?env1=${w.b.environments.production.id}&env2=${w.a.environments.production.id}`
    }),
    error: "EnvironmentNotFound"
  },
  {
    endpoint: "projects.compareEnvironments",
    label: "own project with the environments of another user, second one foreign",
    actor: "a",
    request: (w) => ({
      method: "GET",
      path: `${
        project(w.a.main.project.id)
      }/compare?env1=${w.a.environments.production.id}&env2=${w.b.environments.staging.id}`
    }),
    error: "EnvironmentNotFound"
  },
  // ---- environments
  {
    endpoint: "environments.updateEnvironment",
    label: "another user's environment",
    actor: "b",
    request: (w) => ({
      method: "PUT",
      path: `/api/v1/environments/${w.a.environments.production.id}`,
      body: { name: "renamed" }
    }),
    error: "EnvironmentNotFound"
  },
  {
    endpoint: "environments.archiveEnvironment",
    label: "another user's environment",
    actor: "b",
    request: (w) => ({ method: "DELETE", path: `/api/v1/environments/${w.a.environments.staging.id}` }),
    error: "EnvironmentNotFound"
  },
  {
    endpoint: "environments.reorderEnvironment",
    label: "another user's environment",
    actor: "b",
    request: (w) => ({
      method: "PUT",
      path: `/api/v1/environments/${w.a.environments.staging.id}/reorder`,
      body: { newOrder: 0 }
    }),
    error: "EnvironmentNotFound"
  },
  {
    endpoint: "environments.deleteEnvironment",
    label: "another user's environment without deployments",
    actor: "b",
    request: (w) => ({ method: "DELETE", path: `/api/v1/environments/${w.a.environments.staging.id}/hard` }),
    error: "EnvironmentNotFound"
  },
  {
    endpoint: "environments.deleteEnvironment",
    label: "another user's environment with deployments",
    actor: "b",
    request: (w) => ({ method: "DELETE", path: `/api/v1/environments/${w.a.environments.production.id}/hard` }),
    error: "EnvironmentNotFound"
  },
  // ---- services
  {
    endpoint: "services.listServices",
    label: "another user's project",
    actor: "b",
    request: (w) => ({ method: "GET", path: `${project(w.a.main.project.id)}/services` }),
    error: "ProjectNotFound"
  },
  {
    endpoint: "services.createService",
    label: "another user's project",
    actor: "b",
    request: (w) => ({
      method: "POST",
      path: `${project(w.a.main.project.id)}/services`,
      body: { slug: "extra", name: "Extra" }
    }),
    error: "ProjectNotFound"
  },
  {
    endpoint: "services.updateService",
    label: "another user's project and service",
    actor: "b",
    request: (w) => ({
      method: "PUT",
      path: `${project(w.a.main.project.id)}/services/${w.a.main.service.id}`,
      body: { name: "renamed" }
    }),
    error: "ProjectNotFound"
  },
  {
    endpoint: "services.updateService",
    label: "own project with another user's service",
    actor: "b",
    request: (w) => ({
      method: "PUT",
      path: `${project(w.b.main.project.id)}/services/${w.a.main.service.id}`,
      body: { name: "renamed" }
    }),
    error: "ServiceNotFound"
  },
  {
    endpoint: "services.updateService",
    label: "a service of another project of the same user",
    actor: "a",
    request: (w) => ({
      method: "PUT",
      path: `${project(w.a.main.project.id)}/services/${w.a.other.service.id}`,
      body: { name: "renamed" }
    }),
    error: "ServiceNotFound"
  },
  {
    endpoint: "services.archiveService",
    label: "another user's project and service",
    actor: "b",
    request: (w) => ({
      method: "DELETE",
      path: `${project(w.a.main.project.id)}/services/${w.a.main.service.id}`
    }),
    error: "ProjectNotFound"
  },
  {
    endpoint: "services.archiveService",
    label: "own project with another user's service",
    actor: "b",
    request: (w) => ({
      method: "DELETE",
      path: `${project(w.b.main.project.id)}/services/${w.a.main.service.id}`
    }),
    error: "ServiceNotFound"
  },
  {
    endpoint: "services.archiveService",
    label: "a service of another project of the same user",
    actor: "a",
    request: (w) => ({
      method: "DELETE",
      path: `${project(w.a.main.project.id)}/services/${w.a.other.service.id}`
    }),
    error: "ServiceNotFound"
  },
  {
    endpoint: "services.deleteService",
    label: "another user's project and service",
    actor: "b",
    request: (w) => ({
      method: "DELETE",
      path: `${project(w.a.main.project.id)}/services/${w.a.main.service.id}/hard`
    }),
    error: "ProjectNotFound"
  },
  {
    endpoint: "services.deleteService",
    label: "own project with another user's service that has deployments",
    actor: "b",
    request: (w) => ({
      method: "DELETE",
      path: `${project(w.b.main.project.id)}/services/${w.a.main.service.id}/hard`
    }),
    error: "ServiceNotFound"
  },
  {
    endpoint: "services.deleteService",
    label: "a service of another project of the same user",
    actor: "a",
    request: (w) => ({
      method: "DELETE",
      path: `${project(w.a.main.project.id)}/services/${w.a.other.service.id}/hard`
    }),
    error: "ServiceNotFound"
  },
  // ---- API keys
  {
    endpoint: "apiKeys.listApiKeys",
    label: "another user's project",
    actor: "b",
    request: (w) => ({ method: "GET", path: `${project(w.a.main.project.id)}/api-keys` }),
    error: "ProjectNotFound"
  },
  {
    endpoint: "apiKeys.createApiKey",
    label: "another user's project",
    actor: "b",
    request: (w) => ({
      method: "POST",
      path: `${project(w.a.main.project.id)}/api-keys`,
      body: { name: "extra key" }
    }),
    error: "ProjectNotFound"
  },
  {
    endpoint: "apiKeys.revokeApiKey",
    label: "another user's project and key",
    actor: "b",
    request: (w) => ({
      method: "DELETE",
      path: `${project(w.a.main.project.id)}/api-keys/${w.a.main.apiKey.id}`
    }),
    error: "ProjectNotFound"
  },
  {
    endpoint: "apiKeys.revokeApiKey",
    label: "own project with another user's key",
    actor: "b",
    request: (w) => ({
      method: "DELETE",
      path: `${project(w.b.main.project.id)}/api-keys/${w.a.main.apiKey.id}`
    }),
    error: "ApiKeyNotFound"
  },
  {
    endpoint: "apiKeys.revokeApiKey",
    label: "a key of another project of the same user",
    actor: "a",
    request: (w) => ({
      method: "DELETE",
      path: `${project(w.a.main.project.id)}/api-keys/${w.a.other.apiKey.id}`
    }),
    error: "ApiKeyNotFound"
  },
  // ---- version patterns
  {
    endpoint: "versionPatterns.getVersionPattern",
    label: "another user's project",
    actor: "b",
    request: (w) => ({ method: "GET", path: `${project(w.a.main.project.id)}/version-patterns` }),
    error: "ProjectNotFound"
  },
  {
    endpoint: "versionPatterns.updateVersionPattern",
    label: "another user's project",
    actor: "b",
    request: (w) => ({
      method: "PUT",
      path: `${project(w.a.main.project.id)}/version-patterns`,
      body: { defaultPattern: "release-(\\d+)" }
    }),
    error: "ProjectNotFound"
  },
  {
    endpoint: "versionPatterns.testPattern",
    label: "another user's project",
    actor: "b",
    request: (w) => ({
      method: "POST",
      path: `${project(w.a.main.project.id)}/version-patterns/test`,
      body: { pattern: "v(\\d+)", testTag: "v1" }
    }),
    error: "ProjectNotFound"
  }
]

const endpointNames: Array<string> = []
const methods: Record<string, string> = {}
HttpApi.reflect(DtaplineApi, {
  onGroup: () => undefined,
  onEndpoint: ({ endpoint, group }) => {
    endpointNames.push(`${group.identifier}.${endpoint.name}`)
    methods[`${group.identifier}.${endpoint.name}`] = endpoint.method
  }
})

/**
 * Reads first, deleting the project last: should a request wrongly succeed, it does not
 * make the rows after it pass for a different reason.
 */
const weight = (row: ForeignCase): number =>
  row.endpoint === "projects.deleteProject"
    ? 4
    : ({ GET: 0, POST: 1, PUT: 2, DELETE: 3 } as Record<string, number>)[methods[row.endpoint]!] ?? 3

const cases = [...rows].sort((x, y) => weight(x) - weight(y))

/** Endpoints that only ever see the caller's own data: there is no foreign id to pass. */
const ownDataEndpoints = [
  "projects.listProjects",
  "projects.createProject",
  "environments.listEnvironments",
  "environments.createEnvironment",
  "user.getCurrentUser"
]

describe.sequential("Ownership of resources", () => {
  const server = useTestServer()
  let world: World

  beforeAll(async () => {
    const [a, b] = await Effect.runPromise(
      Effect.all([seedAccount(server(), "owner-a"), seedAccount(server(), "owner-b")], { concurrency: 1 })
    )
    world = { a, b }
  }, 120_000)

  it("has a row for every endpoint that takes an identifier", () => {
    const endpoints = endpointNames

    const covered = new Set([...cases.map((c) => c.endpoint), ...ownDataEndpoints])
    const uncovered = endpoints
      .filter((name) => !name.startsWith("auth.") && name !== "deploymentsWebhook.createDeployment")
      .filter((name) => !covered.has(name))
    expect(uncovered).toEqual([])

    const unknown = [...covered].filter((name) => !endpoints.includes(name))
    expect(unknown).toEqual([])
  })

  for (const c of cases) {
    it(`${c.endpoint}: ${c.label} returns 404 with the not-found error and changes nothing`, async () => {
      const before = await Effect.runPromise(Effect.all([readAccount(world.a), readAccount(world.b)]))

      const { body, method, path } = c.request(world)
      const response = await Effect.runPromise(authRequest(world[c.actor].agent, method, path, body))

      expect(response.status).toBe(404)
      expect((response.body as { _tag?: string })._tag).toBe(c.error)

      const after = await Effect.runPromise(Effect.all([readAccount(world.a), readAccount(world.b)]))
      expect(after).toEqual(before)
    })
  }

  it("answers for another user's resource exactly as for one that does not exist", async () => {
    const unknownId = "0123456789abcdef01234567"
    const pairs: Array<{ foreignId: string; foreign: Request; unknown: Request }> = [
      {
        foreignId: world.a.main.project.id,
        foreign: { method: "GET", path: project(world.a.main.project.id) },
        unknown: { method: "GET", path: project(unknownId) }
      },
      {
        foreignId: world.a.environments.production.id,
        foreign: {
          method: "PUT",
          path: `/api/v1/environments/${world.a.environments.production.id}`,
          body: { name: "x" }
        },
        unknown: { method: "PUT", path: `/api/v1/environments/${unknownId}`, body: { name: "x" } }
      },
      {
        foreignId: world.a.main.service.id,
        foreign: {
          method: "DELETE",
          path: `${project(world.b.main.project.id)}/services/${world.a.main.service.id}/hard`
        },
        unknown: { method: "DELETE", path: `${project(world.b.main.project.id)}/services/${unknownId}/hard` }
      },
      {
        foreignId: world.a.main.apiKey.id,
        foreign: { method: "DELETE", path: `${project(world.b.main.project.id)}/api-keys/${world.a.main.apiKey.id}` },
        unknown: { method: "DELETE", path: `${project(world.b.main.project.id)}/api-keys/${unknownId}` }
      }
    ]

    for (const { foreign, foreignId, unknown } of pairs) {
      const foreignResponse = await Effect.runPromise(
        authRequest(world.b.agent, foreign.method, foreign.path, foreign.body)
      )
      const unknownResponse = await Effect.runPromise(
        authRequest(world.b.agent, unknown.method, unknown.path, unknown.body)
      )

      expect(foreignResponse.status).toBe(404)
      expect(unknownResponse.status).toBe(404)
      expect(JSON.stringify(foreignResponse.body).split(foreignId).join("<id>")).toBe(
        JSON.stringify(unknownResponse.body).split(unknownId).join("<id>")
      )
    }
  })

  it("lists only the caller's own projects and environments", async () => {
    const projects = await Effect.runPromise(authRequest(world.b.agent, "GET", "/api/v1/projects"))
    expect((projects.body as { projects: Array<{ id: string }> }).projects.map((p) => p.id).sort()).toEqual(
      [world.b.main.project.id, world.b.other.project.id].sort()
    )

    const environments = await Effect.runPromise(authRequest(world.b.agent, "GET", "/api/v1/environments"))
    expect((environments.body as { environments: Array<Environment> }).environments.map((e) => e.id).sort()).toEqual(
      [world.b.environments.production.id, world.b.environments.staging.id].sort()
    )

    const me = await Effect.runPromise(authRequest(world.b.agent, "GET", "/api/v1/user/me"))
    expect((me.body as { id: string }).id).toBe(world.b.userId)
  })

  it("compares only environments that are selected for the project", async () => {
    const path = project(world.a.main.project.id)
    const update = await Effect.runPromise(
      authRequest(world.a.agent, "PUT", path, { selectedEnvironmentIds: [world.a.environments.production.id] })
    )
    expect(update.status).toBe(200)

    const { production, staging } = world.a.environments
    const inside = await Effect.runPromise(
      authRequest(world.a.agent, "GET", `${path}/compare?env1=${production.id}&env2=${production.id}`)
    )
    expect(inside.status).toBe(200)

    const outside = await Effect.runPromise(
      authRequest(world.a.agent, "GET", `${path}/compare?env1=${production.id}&env2=${staging.id}`)
    )
    expect(outside.status).toBe(404)
    expect((outside.body as { _tag: string })._tag).toBe("EnvironmentNotFound")
  })

  it("selects only environments of the owner for a project", async () => {
    const path = project(world.a.other.project.id)
    const unknownId = "0123456789abcdef01234567"
    const before = await Effect.runPromise(authRequest(world.a.agent, "GET", path))

    const foreign = await Effect.runPromise(
      authRequest(world.a.agent, "PUT", path, {
        name: "renamed with a foreign environment",
        selectedEnvironmentIds: [world.a.environments.production.id, world.b.environments.production.id]
      })
    )
    expect(foreign.status).toBe(404)
    expect((foreign.body as { _tag: string })._tag).toBe("EnvironmentNotFound")

    const unknown = await Effect.runPromise(
      authRequest(world.a.agent, "PUT", path, { selectedEnvironmentIds: [unknownId] })
    )
    expect(unknown.status).toBe(404)
    expect((unknown.body as { _tag: string })._tag).toBe("EnvironmentNotFound")

    const after = await Effect.runPromise(authRequest(world.a.agent, "GET", path))
    expect(after.body).toEqual(before.body)

    const own = await Effect.runPromise(
      authRequest(world.a.agent, "PUT", path, {
        selectedEnvironmentIds: [world.a.environments.production.id, world.a.environments.staging.id]
      })
    )
    expect(own.status).toBe(200)
  })
})

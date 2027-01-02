import { DtaplineApi } from "@dtapline/domain/Api"
import { HttpApi } from "@effect/platform"
import { Effect } from "effect"
import { describe, expect, it } from "vitest"
import { authRequest, useTestServer } from "./_testApp.js"

/**
 * Every endpoint of the API definition needs a session, except for an explicit list.
 * The list is checked against the definition, so a new endpoint is covered automatically.
 */

/** Endpoints that are reachable without a session, and why. */
const publicEndpoints: Record<string, string> = {
  "auth.handleAuth": "Better Auth routes (sign-in, sign-up, session, ...)",
  "auth.handleAuthPost": "Better Auth routes (sign-in, sign-up, session, ...)",
  "deploymentsWebhook.createDeployment": "authenticated by an API key instead of a session"
}

interface EndpointInfo {
  readonly name: string
  readonly method: string
  readonly path: string
  readonly middleware: ReadonlyArray<string>
}

const endpoints: Array<EndpointInfo> = []
HttpApi.reflect(DtaplineApi, {
  onGroup: () => undefined,
  onEndpoint: ({ endpoint, group, middleware }) => {
    endpoints.push({
      name: `${group.identifier}.${endpoint.name}`,
      method: endpoint.method,
      // Fill the path parameters with a well-formed identifier that does not exist
      path: endpoint.path.replace(/:\w+/g, "0123456789abcdef01234567").replace("*", "get-session"),
      middleware: [...middleware].map((tag) => tag.key)
    })
  }
})

const protectedEndpoints = endpoints.filter((endpoint) => !(endpoint.name in publicEndpoints))

describe("Authentication of the API definition", () => {
  it("lists only endpoints that exist", () => {
    const names = endpoints.map((endpoint) => endpoint.name)
    for (const name of Object.keys(publicEndpoints)) {
      expect(names).toContain(name)
    }
    expect(protectedEndpoints.length).toBeGreaterThan(0)
  })

  it("applies the authentication middleware to every endpoint that is not public", () => {
    const withoutAuthentication = protectedEndpoints
      .filter((endpoint) => !endpoint.middleware.includes("AuthenticationMiddleware"))
      .map((endpoint) => endpoint.name)
    expect(withoutAuthentication).toEqual([])
  })

  it("does not apply the authentication middleware to the public endpoints", () => {
    const withAuthentication = endpoints
      .filter((endpoint) => endpoint.name in publicEndpoints)
      .filter((endpoint) => endpoint.middleware.includes("AuthenticationMiddleware"))
      .map((endpoint) => endpoint.name)
    expect(withAuthentication).toEqual([])
  })
})

describe.sequential("Requests without a valid session", () => {
  const server = useTestServer()

  for (const endpoint of protectedEndpoints) {
    it(`${endpoint.method} ${endpoint.path} (${endpoint.name}) returns 401 without a session`, async () => {
      const response = await Effect.runPromise(
        authRequest(server().newAgent(), endpoint.method, endpoint.path, endpoint.method === "GET" ? undefined : {})
      )
      expect(response.status).toBe(401)
      expect((response.body as { _tag?: string })._tag).toBe("Unauthorized")
    })
  }

  it("returns 401 for a session cookie that does not belong to a session", async () => {
    const statuses: Record<string, number> = {}
    for (const endpoint of protectedEndpoints) {
      const request = server().newAgent()[endpoint.method.toLowerCase() as "get"](endpoint.path)
        .set("Origin", "http://localhost:5173")
        .set("Cookie", "better-auth.session_token=not-a-session.signature")
      const response = await (endpoint.method === "GET" ? request : request.send({}))
      statuses[endpoint.name] = response.status
    }
    expect(Object.fromEntries(Object.keys(statuses).map((name) => [name, 401]))).toEqual(statuses)
  })

  it("still answers the public endpoints without a session", async () => {
    const session = await Effect.runPromise(authRequest(server().newAgent(), "GET", "/api/auth/get-session"))
    expect(session.status).toBe(200)

    const webhook = await Effect.runPromise(
      authRequest(server().newAgent(), "POST", "/api/v1/deployments", {
        environment: "production",
        service: "api",
        commitSha: "abc123def456"
      })
    )
    expect(webhook.status).toBe(401)
    expect((webhook.body as { _tag?: string })._tag).toBe("InvalidApiKey")
  })
})

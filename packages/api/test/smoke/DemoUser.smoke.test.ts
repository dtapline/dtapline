import { it } from "@effect/vitest"
import { Effect } from "effect"
import { describe, expect } from "vitest"
import { authRequest, setupTestServer, signUp } from "./_testApp.js"

/**
 * Smoke tests for the read-only role: a demo user can read, but every write is answered with 403.
 * Only signing out is allowed.
 */
describe("Demo user Smoke Tests", () => {
  const setupDemoUser = Effect.gen(function*() {
    const server = yield* setupTestServer()
    const app = server.newAgent()
    const email = `demo-${Date.now()}-${Math.floor(Math.random() * 1000000)}@example.com`
    yield* signUp(app, email)
    const created = yield* authRequest(app, "POST", "/api/v1/projects", { name: "Before the role change" })
    expect(created.status).toBe(200)
    yield* Effect.promise(() => server.db.collection("user").updateOne({ email }, { $set: { role: "demoUser" } }))
    return app
  })

  it.scoped("can read", () =>
    Effect.gen(function*() {
      const app = yield* setupDemoUser

      const me = yield* authRequest(app, "GET", "/api/v1/user/me")
      expect(me.status).toBe(200)
      expect((me.body as { role: string }).role).toBe("demoUser")

      const projects = yield* authRequest(app, "GET", "/api/v1/projects")
      expect(projects.status).toBe(200)
      expect((projects.body as { projects: Array<unknown> }).projects).toHaveLength(1)
    }))

  it.scoped("gets 403 for writes", () =>
    Effect.gen(function*() {
      const app = yield* setupDemoUser
      const projects = yield* authRequest(app, "GET", "/api/v1/projects")
      const { id } = (projects.body as { projects: Array<{ id: string }> }).projects[0]!

      const writes: Array<[string, string, unknown]> = [
        ["POST", "/api/v1/projects", { name: "Another" }],
        ["PUT", `/api/v1/projects/${id}`, { name: "Renamed" }],
        ["DELETE", `/api/v1/projects/${id}`, undefined],
        ["POST", "/api/v1/environments", { slug: "production", name: "Production" }],
        ["POST", `/api/v1/projects/${id}/api-keys`, { name: "Key" }],
        ["POST", "/api/auth/update-user", { name: "Renamed" }]
      ]
      for (const [method, path, body] of writes) {
        const response = yield* authRequest(app, method, path, body)
        expect([method, path, response.status]).toEqual([method, path, 403])
      }

      const after = yield* authRequest(app, "GET", `/api/v1/projects/${id}`)
      expect((after.body as { name: string }).name).toBe("Before the role change")
    }))

  it.scoped("can sign out", () =>
    Effect.gen(function*() {
      const app = yield* setupDemoUser

      const response = yield* authRequest(app, "POST", "/api/auth/sign-out", {})
      expect(response.status).toBe(200)

      const me = yield* authRequest(app, "GET", "/api/v1/user/me")
      expect(me.status).toBe(401)
    }))
})

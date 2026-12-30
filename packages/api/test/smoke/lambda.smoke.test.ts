import type { Project } from "@dtapline/domain/Project"
import type { User } from "@dtapline/domain/User"
import { describe, expect, it } from "vitest"
import {
  COLD_START_TIMEOUT_MS,
  configureLambdaEnv,
  cookiePairs,
  invoke,
  type LambdaHandler,
  TEST_ORIGIN
} from "./_lambdaTestKit.js"

/**
 * Smoke tests for the REAL Lambda entry point (`src/lambda.ts`), exercised with
 * synthetic API Gateway HTTP API (payload 2.0) events. Uses the real `AppLive`
 * (config from environment, no broadcast backend configured => no-op broadcasts)
 * on top of the in-memory MongoDB replica set. No sockets, no spawned processes.
 */
describe.sequential("Lambda handler smoke tests", { timeout: COLD_START_TIMEOUT_MS }, () => {
  let handler: LambdaHandler
  let sessionCookies: Array<string> = []
  const email = `lambda-smoke-${Date.now()}@example.com`

  it("loads the real handler from lambda.ts", async () => {
    configureLambdaEnv()
    // lambda.ts reads CORS_ORIGINS at import time, so it must be imported after the env is set
    const lambda = await import("../../src/lambda.js")
    handler = lambda.handler as LambdaHandler
    expect(typeof handler).toBe("function")
  })

  it("POST /api/auth/sign-up/email creates a user and sets a session cookie", async () => {
    const response = await invoke(handler, {
      method: "POST",
      path: "/api/auth/sign-up/email",
      body: { email, password: "testpass123", name: "Lambda Smoke" }
    })

    expect(response.statusCode).toBe(200)
    expect(response.headers["content-type"]).toContain("application/json")

    const body = response.json<{ token: string; user: User }>()
    expect(body.user.email).toBe(email)
    expect(body.user.name).toBe("Lambda Smoke")
    expect(typeof body.token).toBe("string")

    expect(response.cookies.length).toBeGreaterThan(0)
    const sessionCookie = response.cookies.find((cookie) => cookie.includes("session_token"))
    expect(sessionCookie).toBeDefined()
    expect(sessionCookie).toContain("HttpOnly")

    sessionCookies = cookiePairs(response.cookies)
  })

  it("GET /api/v1/projects with the session cookie returns an empty project list", async () => {
    const response = await invoke(handler, {
      method: "GET",
      path: "/api/v1/projects",
      cookies: sessionCookies
    })

    expect(response.statusCode).toBe(200)
    expect(response.headers["content-type"]).toContain("application/json")
    expect(response.json<{ projects: Array<Project> }>()).toEqual({ projects: [] })
  })

  it("POST /api/v1/projects creates a project from a JSON body", async () => {
    const before = Date.now()
    const response = await invoke(handler, {
      method: "POST",
      path: "/api/v1/projects",
      cookies: sessionCookies,
      body: { name: "Lambda Project", description: "Created through the Lambda handler" }
    })

    expect(response.statusCode).toBe(200)
    expect(response.headers["content-type"]).toContain("application/json")

    const { project } = response.json<{ project: Record<string, unknown> }>()
    expect(project).toMatchObject({
      name: "Lambda Project",
      description: "Created through the Lambda handler",
      tier: "free"
    })
    expect(typeof project.id).toBe("string")
    expect(typeof project.userId).toBe("string")

    // Dates are serialised as ISO-8601 strings
    for (const field of ["createdAt", "updatedAt"] as const) {
      const value = project[field]
      expect(typeof value).toBe("string")
      expect(new Date(value as string).toISOString()).toBe(value)
      expect(new Date(value as string).getTime()).toBeGreaterThanOrEqual(before - 1000)
      expect(new Date(value as string).getTime()).toBeLessThanOrEqual(Date.now() + 1000)
    }

    // ... and the project is visible in a follow-up authenticated GET
    const list = await invoke(handler, { method: "GET", path: "/api/v1/projects", cookies: sessionCookies })
    expect(list.statusCode).toBe(200)
    const { projects } = list.json<{ projects: Array<Project> }>()
    expect(projects.map((p) => p.id)).toEqual([project.id])
  })

  it("rejects an invalid JSON payload with a client error", async () => {
    const response = await invoke(handler, {
      method: "POST",
      path: "/api/v1/projects",
      cookies: sessionCookies,
      body: { name: "" }
    })

    expect(response.statusCode).toBe(400)
  })

  it("GET /api/v1/projects without a session returns 401", async () => {
    const response = await invoke(handler, { method: "GET", path: "/api/v1/projects" })
    expect(response.statusCode).toBe(401)
  })

  it("GET an unknown route returns 404", async () => {
    const response = await invoke(handler, {
      method: "GET",
      path: "/api/v1/does-not-exist",
      cookies: sessionCookies
    })
    expect(response.statusCode).toBe(404)
  })

  it("applies the CORS configuration from CORS_ORIGINS", async () => {
    const response = await invoke(handler, {
      method: "OPTIONS",
      path: "/api/v1/projects",
      headers: {
        origin: TEST_ORIGIN,
        "access-control-request-method": "GET"
      }
    })

    expect(response.statusCode).toBeLessThan(300)
    expect(response.headers["access-control-allow-origin"]).toBe(TEST_ORIGIN)
    expect(response.headers["access-control-allow-credentials"]).toBe("true")
  })
})

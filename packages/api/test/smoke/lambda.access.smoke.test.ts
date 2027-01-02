import type { Project } from "@dtapline/domain/Project"
import type { Service } from "@dtapline/domain/Service"
import { describe, expect, it } from "vitest"
import { configureLambdaEnv, cookiePairs, invoke, type LambdaHandler } from "./_lambdaTestKit.js"

/**
 * Smoke tests for access to resources through the REAL Lambda entry point (`src/lambda.ts`):
 * a session is required, and a user only reaches their own projects, services and API keys.
 */
describe.sequential("Lambda handler access smoke tests", () => {
  let handler: LambdaHandler
  let cookiesA: Array<string> = []
  let cookiesB: Array<string> = []
  let projectA: Project
  let serviceA: Service
  let apiKeyIdA: string

  const signUp = async (name: string) => {
    const response = await invoke(handler, {
      method: "POST",
      path: "/api/auth/sign-up/email",
      body: { email: `lambda-access-${name}-${Date.now()}@example.com`, password: "testpass123", name }
    })
    expect(response.statusCode).toBe(200)
    return cookiePairs(response.cookies)
  }

  it("sets up two users and a project with a service and an API key", async () => {
    configureLambdaEnv()
    handler = (await import("../../src/lambda.js")).handler as LambdaHandler

    cookiesA = await signUp("a")
    cookiesB = await signUp("b")

    const project = await invoke(handler, {
      method: "POST",
      path: "/api/v1/projects",
      cookies: cookiesA,
      body: { name: "Lambda access project" }
    })
    expect(project.statusCode).toBe(200)
    projectA = project.json<{ project: Project }>().project

    const service = await invoke(handler, {
      method: "POST",
      path: `/api/v1/projects/${projectA.id}/services`,
      cookies: cookiesA,
      body: { slug: "api", name: "API" }
    })
    expect(service.statusCode).toBe(200)
    serviceA = service.json<{ service: Service }>().service

    const apiKey = await invoke(handler, {
      method: "POST",
      path: `/api/v1/projects/${projectA.id}/api-keys`,
      cookies: cookiesA,
      body: { name: "CI key" }
    })
    expect(apiKey.statusCode).toBe(200)
    apiKeyIdA = apiKey.json<{ id: string }>().id
  }, 60_000)

  it("returns 401 without a session", async () => {
    for (
      const [method, path, body] of [
        ["GET", `/api/v1/projects/${projectA.id}`, undefined],
        ["PUT", `/api/v1/projects/${projectA.id}`, { name: "renamed" }],
        ["DELETE", `/api/v1/projects/${projectA.id}`, undefined],
        ["GET", `/api/v1/projects/${projectA.id}/api-keys`, undefined],
        ["DELETE", `/api/v1/projects/${projectA.id}/services/${serviceA.id}/hard`, undefined],
        ["DELETE", `/api/v1/projects/${projectA.id}/api-keys/${apiKeyIdA}`, undefined]
      ] as const
    ) {
      const response = await invoke(handler, { method, path, ...(body ? { body } : {}) })
      expect([method, path, response.statusCode]).toEqual([method, path, 401])
    }
  })

  it("returns 404 for another user's project, service and API key", async () => {
    for (
      const [method, path, body] of [
        ["GET", `/api/v1/projects/${projectA.id}`, undefined],
        ["PUT", `/api/v1/projects/${projectA.id}`, { name: "renamed" }],
        ["DELETE", `/api/v1/projects/${projectA.id}`, undefined],
        ["POST", `/api/v1/projects/${projectA.id}/api-keys`, { name: "extra key" }],
        ["POST", `/api/v1/projects/${projectA.id}/services`, { slug: "extra", name: "Extra" }],
        ["PUT", `/api/v1/projects/${projectA.id}/services/${serviceA.id}`, { name: "renamed" }],
        ["DELETE", `/api/v1/projects/${projectA.id}/services/${serviceA.id}/hard`, undefined],
        ["DELETE", `/api/v1/projects/${projectA.id}/api-keys/${apiKeyIdA}`, undefined]
      ] as const
    ) {
      const response = await invoke(handler, { method, path, cookies: cookiesB, ...(body ? { body } : {}) })
      expect([method, path, response.statusCode]).toEqual([method, path, 404])
    }
  })

  it("leaves the project, its service and its API key as they were", async () => {
    const project = await invoke(handler, {
      method: "GET",
      path: `/api/v1/projects/${projectA.id}`,
      cookies: cookiesA
    })
    expect(project.statusCode).toBe(200)
    expect(project.json<Project>().name).toBe("Lambda access project")

    const services = await invoke(handler, {
      method: "GET",
      path: `/api/v1/projects/${projectA.id}/services`,
      cookies: cookiesA
    })
    expect(services.json<{ services: Array<Service> }>().services.map((s) => s.name)).toEqual(["API"])

    const apiKeys = await invoke(handler, {
      method: "GET",
      path: `/api/v1/projects/${projectA.id}/api-keys`,
      cookies: cookiesA
    })
    expect(apiKeys.json<{ apiKeys: Array<{ id: string }> }>().apiKeys.map((k) => k.id)).toEqual([apiKeyIdA])
  })
})

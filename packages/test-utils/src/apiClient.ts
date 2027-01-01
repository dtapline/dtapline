/**
 * Minimal fetch-based client for the Dtapline HTTP API, used by the smoke tests to
 * arrange state (users, projects, API keys) and to observe results. It speaks plain
 * HTTP + JSON on purpose, so it stays valid whatever the server is built with.
 */

import { randomUUID } from "node:crypto"

export interface ApiResponse<T = unknown> {
  readonly status: number
  readonly body: T
}

export interface DeploymentSummary {
  readonly id: string
  readonly version: string
  readonly commitSha: string
  readonly status: string
  readonly environment: { readonly slug: string; readonly name: string }
  readonly service: { readonly slug: string; readonly name: string }
}

export interface ApiClient {
  readonly signUp: (email: string, password?: string, name?: string) => Promise<void>
  readonly createProject: (name: string) => Promise<{ readonly id: string; readonly name: string }>
  readonly createApiKey: (projectId: string, name: string) => Promise<string>
  readonly listDeployments: (
    projectId: string
  ) => Promise<{ readonly deployments: ReadonlyArray<DeploymentSummary>; readonly total: number }>
}

/** Sends a JSON request, optionally authenticated by a session cookie or an API key (Bearer). */
export const sendJson = async <T = unknown>(
  baseUrl: string,
  method: string,
  path: string,
  options: {
    readonly origin: string
    readonly body?: unknown
    readonly cookie?: string
    readonly bearer?: string
  }
): Promise<ApiResponse<T> & { readonly setCookies: ReadonlyArray<string> }> => {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      origin: options.origin,
      accept: "application/json",
      ...(options.body === undefined ? {} : { "content-type": "application/json" }),
      ...(options.cookie === undefined ? {} : { cookie: options.cookie }),
      ...(options.bearer === undefined ? {} : { authorization: `Bearer ${options.bearer}` })
    },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) })
  })
  const text = await response.text()
  return {
    status: response.status,
    body: (text.length > 0 ? JSON.parse(text) : undefined) as T,
    setCookies: response.headers.getSetCookie()
  }
}

/** Creates a client whose session cookie is established by `signUp`. */
export const makeApiClient = (baseUrl: string, origin: string): ApiClient => {
  let cookie: string | undefined

  const authed = async <T>(method: string, path: string, body?: unknown) => {
    const response = await sendJson<T>(baseUrl, method, path, {
      origin,
      ...(body === undefined ? {} : { body }),
      ...(cookie === undefined ? {} : { cookie })
    })
    if (response.status >= 400) {
      throw new Error(`${method} ${path} failed with ${response.status}: ${JSON.stringify(response.body)}`)
    }
    return response.body
  }

  return {
    signUp: async (email, password = `smoke-${randomUUID()}`, name = "Smoke User") => {
      const response = await sendJson(baseUrl, "POST", "/api/auth/sign-up/email", {
        origin,
        body: { email, password, name }
      })
      if (response.status !== 200) {
        throw new Error(`Sign up failed with ${response.status}: ${JSON.stringify(response.body)}`)
      }
      cookie = response.setCookies.map((setCookie) => setCookie.split(";")[0]).join("; ")
    },
    createProject: async (name) =>
      (await authed<{ project: { id: string; name: string } }>("POST", "/api/v1/projects", { name })).project,
    createApiKey: async (projectId, name) => {
      const created = await authed<{ key?: string }>("POST", `/api/v1/projects/${projectId}/api-keys`, {
        name,
        scopes: ["deployments:write"]
      })
      if (created.key === undefined) throw new Error("API key response did not include the plain key")
      return created.key
    },
    listDeployments: (projectId) =>
      authed<{ deployments: Array<DeploymentSummary>; total: number }>(
        "GET",
        `/api/v1/projects/${projectId}/deployments`
      )
  }
}

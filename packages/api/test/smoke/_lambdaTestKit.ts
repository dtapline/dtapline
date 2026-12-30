import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2, Context } from "aws-lambda"
import { inject } from "vitest"

export const TEST_ORIGIN = "http://localhost:5173"

/**
 * Per-test timeout for these suites. Importing `lambda.ts` (the full `AppLive` graph plus the
 * AWS SDK clients) and building its runtime on the first request is CPU-bound cold-start work:
 * ~1-2 s alone, but 3-4x that wall-clock when a full parallel run (and a busy host) competes
 * for CPU, which can exceed vitest's 5 s default.
 */
export const COLD_START_TIMEOUT_MS = 30_000

/**
 * Sets the environment the real Lambda entry points read their configuration from
 * (see `ServerConfigLive` and `Layers.ts`). Must run BEFORE `lambda.ts` is imported,
 * because `lambda.ts` reads `CORS_ORIGINS` at module load time.
 *
 * Each call uses a fresh database name on the in-memory replica set for isolation.
 * WS_API_URL / WS_CONNECTIONS_TABLE are removed so the real `AppLive` selects its
 * own no-op broadcast service instead of reaching for AWS.
 */
export const configureLambdaEnv = () => {
  const url = new URL(inject("mongoUri"))
  url.pathname = `/test-lambda-smoke-${Date.now()}-${Math.floor(Math.random() * 1000000)}`

  process.env.MONGODB_URI = url.toString()
  process.env.AUTH_SECRET = "test-secret-key-for-lambda-smoke-tests-only"
  process.env.AUTH_URL = "http://localhost:3000"
  process.env.CORS_ORIGINS = TEST_ORIGIN
  process.env.SELF_HOSTED = "false"
  delete process.env.GITHUB_CLIENT_ID
  delete process.env.GITHUB_CLIENT_SECRET
  delete process.env.WS_API_URL
  delete process.env.WS_CONNECTIONS_TABLE
}

export const lambdaContext: Context = {
  callbackWaitsForEmptyEventLoop: true,
  functionName: "dtapline-api-smoke",
  functionVersion: "$LATEST",
  invokedFunctionArn: "arn:aws:lambda:eu-west-1:000000000000:function:dtapline-api-smoke",
  memoryLimitInMB: "512",
  awsRequestId: "00000000-0000-0000-0000-000000000000",
  logGroupName: "/aws/lambda/dtapline-api-smoke",
  logStreamName: "smoke",
  getRemainingTimeInMillis: () => 30_000,
  done: () => undefined,
  fail: () => undefined,
  succeed: () => undefined
}

export interface HttpRequest {
  readonly method: string
  readonly path: string
  readonly body?: unknown
  /** Cookies to send, as `name=value` pairs */
  readonly cookies?: ReadonlyArray<string>
  readonly headers?: Record<string, string>
}

/** Builds an API Gateway HTTP API (payload format 2.0) proxy event. */
export const apiGatewayEvent = (request: HttpRequest): APIGatewayProxyEventV2 => {
  const [rawPath = "/", rawQueryString = ""] = request.path.split("?")
  const body = request.body === undefined ? undefined : JSON.stringify(request.body)
  const now = new Date()

  return {
    version: "2.0",
    routeKey: "$default",
    rawPath,
    rawQueryString,
    ...(request.cookies && request.cookies.length > 0 ? { cookies: [...request.cookies] } : {}),
    headers: {
      accept: "application/json",
      host: "api.example.test",
      origin: TEST_ORIGIN,
      "user-agent": "vitest-lambda-smoke",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...request.headers
    },
    requestContext: {
      accountId: "000000000000",
      apiId: "smoke-api",
      domainName: "api.example.test",
      domainPrefix: "api",
      http: {
        method: request.method,
        path: rawPath,
        protocol: "HTTP/1.1",
        sourceIp: "127.0.0.1",
        userAgent: "vitest-lambda-smoke"
      },
      requestId: "smoke-request",
      routeKey: "$default",
      stage: "$default",
      time: now.toUTCString(),
      timeEpoch: now.getTime()
    },
    ...(body === undefined ? {} : { body }),
    isBase64Encoded: false
  }
}

export type LambdaHandler = (event: APIGatewayProxyEventV2, context: Context) => Promise<unknown>

export interface HttpResponse {
  readonly statusCode: number
  readonly headers: Record<string, string>
  readonly cookies: ReadonlyArray<string>
  readonly body: string
  readonly json: <T = unknown>() => T
}

/** Invokes a Lambda handler with a v2 event and normalises the structured result. */
export const invoke = async (handler: LambdaHandler, request: HttpRequest): Promise<HttpResponse> => {
  const result = (await handler(apiGatewayEvent(request), lambdaContext)) as APIGatewayProxyStructuredResultV2
  const body = result.body ?? ""
  return {
    statusCode: result.statusCode ?? 0,
    headers: Object.fromEntries(
      Object.entries(result.headers ?? {}).map(([name, value]) => [name.toLowerCase(), String(value)])
    ),
    cookies: result.cookies ?? [],
    body,
    json: <T = unknown>() => JSON.parse(body) as T
  }
}

/** Reduces `Set-Cookie` values to the `name=value` pairs a client would send back. */
export const cookiePairs = (setCookies: ReadonlyArray<string>): Array<string> =>
  setCookies.map((cookie) => cookie.split(";")[0]!.trim())

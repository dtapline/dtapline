import { DynamoDBStore } from "@effect-aws/dynamodb"
import { LambdaHandler } from "@effect-aws/lambda"
import type { Context } from "aws-lambda"
import { Effect, Layer } from "effect"
import { describe, expect, it } from "vitest"
import {
  COLD_START_TIMEOUT_MS,
  configureLambdaEnv,
  invoke,
  lambdaContext,
  type LambdaHandler as ApiLambdaHandler
} from "./_lambdaTestKit.js"

type ConnectionItem = { connectionId: string; userId: string; ttl: number }

/**
 * In-memory stand-in for the DynamoDB connections table. It replaces
 * `ConnectionsStoreLive` (which `websocket-lambda.ts` hardwires to DynamoDB) and
 * implements only the operations the WebSocket handler uses.
 */
const makeInMemoryConnectionsStore = () => {
  const items = new Map<string, ConnectionItem>()
  const store = {
    put: (args: { Item: ConnectionItem }) =>
      Effect.sync(() => {
        items.set(args.Item.connectionId, args.Item)
        return undefined
      }),
    delete: (args: { Key: { connectionId: string } }) =>
      Effect.sync(() => {
        items.delete(args.Key.connectionId)
        return undefined
      })
  }
  return { items, layer: Layer.succeed(DynamoDBStore, store as unknown as DynamoDBStore.Type) }
}

const websocketEvent = (
  eventType: "CONNECT" | "MESSAGE" | "DISCONNECT",
  connectionId: string,
  queryStringParameters?: Record<string, string>
) => ({
  requestContext: {
    routeKey: eventType === "CONNECT" ? "$connect" : eventType === "DISCONNECT" ? "$disconnect" : "$default",
    eventType,
    extendedRequestId: "smoke-extended-request",
    requestTime: "30/Dec/2026:12:00:00 +0000",
    messageDirection: "IN",
    stage: "prod",
    connectedAt: Date.now(),
    requestTimeEpoch: Date.now(),
    identity: { sourceIp: "127.0.0.1" },
    requestId: "smoke-request",
    domainName: "ws.example.test",
    connectionId,
    apiId: "smoke-ws-api",
    ...(eventType === "MESSAGE" ? { messageId: "smoke-message" } : {}),
    ...(eventType === "DISCONNECT" ? { disconnectStatusCode: 1005, disconnectReason: "" } : {})
  },
  ...(queryStringParameters ? { queryStringParameters } : {}),
  isBase64Encoded: false
})

/**
 * Smoke tests for the WebSocket Lambda handler logic (`src/Websocket/handler.ts`),
 * composed like `websocket-lambda.ts` (LambdaHandler.make + handler + layer) but with
 * an in-memory connections store instead of DynamoDB. Session validation runs against
 * the in-memory MongoDB replica set, using a real Better Auth session.
 */
describe.sequential("WebSocket Lambda handler smoke tests", { timeout: COLD_START_TIMEOUT_MS }, () => {
  const connections = makeInMemoryConnectionsStore()
  let handler: (event: unknown, context: Context) => Promise<unknown>
  let sessionToken: string
  let userId: string

  it("sets up the handler and a real Better Auth session", async () => {
    configureLambdaEnv()

    // Sign up through the real API Lambda to obtain a genuine session in MongoDB
    const api = (await import("../../src/lambda.js")).handler as ApiLambdaHandler
    const signUp = await invoke(api, {
      method: "POST",
      path: "/api/auth/sign-up/email",
      body: { email: `ws-smoke-${Date.now()}@example.com`, password: "testpass123", name: "WS Smoke" }
    })
    expect(signUp.statusCode).toBe(200)
    const body = signUp.json<{ token: string; user: { id: string } }>()
    sessionToken = body.token
    userId = body.user.id

    const { handler: wsHandler } = await import("../../src/Websocket/handler.js")
    const { MongoDBLive } = await import("../../src/MongoDB.js")
    const { ServerConfigLive } = await import("../../src/Config.js")

    handler = LambdaHandler.make({
      handler: wsHandler,
      layer: Layer.merge(connections.layer, MongoDBLive.pipe(Layer.provide(ServerConfigLive)))
    }) as typeof handler
  })

  it("$connect with a valid session token is accepted and the connection is stored", async () => {
    const result = await handler(websocketEvent("CONNECT", "conn-valid", { token: sessionToken }), lambdaContext)

    expect(result).toEqual({ statusCode: 200 })
    expect(connections.items.size).toBe(1)
    const stored = connections.items.get("conn-valid")
    expect(stored?.userId).toBe(userId)
    expect(stored?.ttl).toBeGreaterThan(Math.floor(Date.now() / 1000))
  })

  it("$connect with an unknown session token is rejected and nothing is stored", async () => {
    await expect(
      handler(websocketEvent("CONNECT", "conn-bad-token", { token: "not-a-real-session-token" }), lambdaContext)
    ).rejects.toThrow(/Invalid session token/)

    expect(connections.items.has("conn-bad-token")).toBe(false)
    expect(connections.items.size).toBe(1)
  })

  it("$connect without a token is rejected and nothing is stored", async () => {
    await expect(handler(websocketEvent("CONNECT", "conn-no-token"), lambdaContext)).rejects.toThrow(
      /No session token provided/
    )

    expect(connections.items.has("conn-no-token")).toBe(false)
    expect(connections.items.size).toBe(1)
  })

  it("$default is ignored and leaves the store untouched", async () => {
    const result = await handler(websocketEvent("MESSAGE", "conn-valid"), lambdaContext)

    expect(result).toEqual({ statusCode: 200 })
    expect([...connections.items.keys()]).toEqual(["conn-valid"])
  })

  it("$disconnect removes the stored connection", async () => {
    const result = await handler(websocketEvent("DISCONNECT", "conn-valid"), lambdaContext)

    expect(result).toEqual({ statusCode: 200 })
    expect(connections.items.size).toBe(0)
  })
})

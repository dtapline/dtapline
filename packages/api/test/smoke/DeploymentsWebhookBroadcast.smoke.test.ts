import { it } from "@effect/vitest"
import * as bcrypt from "bcryptjs"
import { Effect, Layer } from "effect"
import { ObjectId } from "mongodb"
import { describe, expect } from "vitest"
import { BroadcastService } from "../../src/Services/BroadcastService.js"
import { seedAccount } from "./_accounts.js"
import { bearerRequest, setupTestServer } from "./_testApp.js"

/**
 * Smoke tests for who is notified about a deployment reported through the webhook:
 * the connections of the user that owns the project of the API key, and nobody else.
 */
describe("Deployments Webhook broadcast Smoke Tests", () => {
  interface Sent {
    readonly userId: string
    readonly event: unknown
  }

  const setup = Effect.gen(function*() {
    const sent: Array<Sent> = []
    const broadcast = Layer.succeed(
      BroadcastService,
      BroadcastService.of({
        sendToUser: (userId, event) => Effect.sync(() => void sent.push({ userId, event }))
      })
    )
    const server = yield* setupTestServer({ broadcast })
    const a = yield* seedAccount(server, "broadcast-a")
    const b = yield* seedAccount(server, "broadcast-b")
    sent.length = 0
    return { server, a, b, sent }
  })

  const payload = { environment: "production", service: "api", commitSha: "0123456789ab", version: "2.0.0" }

  it.scoped("notifies only the owner of the project the API key belongs to", () =>
    Effect.gen(function*() {
      const { a, b, sent, server } = yield* setup

      const first = yield* bearerRequest(server.newAgent(), "POST", "/api/v1/deployments", a.main.apiKey.key, payload)
      expect(first.status).toBe(200)
      expect(sent.map((s) => s.userId)).toEqual([a.userId])
      expect((sent[0]!.event as { message: { projectId: string } }).message.projectId).toBe(a.main.project.id)

      sent.length = 0
      const second = yield* bearerRequest(server.newAgent(), "POST", "/api/v1/deployments", b.other.apiKey.key, payload)
      expect(second.status).toBe(200)
      expect(sent.map((s) => s.userId)).toEqual([b.userId])
      expect((sent[0]!.event as { message: { projectId: string } }).message.projectId).toBe(b.other.project.id)
    }))

  it.scoped("does not accept a key whose user does not own its project", () =>
    Effect.gen(function*() {
      const { a, b, sent, server } = yield* setup
      const plainKey = "cm_keyofanotheruserxxxxxxxxxxxxxxxxxxxxxx"

      yield* Effect.promise(async () =>
        server.db.collection("api_keys").insertOne({
          _id: new ObjectId(),
          projectId: a.main.project.id,
          userId: b.userId,
          keyHash: await bcrypt.hash(plainKey, 4),
          keyPrefix: plainKey.substring(0, 8),
          name: "mismatched",
          scopes: ["deployments:write"],
          createdAt: new Date(),
          lastUsedAt: null,
          expiresAt: null
        })
      )

      const response = yield* bearerRequest(server.newAgent(), "POST", "/api/v1/deployments", plainKey, {
        ...payload,
        version: "9.9.9"
      })

      expect(response.status).toBe(401)
      expect((response.body as { _tag?: string })._tag).toBe("InvalidApiKey")
      expect(JSON.stringify(response.body)).not.toContain(a.main.project.id)
      expect(sent).toEqual([])
      const key = yield* Effect.promise(() => server.db.collection("api_keys").findOne({ name: "mismatched" }))
      expect(key?.lastUsedAt).toBeNull()
      const recorded = yield* Effect.promise(() =>
        server.db.collection("deployments").countDocuments({ projectId: a.main.project.id, version: "9.9.9" })
      )
      expect(recorded).toBe(0)
    }))
})

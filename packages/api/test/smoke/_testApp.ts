import type { User } from "@dtapline/domain/User"
import { Etag, HttpApiBuilder } from "@effect/platform"
import { NodeContext, NodeHttpPlatform, NodeHttpServer } from "@effect/platform-node"
import { Effect, Exit, Layer, Scope } from "effect"
import type { Db } from "mongodb"
import { MongoClient } from "mongodb"
import * as http from "node:http"
import supertest from "supertest"
import { afterAll, beforeAll, inject } from "vitest"
import { DtaplineApiLive } from "../../src/Api/DtaplineApiLive.js"
import { BetterAuthLive } from "../../src/Auth.js"
import { ServerConfigService } from "../../src/Config.js"
import { MongoClientTag, MongoDatabase } from "../../src/MongoDB.js"
import { ApiKeysRepositoryLive } from "../../src/Repositories/ApiKeysRepository.js"
import { DeploymentsRepositoryLive } from "../../src/Repositories/DeploymentsRepository.js"
import { EnvironmentsRepositoryLive } from "../../src/Repositories/EnvironmentsRepository.js"
import { ProjectsRepositoryLive } from "../../src/Repositories/ProjectsRepository.js"
import { ServicesRepositoryLive } from "../../src/Repositories/ServicesRepository.js"
import { VersionPatternsRepositoryLive } from "../../src/Repositories/VersionPatternsRepository.js"
import { AuthorizationServiceLive } from "../../src/Services/AuthorizationService.js"
import { AuthServiceLive } from "../../src/Services/AuthService.js"
import type { BroadcastService } from "../../src/Services/BroadcastService.js"
import { BroadcastServiceNoop } from "../../src/Services/BroadcastService.js"
import { ComparisonServiceLive } from "../../src/Services/ComparisonService.js"
import { DeploymentServiceLive } from "../../src/Services/DeploymentService.js"
import { MatrixServiceLive } from "../../src/Services/MatrixService.js"
import { AuthenticationMiddlewareLive } from "../../src/Utils/AuthenticationMiddleware.js"
import { DemoUserMiddlewareLive } from "../../src/Utils/DemoUserMiddleware.js"
import { OwnerScopeMiddlewareLive } from "../../src/Utils/OwnerScopeMiddleware.js"

/** A supertest agent with a cookie jar for session-based auth. */
export type TestApp = InstanceType<typeof supertest.agent>

/** A running test server: several agents (each with its own cookie jar) can talk to it. */
export interface TestServer {
  /** The database the server runs on, for arranging or inspecting state directly */
  readonly db: Db
  /** A new supertest agent with an empty cookie jar */
  readonly newAgent: () => TestApp
}

export interface TestServerOptions {
  /** Replaces the no-op broadcast service, e.g. to record what would be sent to WebSocket clients */
  readonly broadcast?: Layer.Layer<BroadcastService>
}

/**
 * Sets up a full test application instance backed by in-memory MongoDB.
 * Each call creates a unique database to ensure test isolation.
 *
 * Serves the API with NodeHttpServer on a loopback-only ephemeral port.
 *
 * Returns a scoped Effect — use with `it.scoped` in each test. The MongoDB
 * connection is automatically released when the scope closes.
 */
export const setupTestServer = (options: TestServerOptions = {}) =>
  Effect.gen(function*() {
    const mongoUri = inject("mongoUri")

    const client = yield* Effect.acquireRelease(
      Effect.promise(() => new MongoClient(mongoUri).connect()),
      (c) => Effect.promise(() => c.close())
    )

    const dbName = `test-smoke-${Date.now()}-${Math.floor(Math.random() * 1000000)}`
    const db = client.db(dbName)

    const mongoLayer = Layer.mergeAll(
      Layer.succeed(MongoDatabase, db),
      Layer.succeed(MongoClientTag, client)
    )

    const configLayer = Layer.succeed(ServerConfigService, {
      mongodbUri: mongoUri,
      corsOrigins: ["http://localhost:5173"],
      authSecret: "test-secret-key-for-smoke-tests-only",
      authUrl: "http://localhost:3000",
      selfHosted: false,
      githubClientId: null,
      githubClientSecret: null
    })

    const repositoriesLayer = Layer.mergeAll(
      ProjectsRepositoryLive,
      EnvironmentsRepositoryLive,
      ServicesRepositoryLive.pipe(Layer.provide(ProjectsRepositoryLive)),
      DeploymentsRepositoryLive,
      ApiKeysRepositoryLive,
      VersionPatternsRepositoryLive
    ).pipe(Layer.provide(mongoLayer))

    const servicesLayer = Layer.mergeAll(
      DeploymentServiceLive,
      MatrixServiceLive,
      ComparisonServiceLive
    ).pipe(Layer.provide(repositoriesLayer))

    const betterAuthLayer = BetterAuthLive.pipe(
      Layer.provide(mongoLayer),
      Layer.provide(configLayer)
    )

    const authServiceLayer = AuthServiceLive.pipe(
      Layer.provide(betterAuthLayer)
    )

    const demoUserMiddlewareLayer = DemoUserMiddlewareLive.pipe(
      Layer.provide(AuthorizationServiceLive),
      Layer.provide(authServiceLayer)
    )

    const authenticationMiddlewareLayer = AuthenticationMiddlewareLive.pipe(
      Layer.provide(authServiceLayer)
    )

    const appLayer = DtaplineApiLive.pipe(
      Layer.provide(options.broadcast ?? BroadcastServiceNoop),
      Layer.provide(authenticationMiddlewareLayer),
      Layer.provide(OwnerScopeMiddlewareLive),
      Layer.provide(demoUserMiddlewareLayer),
      Layer.provide(authServiceLayer),
      Layer.provide(betterAuthLayer),
      Layer.provide(servicesLayer),
      Layer.provide(repositoriesLayer),
      Layer.provide(mongoLayer),
      Layer.provide(configLayer)
    )

    // Build the raw HttpApp and serve it.
    //
    // IMPORTANT: Router.Live and Middleware.layer must be merged into the *same*
    // Layer.provide call as appLayer (DtaplineApiLive + its groups). Each group
    // internally calls Router.use(), which does Layer.provide(Router.Live) — but
    // Effect's Layer memoization means it reuses an existing Router.Live from
    // context rather than creating a fresh one. If Router.Live is provided
    // separately (a second Effect.provide), it arrives after the groups are built,
    // so every group gets its own fresh empty router and the outer httpApp sees an
    // empty router → every route returns 404.
    //
    // Solution: merge appLayer + platform layers into one and provide in one call.
    const fullLayer = Layer.mergeAll(
      appLayer,
      NodeHttpPlatform.layer,
      NodeContext.layer,
      Etag.layer,
      HttpApiBuilder.Router.Live,
      HttpApiBuilder.Middleware.layer
    )

    // Bind 127.0.0.1 explicitly. When supertest is handed a bare handler it calls `listen(0)`,
    // which binds the wildcard address; on macOS that can pick an ephemeral port that another
    // process already holds on 127.0.0.1 (dev servers, mongod, ...), and since the client connects
    // to 127.0.0.1 the request lands on that foreign process (404, foreign 401, "socket hang up").
    const server = yield* NodeHttpServer.make(() => http.createServer(), { port: 0, host: "127.0.0.1" })

    yield* HttpApiBuilder.httpApp.pipe(
      Effect.flatMap((app) => server.serve(app)),
      Effect.provide(fullLayer)
    )

    if (server.address._tag !== "TcpAddress") {
      return yield* Effect.die(new Error(`Expected a TCP address, got ${server.address._tag}`))
    }

    const baseUrl = `http://127.0.0.1:${server.address.port}`

    const testServer: TestServer = { db, newAgent: () => supertest.agent(baseUrl) }
    return testServer
  })

/**
 * Starts one test server for an entire `describe` block (instead of one per test) and stops it afterwards.
 * Use inside `describe.sequential`.
 */
export const useTestServer = (options: TestServerOptions = {}): () => TestServer => {
  const scope = Effect.runSync(Scope.make())
  let server: TestServer | undefined

  beforeAll(async () => {
    server = await Effect.runPromise(Scope.extend(setupTestServer(options), scope))
  }, 60_000)

  afterAll(() => Effect.runPromise(Scope.close(scope, Exit.void)))

  return () => {
    if (server === undefined) throw new Error("The test server is not running")
    return server
  }
}

/**
 * Sets up a test server and returns a supertest agent (with a cookie jar for session management).
 * See `setupTestServer`.
 */
export const setupTestApp = Effect.map(setupTestServer(), (server) => server.newAgent())

/**
 * Signs up a new user. The session cookie is stored in the agent's cookie jar,
 * so subsequent requests via the same agent are automatically authenticated.
 */
export const signUp = (
  agent: TestApp,
  email: string,
  password = "testpass123",
  name = "Test User"
): Effect.Effect<User> =>
  Effect.gen(function*() {
    const res = yield* Effect.promise(() =>
      agent
        .post("/api/auth/sign-up/email")
        .set("Origin", "http://localhost:5173")
        .send({ email, password, name })
    )

    if (res.status !== 200) {
      return yield* Effect.die(new Error(`Sign up failed with status ${res.status}: ${JSON.stringify(res.body)}`))
    }

    return res.body.user as User
  })

/**
 * Signs in an existing user. The session cookie is stored in the agent's cookie jar.
 */
export const signIn = (
  agent: TestApp,
  email: string,
  password = "testpass123"
): Effect.Effect<void> =>
  Effect.gen(function*() {
    const res = yield* Effect.promise(() =>
      agent
        .post("/api/auth/sign-in/email")
        .set("Origin", "http://localhost:5173")
        .send({ email, password })
    )

    if (res.status !== 200) {
      return yield* Effect.die(new Error(`Sign in failed with status ${res.status}: ${JSON.stringify(res.body)}`))
    }
  })

/**
 * Makes a request using the agent's session cookie jar.
 */
export const authRequest = (
  agent: TestApp,
  method: string,
  path: string,
  body?: unknown
): Effect.Effect<supertest.Response> =>
  Effect.promise(() => {
    const req = agent[method.toLowerCase() as "get"](path).set("Origin", "http://localhost:5173")
    return body !== undefined ? req.send(body as object) : req
  })

/**
 * Makes an unauthenticated request with a Bearer token.
 * Used for API key authenticated endpoints (e.g. the deployments webhook).
 */
export const bearerRequest = (
  agent: TestApp,
  method: string,
  path: string,
  token: string,
  body?: unknown
): Effect.Effect<supertest.Response> =>
  Effect.promise(() => {
    const req = agent[method.toLowerCase() as "get"](path)
      .set("Origin", "http://localhost:5173")
      .set("Authorization", `Bearer ${token}`)
    return body !== undefined ? req.send(body as object) : req
  })

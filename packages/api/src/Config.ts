import * as Config from "effect/Config"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"

/**
 * Server configuration interface
 */
export interface ServerConfig {
  readonly mongodbUri: string
  readonly corsOrigins: ReadonlyArray<string>
  readonly authSecret: string
  readonly authUrl: string
  readonly githubClientId: string | null
  readonly githubClientSecret: string | null
  readonly selfHosted: boolean
}

/**
 * Service tag for server configuration
 */
export class ServerConfigService extends Context.Service<ServerConfigService, ServerConfig>()("ServerConfig") {}

/**
 * Live implementation that reads configuration from environment variables
 */
export const ServerConfigLive = Layer.effect(
  ServerConfigService,
  Effect.gen(function*() {
    const mongodbUri = yield* Config.String("MONGODB_URI")
    const corsOriginsStr = yield* Config.String("CORS_ORIGINS").pipe(
      Config.withDefault("http://localhost:5173")
    )
    const corsOrigins = corsOriginsStr.split(",").map((s) => s.trim())

    const authSecret = yield* Config.String("AUTH_SECRET")
    const authUrl = yield* Config.String("AUTH_URL").pipe(
      Config.withDefault("http://localhost:3000")
    )

    const githubClientId = yield* Config.String("GITHUB_CLIENT_ID").pipe(
      Config.withDefault(null)
    )
    const githubClientSecret = yield* Config.String("GITHUB_CLIENT_SECRET").pipe(
      Config.withDefault(null)
    )

    const selfHosted = yield* Config.Boolean("SELF_HOSTED").pipe(
      Config.withDefault(false)
    )

    return {
      mongodbUri,
      corsOrigins,
      authSecret,
      authUrl,
      githubClientId,
      githubClientSecret,
      selfHosted
    }
  })
)

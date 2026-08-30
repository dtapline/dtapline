import type { BetterAuthOptions } from "better-auth"
import { betterAuth } from "better-auth"
import { mongodbAdapter } from "better-auth/adapters/mongodb"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { ServerConfigService } from "./Config.js"
import { MongoClientTag, MongoDatabase } from "./MongoDB.js"

/**
 * Better Auth instance tag
 */
export class BetterAuthInstance extends Context.Service<BetterAuthInstance, ReturnType<typeof betterAuth>>()(
  "BetterAuthInstance"
) {}

/**
 * Create Better Auth instance with MongoDB adapter and GitHub OAuth
 */
export const BetterAuthLive = Layer.effect(
  BetterAuthInstance,
  Effect.gen(function*() {
    const config = yield* ServerConfigService
    const db = yield* MongoDatabase
    const client = yield* MongoClientTag

    const socialProviders: Record<string, { clientId: string; clientSecret: string }> = {}

    // Only enable GitHub OAuth if credentials are provided
    if (config.githubClientId && config.githubClientSecret) {
      socialProviders.github = {
        clientId: config.githubClientId,
        clientSecret: config.githubClientSecret
      }
    }

    const auth = betterAuth<BetterAuthOptions>({
      database: mongodbAdapter(db, { client }),
      baseURL: config.authUrl,
      secret: config.authSecret,
      trustedOrigins: [...config.corsOrigins],

      advanced: {
        // Set default cookie attributes to ensure secure cookies with SameSite=None for OAuth flows when using netlify.app subdomains.
        // NOTE: This does not work in iOS Chrome browser due to a known issue with SameSite=None cookies, see https://github.com/better-auth/better-auth/issues/5892
        // When authUrl is HTTP (e.g. localhost in tests), we skip secure+SameSite=None so that
        // supertest's cookie jar (which speaks HTTP) can still send session cookies.
        ...(config.authUrl.startsWith("https://")
          ? {
            defaultCookieAttributes: {
              sameSite: "None" as const,
              secure: true
            }
          }
          : {})
      },

      account: {
        accountLinking: {
          enabled: true
        }
      },

      emailAndPassword: {
        enabled: true,
        requireEmailVerification: false // Set to true in production with email service
      },

      socialProviders,

      user: {
        additionalFields: {
          role: {
            type: "string",
            defaultValue: config.selfHosted ? "proUser" : "freeUser",
            required: true
          }
        },
        deleteUser: {
          enabled: true
        }
      },

      session: {
        cookieCache: {
          enabled: false // Disable cookie cache to force database lookups
        }
      }
    })

    return auth
  })
)

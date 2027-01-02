import { Forbidden } from "@dtapline/domain/Errors"
import type { User } from "@dtapline/domain/User"
import { Context, Effect, Layer } from "effect"

/**
 * Authorization service for access control
 *
 * Handles role-based authorization checks,  specifically for read-only users (demo accounts).
 */
export interface AuthorizationService {
  /**
   * Require write access for the given user
   *
   * Fails with Forbidden if user has a read-only role (e.g., demoUser)
   */
  readonly requireWriteAccess: (user: User) => Effect.Effect<void, Forbidden>
}

export const AuthorizationService = Context.GenericTag<AuthorizationService>("AuthorizationService")

export const AuthorizationServiceLive = Layer.succeed(
  AuthorizationService,
  AuthorizationService.of({
    requireWriteAccess: (user) =>
      user.role === "demoUser" ?
        Effect.fail(
          new Forbidden({
            resource: "write_operations",
            message: "Demo users have read-only access. Sign up to create and modify resources."
          })
        ) :
        Effect.void
  })
)

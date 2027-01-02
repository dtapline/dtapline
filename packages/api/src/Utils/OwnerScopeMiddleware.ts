import { CurrentUser, OwnerScope } from "@dtapline/domain/Middlewares"
import type { User } from "@dtapline/domain/User"
import { Effect, Layer } from "effect"

/**
 * Provides the id of `CurrentUser` as `OwnerId`.
 *
 * The middleware runs inside `Authentication` (see `OwnerScope`), so `CurrentUser` is in the context of the
 * request, although the type of a middleware cannot say so.
 */
export const OwnerScopeMiddlewareLive = Layer.succeed(
  OwnerScope,
  Effect.map(CurrentUser, (user) => user.id) as Effect.Effect<User["id"]>
)

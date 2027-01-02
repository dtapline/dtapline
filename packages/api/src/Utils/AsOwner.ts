import { CurrentUser } from "@dtapline/domain/Middlewares"
import { Effect } from "effect"
import { OwnerId } from "../Repositories/OwnerId.js"

/**
 * Runs an operation on the data of the current user: provides `CurrentUser`'s id as `OwnerId`.
 *
 * Use it in the handlers of the groups behind `AuthenticationMiddleware`. The result requires `CurrentUser`,
 * which that middleware provides, and no longer requires `OwnerId`.
 */
export const asOwner = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.flatMap(CurrentUser, (user) => Effect.provideService(effect, OwnerId, user.id))

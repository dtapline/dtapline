import { OwnerId } from "@dtapline/domain/Middlewares"
import { UserId } from "@dtapline/domain/User"
import { Effect, Schema } from "effect"

/** Runs a repository operation as the owner with the given user id. */
export const asOwner = (userId: string) => Effect.provideService(OwnerId, Schema.decodeSync(UserId)(userId))

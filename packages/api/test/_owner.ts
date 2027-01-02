import { UserId } from "@dtapline/domain/User"
import { Effect, Schema } from "effect"
import { OwnerId } from "../src/Repositories/OwnerId.js"

/** Runs a repository operation as the owner with the given user id. */
export const asOwner = (userId: string) => Effect.provideService(OwnerId, Schema.decodeSync(UserId)(userId))

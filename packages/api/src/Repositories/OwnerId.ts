import type { UserId } from "@dtapline/domain/User"
import { Context } from "effect"

/**
 * The user whose data an operation works on.
 *
 * Repository methods that read or write data of a user require it from the Effect context and only
 * see that user's data, so a call without an owner does not compile. The API handlers provide it
 * from the current user (see `asOwner`); the webhook provides it from the user of the API key.
 */
export class OwnerId extends Context.Tag("OwnerId")<OwnerId, typeof UserId.Type>() {}

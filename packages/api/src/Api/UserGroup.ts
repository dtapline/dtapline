import { DtaplineApi } from "@dtapline/domain/Api"
import { CurrentUser } from "@dtapline/domain/Middlewares"
import { HttpApiBuilder } from "@effect/platform"

/**
 * User API Group Handler
 * Returns the currently authenticated user
 */
export const UserGroupLive = HttpApiBuilder.group(
  DtaplineApi,
  "user",
  (handlers) => handlers.handle("getCurrentUser", () => CurrentUser)
)

import { AuthenticationMiddleware } from "@dtapline/domain/Middlewares"
import { HttpServerRequest } from "@effect/platform"
import { Effect, Layer } from "effect"
import { AuthService } from "../Services/AuthService.js"

/**
 * Requires a valid session on the request and provides its user as `CurrentUser`.
 * Accepts exactly what `AuthService` accepts: the Better Auth session cookie.
 */
export const AuthenticationMiddlewareLive = Layer.effect(
  AuthenticationMiddleware,
  Effect.gen(function*() {
    const authService = yield* AuthService

    return Effect.flatMap(HttpServerRequest.HttpServerRequest, (request) => authService.getCurrentUser(request))
  })
)

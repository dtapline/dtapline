import { CurrentUser, DemoUserMiddleware } from "@dtapline/domain/Middlewares"
import { HttpServerRequest } from "@effect/platform"
import { Effect, Layer, Option } from "effect"
import { AuthorizationService } from "../Services/AuthorizationService.js"
import { AuthService } from "../Services/AuthService.js"

export const DemoUserMiddlewareLive = Layer.effect(
  DemoUserMiddleware,
  Effect.gen(function*() {
    const authService = yield* AuthService
    const authorizationService = yield* AuthorizationService

    // Middleware implementation as an Effect
    // that can access the `HttpServerRequest` context.
    return Effect.gen(function*() {
      const request = yield* HttpServerRequest.HttpServerRequest

      const allowedCalls = [
        "GET *",
        "POST /api/auth/sign-out"
      ]

      if (
        allowedCalls.some((pattern) => {
          const [method, path] = pattern.split(" ")
          const methodMatch = request.method === method
          const pathMatch = path === "*" || request.url === path
          return methodMatch && pathMatch
        })
      ) {
        return
      }

      // Behind the `Authentication` middleware the user is already known. The Better Auth and webhook
      // groups do not require a session: without one there is no demo user to block.
      const currentUser = yield* Effect.serviceOption(CurrentUser)
      const user = Option.isSome(currentUser)
        ? currentUser
        : yield* authService.getCurrentUser(request).pipe(Effect.option)

      if (Option.isSome(user)) {
        yield* authorizationService.requireWriteAccess(user.value)
      }
    })
  })
)

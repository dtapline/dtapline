import { HttpApiMiddleware, HttpApiSchema } from "@effect/platform"
import { Forbidden } from "@effect/platform/HttpApiError"
import { Context } from "effect"
import * as Errors from "./Errors.js"
import type { User } from "./User.js"

/**
 * The user the request is made on behalf of.
 *
 * Provided to the handlers of every group behind the `Authentication` middleware.
 */
export class CurrentUser extends Context.Tag("CurrentUser")<CurrentUser, User>() {}

/**
 * Middleware that requires a valid session (the same credential Better Auth accepts: the session cookie)
 * and provides the session's user as `CurrentUser`.
 *
 * Applied to every group except `auth` (Better Auth routes) and `deploymentsWebhook` (API key).
 * Fails with 401 when there is no valid session.
 */
export class Authentication extends HttpApiMiddleware.Tag<Authentication>()("Authentication", {
  failure: Errors.Unauthorized.annotations(HttpApiSchema.annotations({ status: 401 })),
  provides: CurrentUser
}) {}

/**
 * Middleware that blocks non-GET requests for demo users
 *
 * Demo users can view all data (GET requests) but cannot create, update, or delete
 * anything (POST, PUT, PATCH, DELETE requests).
 *
 * This provides a cleaner authorization approach than checking `requireWriteAccess`
 * in every single endpoint handler.
 *
 * On the groups behind `Authentication` it runs after it. Better Auth and webhook requests
 * have no required session: without one there is no demo user to block.
 */
export class DemoUserMiddleware extends HttpApiMiddleware.Tag<DemoUserMiddleware>()("DemoUserMiddleware", {
  failure: Forbidden
}) {}

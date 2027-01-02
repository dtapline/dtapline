import { CurrentUser, DtaplineApi } from "@dtapline/domain/Api"
import { HttpApiBuilder } from "@effect/platform"
import { Effect } from "effect"
import { EnvironmentsRepository } from "../Repositories/EnvironmentsRepository.js"

/**
 * Environments API Group implementation
 * Environments are now global (per user/tenant) instead of per-project
 */
export const EnvironmentsGroupLive = HttpApiBuilder.group(
  DtaplineApi,
  "environments",
  (handlers) =>
    Effect.gen(function*() {
      const environmentsRepo = yield* EnvironmentsRepository

      return handlers
        // GET /api/v1/environments
        .handle("listEnvironments", () =>
          Effect.gen(function*() {
            const user = yield* CurrentUser
            const environments = yield* environmentsRepo.findByUserId(user.id, false)
            return { environments }
          }))
        // POST /api/v1/environments
        .handle("createEnvironment", ({ payload }) =>
          Effect.gen(function*() {
            const user = yield* CurrentUser
            const environment = yield* environmentsRepo.create(user.id, payload)
            return { environment }
          }))
        // PUT /api/v1/environments/:environmentId
        .handle("updateEnvironment", ({ path: { environmentId }, payload }) =>
          Effect.gen(function*() {
            const environment = yield* environmentsRepo.update(environmentId, payload)
            return { environment }
          }))
        // PUT /api/v1/environments/:environmentId/reorder
        .handle("reorderEnvironment", ({ path: { environmentId }, payload }) =>
          environmentsRepo.reorder(environmentId, payload.newOrder))
        // DELETE /api/v1/environments/:environmentId (soft delete/archive)
        .handle("archiveEnvironment", ({ path: { environmentId } }) =>
          environmentsRepo.archive(environmentId))
        // DELETE /api/v1/environments/:environmentId/hard (hard delete)
        .handle("deleteEnvironment", ({ path: { environmentId } }) => environmentsRepo.hardDelete(environmentId))
    })
)

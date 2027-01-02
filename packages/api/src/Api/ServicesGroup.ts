import { DtaplineApi } from "@dtapline/domain/Api"
import { PlanLimitExceeded } from "@dtapline/domain/Errors"
import { CurrentUser } from "@dtapline/domain/Middlewares"
import { RoleLimits } from "@dtapline/domain/User"
import { HttpApiBuilder } from "@effect/platform"
import { Effect } from "effect"
import { ServicesRepository } from "../Repositories/ServicesRepository.js"
import { ProjectAccess } from "../Services/ProjectAccess.js"

/**
 * Services API Group implementation
 * Handles CRUD operations for services, including soft delete (archive) and hard delete
 */
export const ServicesGroupLive = HttpApiBuilder.group(
  DtaplineApi,
  "services",
  (handlers) =>
    Effect.gen(function*() {
      const projectAccess = yield* ProjectAccess
      const servicesRepo = yield* ServicesRepository

      return handlers
        // GET /api/v1/projects/:projectId/services
        .handle("listServices", ({ path: { projectId } }) =>
          Effect.gen(function*() {
            const user = yield* CurrentUser
            yield* projectAccess.requireOwned(user.id, projectId)
            const services = yield* servicesRepo.findByProjectId(projectId, false)
            return { services }
          }))
        // POST /api/v1/projects/:projectId/services
        .handle("createService", ({ path: { projectId }, payload }) =>
          Effect.gen(function*() {
            const user = yield* CurrentUser
            yield* projectAccess.requireOwned(user.id, projectId)

            // Check service limit for the user's role
            const limit = RoleLimits[user.role].maxServices
            if (limit !== Infinity) {
              const existingServices = yield* servicesRepo.findByProjectId(projectId, false)
              if (existingServices.length >= limit) {
                return yield* Effect.fail(
                  new PlanLimitExceeded({
                    role: user.role,
                    resource: "services",
                    limit,
                    message:
                      `You have reached the maximum number of services (${limit}) for your plan. Upgrade to create more services.`
                  })
                )
              }
            }

            const service = yield* servicesRepo.create(projectId, payload)
            return { service }
          }))
        // PUT /api/v1/projects/:projectId/services/:serviceId
        .handle("updateService", ({ path: { projectId, serviceId }, payload }) =>
          Effect.gen(function*() {
            const user = yield* CurrentUser
            yield* projectAccess.requireOwned(user.id, projectId)
            const service = yield* servicesRepo.update(projectId, serviceId, payload)
            return { service }
          }))
        // DELETE /api/v1/projects/:projectId/services/:serviceId (soft delete/archive)
        .handle("archiveService", ({ path: { projectId, serviceId } }) =>
          Effect.gen(function*() {
            const user = yield* CurrentUser
            yield* projectAccess.requireOwned(user.id, projectId)
            yield* servicesRepo.archive(projectId, serviceId)
          }))
        // DELETE /api/v1/projects/:projectId/services/:serviceId/hard (hard delete)
        .handle("deleteService", ({ path: { projectId, serviceId } }) =>
          Effect.gen(function*() {
            const user = yield* CurrentUser
            yield* projectAccess.requireOwned(user.id, projectId)
            yield* servicesRepo.hardDelete(projectId, serviceId)
          }))
    })
)

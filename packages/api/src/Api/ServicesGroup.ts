import { DtaplineApi } from "@dtapline/domain/Api"
import { PlanLimitExceeded } from "@dtapline/domain/Errors"
import { CurrentUser } from "@dtapline/domain/Middlewares"
import { RoleLimits } from "@dtapline/domain/User"
import { HttpApiBuilder } from "@effect/platform"
import { Effect } from "effect"
import { ProjectsRepository } from "../Repositories/ProjectsRepository.js"
import { ServicesRepository } from "../Repositories/ServicesRepository.js"
import { asOwner } from "../Utils/AsOwner.js"

/**
 * Services API Group implementation
 * Handles CRUD operations for services, including soft delete (archive) and hard delete
 */
export const ServicesGroupLive = HttpApiBuilder.group(
  DtaplineApi,
  "services",
  (handlers) =>
    Effect.gen(function*() {
      const projectsRepo = yield* ProjectsRepository
      const servicesRepo = yield* ServicesRepository

      return handlers
        // GET /api/v1/projects/:projectId/services
        .handle("listServices", ({ path: { projectId } }) =>
          asOwner(Effect.gen(function*() {
            const project = yield* projectsRepo.findById(projectId)
            const services = yield* servicesRepo.findByProjectId(project.id, false)
            return { services }
          })))
        // POST /api/v1/projects/:projectId/services
        .handle("createService", ({ path: { projectId }, payload }) =>
          asOwner(Effect.gen(function*() {
            const user = yield* CurrentUser
            const project = yield* projectsRepo.findById(projectId)

            // Check service limit for the user's role
            const limit = RoleLimits[user.role].maxServices
            if (limit !== Infinity) {
              const existingServices = yield* servicesRepo.findByProjectId(project.id, false)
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

            const service = yield* servicesRepo.create(project.id, payload)
            return { service }
          })))
        // PUT /api/v1/projects/:projectId/services/:serviceId
        .handle("updateService", ({ path: { projectId, serviceId }, payload }) =>
          asOwner(Effect.gen(function*() {
            const project = yield* projectsRepo.findById(projectId)
            const service = yield* servicesRepo.update(project.id, serviceId, payload)
            return { service }
          })))
        // DELETE /api/v1/projects/:projectId/services/:serviceId (soft delete/archive)
        .handle("archiveService", ({ path: { projectId, serviceId } }) =>
          asOwner(Effect.gen(function*() {
            const project = yield* projectsRepo.findById(projectId)
            yield* servicesRepo.archive(project.id, serviceId)
          })))
        // DELETE /api/v1/projects/:projectId/services/:serviceId/hard (hard delete)
        .handle("deleteService", ({ path: { projectId, serviceId } }) =>
          asOwner(Effect.gen(function*() {
            const project = yield* projectsRepo.findById(projectId)
            yield* servicesRepo.hardDelete(project.id, serviceId)
          })))
    })
)

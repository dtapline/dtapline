import { DtaplineApi } from "@dtapline/domain/Api"
import { testPattern } from "@dtapline/domain/Utils/VersionExtractor"
import { HttpApiBuilder } from "@effect/platform"
import { Effect } from "effect"
import { ProjectsRepository } from "../Repositories/ProjectsRepository.js"
import { VersionPatternsRepository } from "../Repositories/VersionPatternsRepository.js"
import { asOwner } from "../Utils/AsOwner.js"

/**
 * Version Patterns API Group implementation
 * Handles getting, updating, and testing version extraction patterns
 */
export const VersionPatternsGroupLive = HttpApiBuilder.group(
  DtaplineApi,
  "versionPatterns",
  (handlers) =>
    Effect.gen(function*() {
      const projectsRepo = yield* ProjectsRepository
      const patternsRepo = yield* VersionPatternsRepository

      return handlers
        // GET /api/v1/projects/:projectId/version-patterns
        .handle("getVersionPattern", ({ path: { projectId } }) =>
          asOwner(Effect.gen(function*() {
            const project = yield* projectsRepo.findById(projectId)
            return yield* patternsRepo.getOrCreate(project.id)
          })))
        // PUT /api/v1/projects/:projectId/version-patterns
        .handle("updateVersionPattern", ({ path: { projectId }, payload }) =>
          asOwner(Effect.gen(function*() {
            const project = yield* projectsRepo.findById(projectId)
            return yield* patternsRepo.update(project.id, payload)
          })))
        // POST /api/v1/projects/:projectId/version-patterns/test
        .handle("testPattern", ({ path: { projectId }, payload }) =>
          asOwner(Effect.gen(function*() {
            // Only checks that the project is the owner's: testing a pattern uses no project data
            yield* projectsRepo.findById(projectId)
            return testPattern(payload.pattern, payload.testTag)
          })))
    })
)

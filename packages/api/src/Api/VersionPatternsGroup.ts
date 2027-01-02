import { DtaplineApi } from "@dtapline/domain/Api"
import { CurrentUser } from "@dtapline/domain/Middlewares"
import { testPattern } from "@dtapline/domain/Utils/VersionExtractor"
import { HttpApiBuilder } from "@effect/platform"
import { Effect } from "effect"
import { VersionPatternsRepository } from "../Repositories/VersionPatternsRepository.js"
import { ProjectAccess } from "../Services/ProjectAccess.js"

/**
 * Version Patterns API Group implementation
 * Handles getting, updating, and testing version extraction patterns
 */
export const VersionPatternsGroupLive = HttpApiBuilder.group(
  DtaplineApi,
  "versionPatterns",
  (handlers) =>
    Effect.gen(function*() {
      const projectAccess = yield* ProjectAccess
      const patternsRepo = yield* VersionPatternsRepository

      return handlers
        // GET /api/v1/projects/:projectId/version-patterns
        .handle("getVersionPattern", ({ path: { projectId } }) =>
          Effect.gen(function*() {
            const user = yield* CurrentUser
            yield* projectAccess.requireOwned(user.id, projectId)
            return yield* patternsRepo.getOrCreate(projectId)
          }))
        // PUT /api/v1/projects/:projectId/version-patterns
        .handle("updateVersionPattern", ({ path: { projectId }, payload }) =>
          Effect.gen(function*() {
            const user = yield* CurrentUser
            yield* projectAccess.requireOwned(user.id, projectId)
            return yield* patternsRepo.update(projectId, payload)
          }))
        // POST /api/v1/projects/:projectId/version-patterns/test
        .handle("testPattern", ({ path: { projectId }, payload }) =>
          Effect.gen(function*() {
            const user = yield* CurrentUser
            yield* projectAccess.requireOwned(user.id, projectId)
            return testPattern(payload.pattern, payload.testTag)
          }))
    })
)

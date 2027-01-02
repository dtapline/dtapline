import { DtaplineApi } from "@dtapline/domain/Api"
import { HttpApiBuilder } from "@effect/platform"
import { Effect } from "effect"
import { ApiKeysRepository } from "../Repositories/ApiKeysRepository.js"
import { ProjectsRepository } from "../Repositories/ProjectsRepository.js"
import { asOwner } from "../Utils/AsOwner.js"

/**
 * API Keys API Group implementation
 * Handles listing, creating, and revoking API keys
 */
export const ApiKeysGroupLive = HttpApiBuilder.group(
  DtaplineApi,
  "apiKeys",
  (handlers) =>
    Effect.gen(function*() {
      const projectsRepo = yield* ProjectsRepository
      const apiKeysRepo = yield* ApiKeysRepository

      return handlers
        // GET /api/v1/projects/:projectId/api-keys
        .handle("listApiKeys", ({ path: { projectId } }) =>
          asOwner(Effect.gen(function*() {
            const project = yield* projectsRepo.findById(projectId)
            const apiKeys = yield* apiKeysRepo.findByProjectId(project.id)
            return { apiKeys }
          })))
        // POST /api/v1/projects/:projectId/api-keys
        .handle("createApiKey", ({ path: { projectId }, payload }) =>
          asOwner(Effect.gen(function*() {
            // The key is issued for the owner of the project
            const project = yield* projectsRepo.findById(projectId)
            const apiKeyWithSecret = yield* apiKeysRepo.generate(project.id, project.userId, payload)
            const { keyHash: _keyHash, plainKey, userId: _userId, ...apiKeyResponse } = apiKeyWithSecret
            return {
              ...apiKeyResponse,
              key: plainKey
            }
          })))
        // DELETE /api/v1/projects/:projectId/api-keys/:apiKeyId
        .handle("revokeApiKey", ({ path: { apiKeyId, projectId } }) =>
          asOwner(Effect.gen(function*() {
            const project = yield* projectsRepo.findById(projectId)
            yield* apiKeysRepo.revoke(project.id, apiKeyId)
          })))
    })
)

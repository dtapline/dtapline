import { DtaplineApi } from "@dtapline/domain/Api"
import { CurrentUser } from "@dtapline/domain/Middlewares"
import { HttpApiBuilder } from "@effect/platform"
import { Effect } from "effect"
import { ApiKeysRepository } from "../Repositories/ApiKeysRepository.js"
import { ProjectAccess } from "../Services/ProjectAccess.js"

/**
 * API Keys API Group implementation
 * Handles listing, creating, and revoking API keys
 */
export const ApiKeysGroupLive = HttpApiBuilder.group(
  DtaplineApi,
  "apiKeys",
  (handlers) =>
    Effect.gen(function*() {
      const projectAccess = yield* ProjectAccess
      const apiKeysRepo = yield* ApiKeysRepository

      return handlers
        // GET /api/v1/projects/:projectId/api-keys
        .handle("listApiKeys", ({ path: { projectId } }) =>
          Effect.gen(function*() {
            const user = yield* CurrentUser
            yield* projectAccess.requireOwned(user.id, projectId)
            const apiKeys = yield* apiKeysRepo.findByProjectId(projectId)
            return { apiKeys }
          }))
        // POST /api/v1/projects/:projectId/api-keys
        .handle("createApiKey", ({ path: { projectId }, payload }) =>
          Effect.gen(function*() {
            const user = yield* CurrentUser
            // The key is issued for the owner of the project
            const project = yield* projectAccess.requireOwned(user.id, projectId)
            const apiKeyWithSecret = yield* apiKeysRepo.generate(projectId, project.userId, payload)
            const { keyHash: _keyHash, plainKey, userId: _userId, ...apiKeyResponse } = apiKeyWithSecret
            return {
              ...apiKeyResponse,
              key: plainKey
            }
          }))
        // DELETE /api/v1/projects/:projectId/api-keys/:apiKeyId
        .handle("revokeApiKey", ({ path: { apiKeyId, projectId } }) =>
          Effect.gen(function*() {
            const user = yield* CurrentUser
            yield* projectAccess.requireOwned(user.id, projectId)
            yield* apiKeysRepo.revoke(projectId, apiKeyId)
          }))
    })
)

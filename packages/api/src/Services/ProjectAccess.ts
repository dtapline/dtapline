import type { DatabaseError, ProjectNotFound } from "@dtapline/domain/Errors"
import type { Project } from "@dtapline/domain/Project"
import { Context, Effect, Layer } from "effect"
import { ProjectsRepository } from "../Repositories/ProjectsRepository.js"

/**
 * Project access
 *
 * The one place that decides whether a user may work with a project. Every handler of an
 * endpoint with a `:projectId` in its path starts with `requireOwned`.
 */
export class ProjectAccess extends Context.Tag("ProjectAccess")<
  ProjectAccess,
  {
    /**
     * Get the project, provided it belongs to the user
     *
     * Fails with ProjectNotFound when the project does not exist or belongs to someone else
     * (the two cases are indistinguishable).
     */
    readonly requireOwned: (
      userId: string,
      projectId: string
    ) => Effect.Effect<Project, ProjectNotFound | DatabaseError>
  }
>() {}

export const ProjectAccessLive = Layer.effect(
  ProjectAccess,
  Effect.gen(function*() {
    const projectsRepo = yield* ProjectsRepository

    return {
      requireOwned: (userId, projectId) => projectsRepo.findById(userId, projectId)
    }
  })
)

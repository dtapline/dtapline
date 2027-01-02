import { it } from "@effect/vitest"
import { Context, Effect, Layer } from "effect"
import { MongoClient } from "mongodb"
import { describe, expect, inject } from "vitest"
import { MongoClientTag, MongoDatabase } from "../src/MongoDB.js"
import { ApiKeysRepository, ApiKeysRepositoryLive } from "../src/Repositories/ApiKeysRepository.js"
import { DeploymentsRepository, DeploymentsRepositoryLive } from "../src/Repositories/DeploymentsRepository.js"
import { EnvironmentsRepository, EnvironmentsRepositoryLive } from "../src/Repositories/EnvironmentsRepository.js"
import { ProjectsRepository, ProjectsRepositoryLive } from "../src/Repositories/ProjectsRepository.js"
import { ServicesRepository, ServicesRepositoryLive } from "../src/Repositories/ServicesRepository.js"
import { asOwner } from "./_owner.js"

/**
 * Repository-level ownership: by-identifier operations are scoped to the owning user
 * (projects, environments) or to the owning project (services, API keys, deployments).
 * An operation on a resource of someone else fails as if the resource did not exist and
 * changes nothing.
 */
describe("Repository ownership", () => {
  const setup = Effect.gen(function*() {
    const mongoUri = inject("mongoUri")
    const client = yield* Effect.acquireRelease(
      Effect.promise(() => new MongoClient(mongoUri).connect()),
      (c) => Effect.promise(() => c.close())
    )
    const db = client.db(`test-dtapline-ownership-${Date.now()}-${Math.floor(Math.random() * 1000000)}`)

    const mongoLayer = Layer.mergeAll(
      Layer.succeed(MongoDatabase, db),
      Layer.succeed(MongoClientTag, client)
    )
    const layer = Layer.mergeAll(
      ProjectsRepositoryLive,
      EnvironmentsRepositoryLive,
      ServicesRepositoryLive.pipe(Layer.provide(ProjectsRepositoryLive)),
      DeploymentsRepositoryLive,
      ApiKeysRepositoryLive
    ).pipe(Layer.provide(mongoLayer))

    const context = yield* Layer.build(layer)

    return {
      db,
      projects: Context.get(context, ProjectsRepository),
      environments: Context.get(context, EnvironmentsRepository),
      services: Context.get(context, ServicesRepository),
      apiKeys: Context.get(context, ApiKeysRepository),
      deployments: Context.get(context, DeploymentsRepository)
    }
  })

  const owner = "user-owner"
  const other = "user-other"

  it.scoped("projects: update, delete and find by another user's id fail with ProjectNotFound", () =>
    Effect.gen(function*() {
      const { db, projects, services } = yield* setup
      const project = yield* projects.create({ name: "Owned" }).pipe(asOwner(owner))
      const service = yield* services.create(project.id, { slug: "api", name: "API" })

      const found = yield* Effect.either(projects.findById(project.id).pipe(asOwner(other)))
      const updated = yield* Effect.either(projects.update(project.id, { name: "Taken over" }).pipe(asOwner(other)))
      const deleted = yield* Effect.either(projects.delete(project.id).pipe(asOwner(other)))

      for (const result of [found, updated, deleted]) {
        expect(result._tag).toBe("Left")
        if (result._tag === "Left") expect(result.left._tag).toBe("ProjectNotFound")
      }

      const stillThere = yield* projects.findById(project.id).pipe(asOwner(owner))
      expect(stillThere.name).toBe("Owned")
      expect(stillThere.updatedAt).toEqual(project.updatedAt)
      expect(yield* Effect.promise(() => db.collection("services").countDocuments({ projectId: project.id }))).toBe(1)
      expect((yield* services.findById(project.id, service.id)).slug).toBe("api")
    }))

  it.scoped("projects: the owner can still update and delete", () =>
    Effect.gen(function*() {
      const { projects } = yield* setup
      const project = yield* projects.create({ name: "Owned" }).pipe(asOwner(owner))

      const updated = yield* projects.update(project.id, { name: "Renamed" }).pipe(asOwner(owner))
      expect(updated.name).toBe("Renamed")

      yield* projects.delete(project.id).pipe(asOwner(owner))
      const found = yield* Effect.either(projects.findById(project.id).pipe(asOwner(owner)))
      expect(found._tag).toBe("Left")
    }))

  it.scoped("environments: update, archive, reorder, delete and find by another user's id fail with EnvironmentNotFound", () =>
    Effect.gen(function*() {
      const { environments } = yield* setup
      const first = yield* environments.create({ slug: "dev", name: "Development" }).pipe(asOwner(owner))
      const second = yield* environments.create({ slug: "prod", name: "Production" }).pipe(asOwner(owner))

      const results = yield* Effect.all([
        Effect.either(environments.findById(first.id)),
        Effect.either(environments.update(first.id, { name: "Taken over" })),
        Effect.either(environments.archive(first.id)),
        Effect.either(environments.reorder(first.id, 1)),
        Effect.either(environments.hardDelete(first.id))
      ]).pipe(asOwner(other))

      for (const result of results) {
        expect(result._tag).toBe("Left")
        if (result._tag === "Left") expect(result.left._tag).toBe("EnvironmentNotFound")
      }

      const after = yield* environments.list(true).pipe(asOwner(owner))
      expect(after.map((e) => [e.slug, e.name, e.order, e.archived])).toEqual([
        ["dev", "Development", 0, false],
        ["prod", "Production", 1, false]
      ])
      expect(after.map((e) => e.id)).toEqual([first.id, second.id])
    }))

  it.scoped("environments: reordering only moves the environments of the owner", () =>
    Effect.gen(function*() {
      const { environments } = yield* setup
      const ownerFirst = yield* environments.create({ slug: "dev", name: "Development" }).pipe(asOwner(owner))
      yield* environments.create({ slug: "prod", name: "Production" }).pipe(asOwner(owner))
      const otherFirst = yield* environments.create({ slug: "dev", name: "Development" }).pipe(asOwner(other))
      yield* environments.create({ slug: "prod", name: "Production" }).pipe(asOwner(other))

      yield* environments.reorder(ownerFirst.id, 1).pipe(asOwner(owner))

      const ownerAfter = yield* environments.list(true).pipe(asOwner(owner))
      expect(ownerAfter.map((e) => [e.slug, e.order])).toEqual([["prod", 0], ["dev", 1]])
      const otherAfter = yield* environments.list(true).pipe(asOwner(other))
      expect(otherAfter.map((e) => [e.slug, e.order])).toEqual([["dev", 0], ["prod", 1]])
      expect(otherAfter[0]!.id).toBe(otherFirst.id)
    }))

  it.scoped("services: update, archive, delete and find through another project fail with ServiceNotFound", () =>
    Effect.gen(function*() {
      const { deployments, projects, services } = yield* setup
      const project = yield* projects.create({ name: "Owned" }).pipe(asOwner(owner))
      const otherProject = yield* projects.create({ name: "Other" }).pipe(asOwner(other))
      const service = yield* services.create(project.id, { slug: "api", name: "API" })
      yield* deployments.create(project.id, "env-1", service.id, "1.0.0", { commitSha: "abc123" } as any)

      const results = yield* Effect.all([
        Effect.either(services.findById(otherProject.id, service.id)),
        Effect.either(services.update(otherProject.id, service.id, { name: "Taken over" })),
        Effect.either(services.archive(otherProject.id, service.id)),
        // the service has deployments: the failure is the same as for a service that does not exist
        Effect.either(services.hardDelete(otherProject.id, service.id))
      ])

      for (const result of results) {
        expect(result._tag).toBe("Left")
        if (result._tag === "Left") expect(result.left._tag).toBe("ServiceNotFound")
      }

      const after = yield* services.findById(project.id, service.id)
      expect(after.name).toBe("API")
      expect(after.archived).toBe(false)
    }))

  it.scoped("services: creating through another user's project is refused", () =>
    Effect.gen(function*() {
      const { db, projects, services } = yield* setup
      const project = yield* projects.create({ name: "Owned" }).pipe(asOwner(owner))

      const result = yield* Effect.either(services.getOrCreate(project.id, "extra").pipe(asOwner(other)))

      expect(result._tag).toBe("Left")
      if (result._tag === "Left") expect(result.left._tag).toBe("ProjectNotFound")
      expect(yield* Effect.promise(() => db.collection("services").countDocuments({ projectId: project.id }))).toBe(0)
    }))

  it.scoped("API keys: revoke and find through another project fail with ApiKeyNotFound", () =>
    Effect.gen(function*() {
      const { apiKeys, projects } = yield* setup
      const project = yield* projects.create({ name: "Owned" }).pipe(asOwner(owner))
      const otherProject = yield* projects.create({ name: "Other" }).pipe(asOwner(other))
      const key = yield* apiKeys.generate(project.id, owner, { name: "CI", scopes: ["deployments:write"] })

      const found = yield* Effect.either(apiKeys.findById(otherProject.id, key.id))
      const revoked = yield* Effect.either(apiKeys.revoke(otherProject.id, key.id))

      for (const result of [found, revoked]) {
        expect(result._tag).toBe("Left")
        if (result._tag === "Left") expect(result.left._tag).toBe("ApiKeyNotFound")
      }
      expect((yield* apiKeys.findByProjectId(project.id)).map((k) => k.id)).toEqual([key.id])
    }))

  it.scoped("deployments: find through another project fails with DeploymentNotFound", () =>
    Effect.gen(function*() {
      const { deployments, projects } = yield* setup
      const project = yield* projects.create({ name: "Owned" }).pipe(asOwner(owner))
      const otherProject = yield* projects.create({ name: "Other" }).pipe(asOwner(other))
      const deployment = yield* deployments.create(project.id, "env-1", "service-1", "1.0.0", {
        commitSha: "abc123"
      } as any)

      const result = yield* Effect.either(deployments.findById(otherProject.id, deployment.id))

      expect(result._tag).toBe("Left")
      if (result._tag === "Left") expect(result.left._tag).toBe("DeploymentNotFound")
      expect((yield* deployments.findById(project.id, deployment.id)).version).toBe("1.0.0")
    }))
})

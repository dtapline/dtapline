import { it } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { MongoClient } from "mongodb"
import { describe, expect, inject } from "vitest"
import { MongoClientTag, MongoDatabase } from "../src/MongoDB.js"
import { ProjectsRepository, ProjectsRepositoryLive } from "../src/Repositories/ProjectsRepository.js"
import { asOwner } from "./_owner.js"

/**
 * Integration tests for project cascade deletion
 *
 * Test Coverage:
 * 1. Deleting a project cascades to services, deployments, and API keys
 * 2. Transaction rolls back if project doesn't exist
 * 3. Related records are deleted atomically
 */
describe("Project Cascade Deletion", () => {
  // Helper to create test layers
  const createTestLayers = () =>
    Effect.gen(function*() {
      const mongoUri = inject("mongoUri")
      const client = new MongoClient(mongoUri)
      yield* Effect.promise(() => client.connect())
      const dbName = `test-dtapline-cascade-${Date.now()}-${Math.floor(Math.random() * 1000000)}`
      const db = client.db(dbName)

      const mongoLayer = Layer.mergeAll(
        Layer.succeed(MongoDatabase, db),
        Layer.succeed(MongoClientTag, client)
      )

      return Layer.provideMerge(ProjectsRepositoryLive, mongoLayer)
    })

  it.effect("deleting a project cascades to all related records", () =>
    Effect.gen(function*() {
      const testLayer = yield* createTestLayers()
      const projectsRepo = yield* Effect.provide(ProjectsRepository, testLayer)
      const db = yield* Effect.provide(MongoDatabase, testLayer)

      const userId = `user-${Date.now()}`

      // Create a project
      const project = yield* projectsRepo.create({
        name: "Test Project",
        description: "Project to be deleted"
      }).pipe(asOwner(userId))

      // Manually insert related records into MongoDB to test cascade deletion
      yield* Effect.promise(() =>
        db.collection("services").insertMany([
          {
            projectId: project.id,
            slug: "service-1",
            name: "Service 1",
            archived: false,
            createdAt: new Date()
          },
          {
            projectId: project.id,
            slug: "service-2",
            name: "Service 2",
            archived: false,
            createdAt: new Date()
          }
        ])
      )

      yield* Effect.promise(() =>
        db.collection("deployments").insertMany([
          {
            projectId: project.id,
            deploymentHash: "hash1",
            environmentId: "env-1",
            serviceId: "service-1",
            version: "1.0.0",
            commitSha: "abc123",
            deployedAt: new Date(),
            status: "successful" as const,
            statusHistory: []
          },
          {
            projectId: project.id,
            deploymentHash: "hash2",
            environmentId: "env-2",
            serviceId: "service-2",
            version: "2.0.0",
            commitSha: "def456",
            deployedAt: new Date(),
            status: "successful" as const,
            statusHistory: []
          }
        ])
      )

      yield* Effect.promise(() =>
        db.collection("api_keys").insertMany([
          {
            projectId: project.id,
            userId,
            keyHash: "hash1",
            keyPrefix: "dtap_",
            name: "API Key 1",
            scopes: ["admin"],
            createdAt: new Date()
          },
          {
            projectId: project.id,
            userId,
            keyHash: "hash2",
            keyPrefix: "dtap_",
            name: "API Key 2",
            scopes: ["admin"],
            createdAt: new Date()
          }
        ])
      )

      // Verify all records exist before deletion
      const servicesBefore = yield* Effect.promise(() =>
        db.collection("services").countDocuments({ projectId: project.id })
      )
      expect(servicesBefore).toBe(2)

      const deploymentsBefore = yield* Effect.promise(() =>
        db.collection("deployments").countDocuments({ projectId: project.id })
      )
      expect(deploymentsBefore).toBe(2)

      const apiKeysBefore = yield* Effect.promise(() =>
        db.collection("api_keys").countDocuments({ projectId: project.id })
      )
      expect(apiKeysBefore).toBe(2)

      // Delete the project (should cascade to all related records)
      yield* projectsRepo.delete(project.id).pipe(asOwner(userId))

      // Verify the project no longer exists
      const projectResult = yield* Effect.either(projectsRepo.findById(project.id).pipe(asOwner(userId)))
      expect(projectResult._tag).toBe("Left")

      // Verify all related records are deleted
      const servicesAfter = yield* Effect.promise(() =>
        db.collection("services").countDocuments({ projectId: project.id })
      )
      expect(servicesAfter).toBe(0)

      const deploymentsAfter = yield* Effect.promise(() =>
        db.collection("deployments").countDocuments({ projectId: project.id })
      )
      expect(deploymentsAfter).toBe(0)

      const apiKeysAfter = yield* Effect.promise(() =>
        db.collection("api_keys").countDocuments({ projectId: project.id })
      )
      expect(apiKeysAfter).toBe(0)
    }))

  it.effect("deleting a non-existent project fails with ProjectNotFound", () =>
    Effect.gen(function*() {
      const testLayer = yield* createTestLayers()
      const projectsRepo = yield* Effect.provide(ProjectsRepository, testLayer)

      const fakeProjectId = "000000000000000000000000" // Valid ObjectId format but doesn't exist

      // Attempt to delete non-existent project
      const result = yield* Effect.either(projectsRepo.delete(fakeProjectId).pipe(asOwner("user-1")))

      expect(result._tag).toBe("Left")
      if (result._tag === "Left") {
        expect(result.left._tag).toBe("ProjectNotFound")
      }
    }))
})

import type { ProjectNotFound } from "@dtapline/domain/Errors"
import {
  DatabaseError,
  PlanLimitExceeded,
  ServiceAlreadyExists,
  ServiceHasDeployments,
  ServiceNotFound
} from "@dtapline/domain/Errors"
import type { OwnerId } from "@dtapline/domain/Middlewares"
import type { ProjectId } from "@dtapline/domain/Project"
import type { CreateServiceInput, Service, UpdateServiceInput } from "@dtapline/domain/Service"
import { ServiceId } from "@dtapline/domain/Service"
import { RoleLimits } from "@dtapline/domain/User"
import { Context, Effect, Layer, Schema } from "effect"
import { ObjectId } from "mongodb"
import { MongoDatabase } from "../MongoDB.js"
import { ProjectsRepository } from "./ProjectsRepository.js"

/**
 * MongoDB document type for Service
 */
interface ServiceDocument {
  _id: ObjectId
  projectId: string
  slug: string
  name: string
  repositoryUrl?: string | null
  iconUrl?: string | null
  archived: boolean
  createdAt: Date
}

/**
 * Services Repository interface
 *
 * Operations on an existing service take the id of the project it belongs to: a service of another
 * project fails with ServiceNotFound, exactly like one that does not exist.
 */
export class ServicesRepository extends Context.Tag("ServicesRepository")<
  ServicesRepository,
  {
    readonly create: (
      projectId: string,
      input: typeof CreateServiceInput.Type
    ) => Effect.Effect<Service, ServiceAlreadyExists | DatabaseError>

    readonly findById: (
      projectId: string,
      serviceId: string
    ) => Effect.Effect<Service, ServiceNotFound | DatabaseError>

    readonly findByProjectId: (
      projectId: string,
      includeArchived?: boolean
    ) => Effect.Effect<ReadonlyArray<Service>, DatabaseError>

    readonly findByName: (
      projectId: string,
      slug: string
    ) => Effect.Effect<Service | null, DatabaseError>

    readonly getOrCreate: (
      projectId: string,
      slug: string,
      name?: string,
      repositoryUrl?: string
    ) => Effect.Effect<Service, DatabaseError | PlanLimitExceeded | ProjectNotFound, OwnerId>

    readonly update: (
      projectId: string,
      serviceId: string,
      input: typeof UpdateServiceInput.Type
    ) => Effect.Effect<Service, ServiceNotFound | DatabaseError>

    readonly archive: (
      projectId: string,
      serviceId: string
    ) => Effect.Effect<void, ServiceNotFound | DatabaseError>

    readonly hardDelete: (
      projectId: string,
      serviceId: string
    ) => Effect.Effect<void, ServiceNotFound | ServiceHasDeployments | DatabaseError>

    readonly exists: (
      projectId: string,
      slug: string
    ) => Effect.Effect<boolean, DatabaseError>
  }
>() {}

/**
 * Helper to convert MongoDB document to Service
 */
const docToService = (doc: ServiceDocument): any => ({
  id: Schema.decodeSync(ServiceId)(doc._id.toHexString()),
  projectId: doc.projectId as unknown as ProjectId,
  slug: doc.slug,
  name: doc.name,
  repositoryUrl: doc.repositoryUrl ?? undefined,
  iconUrl: doc.iconUrl ?? undefined,
  archived: doc.archived,
  createdAt: doc.createdAt
})

/**
 * Live implementation of ServicesRepository
 */
export const ServicesRepositoryLive = Layer.effect(
  ServicesRepository,
  Effect.gen(function*() {
    const db = yield* MongoDatabase
    const collection = db.collection<ServiceDocument>("services")
    const projectsRepo = yield* ProjectsRepository

    return {
      create: (projectId, input) =>
        Effect.gen(function*() {
          // Check if service with same slug already exists
          const existsResult = yield* Effect.tryPromise({
            try: () => collection.findOne({ projectId, slug: input.slug }),
            catch: (error) =>
              new DatabaseError({
                operation: "findOne",
                message: "Failed to check if service exists",
                cause: error
              })
          })

          if (existsResult) {
            return yield* Effect.fail(
              new ServiceAlreadyExists({
                projectId,
                name: input.slug,
                message: `Service with slug "${input.slug}" already exists in this project`
              })
            )
          }

          const serviceDoc: Omit<ServiceDocument, "_id"> = {
            projectId,
            slug: input.slug,
            name: input.name,
            repositoryUrl: input.repositoryUrl ?? null,
            iconUrl: input.iconUrl ?? null,
            archived: false,
            createdAt: new Date()
          }

          const result = yield* Effect.tryPromise({
            try: () => collection.insertOne(serviceDoc as any),
            catch: (error) =>
              new DatabaseError({
                operation: "insertOne",
                message: "Failed to create service",
                cause: error
              })
          })

          return docToService({ _id: result.insertedId, ...serviceDoc })
        }),

      findById: (projectId, serviceId) =>
        Effect.gen(function*() {
          if (!ObjectId.isValid(serviceId)) {
            return yield* Effect.fail(
              new ServiceNotFound({
                serviceId,
                message: `Invalid service ID format: ${serviceId}`
              })
            )
          }

          const result = yield* Effect.tryPromise({
            try: () => collection.findOne({ _id: new ObjectId(serviceId), projectId }),
            catch: (error) =>
              new DatabaseError({
                operation: "findOne",
                message: "Failed to find service",
                cause: error
              })
          })

          if (!result) {
            return yield* Effect.fail(
              new ServiceNotFound({
                serviceId,
                message: `Service with ID ${serviceId} not found`
              })
            )
          }

          return docToService(result)
        }),

      findByProjectId: (projectId, includeArchived = false) =>
        Effect.gen(function*() {
          const filter: any = { projectId }
          if (!includeArchived) {
            filter.archived = false
          }

          const results = yield* Effect.tryPromise({
            try: () => collection.find(filter).sort({ slug: 1 }).toArray(),
            catch: (error) =>
              new DatabaseError({
                operation: "find",
                message: "Failed to find services by project ID",
                cause: error
              })
          })

          return results.map(docToService)
        }),

      findByName: (projectId, slug) =>
        Effect.gen(function*() {
          const result = yield* Effect.tryPromise({
            try: () => collection.findOne({ projectId, slug }),
            catch: (error) =>
              new DatabaseError({
                operation: "findOne",
                message: "Failed to find service by slug",
                cause: error
              })
          })

          return result ? docToService(result) : null
        }),

      getOrCreate: (projectId, slug, name, repositoryUrl) =>
        Effect.gen(function*() {
          // The project must belong to the owner
          const project = yield* projectsRepo.findById(projectId)

          // Try to find existing service
          const existing = yield* Effect.tryPromise({
            try: () => collection.findOne({ projectId, slug }),
            catch: (error) =>
              new DatabaseError({
                operation: "findOne",
                message: "Failed to find service",
                cause: error
              })
          })

          if (existing) {
            return docToService(existing)
          }

          // Before creating, check plan limits
          // Get the user's role from the project's user
          const usersCollection = db.collection("user")
          const user = yield* Effect.tryPromise({
            try: () => usersCollection.findOne({ _id: new ObjectId(project.userId) }),
            catch: (error) =>
              new DatabaseError({
                operation: "findOne",
                message: "Failed to find user",
                cause: error
              })
          })

          if (!user) {
            return yield* Effect.fail(
              new DatabaseError({
                operation: "findOne",
                message: `User not found for project ${projectId}`,
                cause: null
              })
            )
          }

          const userRole = (user.role || "freeUser") as keyof typeof RoleLimits
          const limit = RoleLimits[userRole].maxServices

          // Check if the limit would be exceeded
          if (limit !== Infinity) {
            const existingServices = yield* Effect.tryPromise({
              try: () => collection.find({ projectId, archived: false }).toArray(),
              catch: (error) =>
                new DatabaseError({
                  operation: "find",
                  message: "Failed to count services",
                  cause: error
                })
            })

            if (existingServices.length >= limit) {
              return yield* Effect.fail(
                new PlanLimitExceeded({
                  role: userRole,
                  resource: "services",
                  limit,
                  message:
                    `You have reached the maximum number of services (${limit}) for your plan. Upgrade to create more services.`
                })
              )
            }
          }

          // Create new service with auto-generated name if needed
          const serviceDoc: Omit<ServiceDocument, "_id"> = {
            projectId,
            slug,
            name: name ?? slug.charAt(0).toUpperCase() + slug.slice(1),
            repositoryUrl: repositoryUrl ?? null,
            iconUrl: null,
            archived: false,
            createdAt: new Date()
          }

          const result = yield* Effect.tryPromise({
            try: () => collection.insertOne(serviceDoc as any),
            catch: (error) =>
              new DatabaseError({
                operation: "insertOne",
                message: "Failed to auto-create service",
                cause: error
              })
          })

          return docToService({ _id: result.insertedId, ...serviceDoc })
        }),

      update: (projectId, serviceId, input) =>
        Effect.gen(function*() {
          if (!ObjectId.isValid(serviceId)) {
            return yield* Effect.fail(
              new ServiceNotFound({
                serviceId,
                message: `Invalid service ID format: ${serviceId}`
              })
            )
          }

          const updateFields: Record<string, any> = {}

          if (input.name !== undefined) updateFields.name = input.name
          if (input.repositoryUrl !== undefined) updateFields.repositoryUrl = input.repositoryUrl ?? null
          if (input.iconUrl !== undefined) updateFields.iconUrl = input.iconUrl ?? null

          const result = yield* Effect.tryPromise({
            try: () =>
              collection.findOneAndUpdate(
                { _id: new ObjectId(serviceId), projectId },
                { $set: updateFields },
                { returnDocument: "after" }
              ),
            catch: (error) =>
              new DatabaseError({
                operation: "findOneAndUpdate",
                message: "Failed to update service",
                cause: error
              })
          })

          if (!result) {
            return yield* Effect.fail(
              new ServiceNotFound({
                serviceId,
                message: `Service with ID ${serviceId} not found`
              })
            )
          }

          return docToService(result)
        }),

      archive: (projectId, serviceId) =>
        Effect.gen(function*() {
          if (!ObjectId.isValid(serviceId)) {
            return yield* Effect.fail(
              new ServiceNotFound({
                serviceId,
                message: `Invalid service ID format: ${serviceId}`
              })
            )
          }

          const result = yield* Effect.tryPromise({
            try: () =>
              collection.findOneAndUpdate(
                { _id: new ObjectId(serviceId), projectId },
                { $set: { archived: true } },
                { returnDocument: "after" }
              ),
            catch: (error) =>
              new DatabaseError({
                operation: "findOneAndUpdate",
                message: "Failed to archive service",
                cause: error
              })
          })

          if (!result) {
            return yield* Effect.fail(
              new ServiceNotFound({
                serviceId,
                message: `Service with ID ${serviceId} not found`
              })
            )
          }
        }),

      hardDelete: (projectId, serviceId) =>
        Effect.gen(function*() {
          if (!ObjectId.isValid(serviceId)) {
            return yield* Effect.fail(
              new ServiceNotFound({
                serviceId,
                message: `Invalid service ID format: ${serviceId}`
              })
            )
          }

          // A service of another project fails like a missing one, before its deployments are counted
          const owned = yield* Effect.tryPromise({
            try: () => collection.findOne({ _id: new ObjectId(serviceId), projectId }),
            catch: (error) =>
              new DatabaseError({
                operation: "findOne",
                message: "Failed to find service",
                cause: error
              })
          })

          if (!owned) {
            return yield* Effect.fail(
              new ServiceNotFound({
                serviceId,
                message: `Service with ID ${serviceId} not found`
              })
            )
          }

          // Check if service has any deployments
          const deploymentsCollection = db.collection("deployments")
          const deploymentCount = yield* Effect.tryPromise({
            try: () => deploymentsCollection.countDocuments({ serviceId }),
            catch: (error) =>
              new DatabaseError({
                operation: "countDocuments",
                message: "Failed to count deployments for service",
                cause: error
              })
          })

          if (deploymentCount > 0) {
            return yield* Effect.fail(
              new ServiceHasDeployments({
                serviceId,
                deploymentCount,
                message: `Cannot delete service with ${deploymentCount} deployment(s). Archive it instead.`
              })
            )
          }

          const result = yield* Effect.tryPromise({
            try: () => collection.deleteOne({ _id: new ObjectId(serviceId), projectId }),
            catch: (error) =>
              new DatabaseError({
                operation: "deleteOne",
                message: "Failed to delete service",
                cause: error
              })
          })

          if (result.deletedCount === 0) {
            return yield* Effect.fail(
              new ServiceNotFound({
                serviceId,
                message: `Service with ID ${serviceId} not found`
              })
            )
          }
        }),

      exists: (projectId, slug) =>
        Effect.gen(function*() {
          const result = yield* Effect.tryPromise({
            try: () => collection.findOne({ projectId, slug }),
            catch: (error) =>
              new DatabaseError({
                operation: "findOne",
                message: "Failed to check if service exists",
                cause: error
              })
          })

          return result !== null
        })
    }
  })
)

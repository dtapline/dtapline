import type { CreateEnvironmentInput, Environment, UpdateEnvironmentInput } from "@dtapline/domain/Environment"
import { EnvironmentId } from "@dtapline/domain/Environment"
import {
  DatabaseError,
  EnvironmentAlreadyExists,
  EnvironmentHasDeployments,
  EnvironmentNotFound
} from "@dtapline/domain/Errors"
import { OwnerId } from "@dtapline/domain/Middlewares"
import type { UserId } from "@dtapline/domain/User"
import { Context, Effect, Layer, Schema } from "effect"
import type { ObjectId } from "mongodb"
import { MongoDatabase } from "../MongoDB.js"
import { toObjectId } from "../ObjectIdSchema.js"

/**
 * MongoDB document type for Environment
 * Environments are now global per user/tenant instead of per-project
 */
interface EnvironmentDocument {
  _id: ObjectId
  userId: string // Changed from projectId to userId
  slug: string
  name: string
  color?: string | null
  order: number
  archived: boolean
  createdAt: Date
}

/**
 * Environments Repository interface
 * Environments are now managed globally per user/tenant
 *
 * Every operation works on the environments of the owner (`OwnerId` in the context): an environment that
 * belongs to someone else fails with EnvironmentNotFound, exactly like one that does not exist.
 */
export class EnvironmentsRepository extends Context.Tag("EnvironmentsRepository")<
  EnvironmentsRepository,
  {
    readonly create: (
      input: typeof CreateEnvironmentInput.Type
    ) => Effect.Effect<Environment, EnvironmentAlreadyExists | DatabaseError, OwnerId>

    readonly findById: (
      environmentId: string
    ) => Effect.Effect<Environment, EnvironmentNotFound | DatabaseError, OwnerId>

    readonly list: (
      includeArchived?: boolean
    ) => Effect.Effect<ReadonlyArray<Environment>, DatabaseError, OwnerId>

    readonly findByName: (
      slug: string
    ) => Effect.Effect<Environment | null, DatabaseError, OwnerId>

    readonly getOrCreate: (
      slug: string,
      name?: string
    ) => Effect.Effect<Environment, DatabaseError, OwnerId>

    readonly update: (
      environmentId: string,
      input: typeof UpdateEnvironmentInput.Type
    ) => Effect.Effect<Environment, EnvironmentNotFound | DatabaseError, OwnerId>

    readonly archive: (
      environmentId: string
    ) => Effect.Effect<void, EnvironmentNotFound | DatabaseError, OwnerId>

    readonly hardDelete: (
      environmentId: string
    ) => Effect.Effect<void, EnvironmentNotFound | EnvironmentHasDeployments | DatabaseError, OwnerId>

    readonly exists: (
      slug: string
    ) => Effect.Effect<boolean, DatabaseError, OwnerId>

    readonly getNextOrder: () => Effect.Effect<number, DatabaseError, OwnerId>

    readonly reorder: (
      environmentId: string,
      newOrder: number
    ) => Effect.Effect<void, EnvironmentNotFound | DatabaseError, OwnerId>
  }
>() {}

/**
 * Helper to convert MongoDB document to Environment
 */
const docToEnvironment = (doc: EnvironmentDocument): any => ({
  id: Schema.decodeSync(EnvironmentId)(doc._id.toHexString()),
  userId: doc.userId as unknown as UserId,
  slug: doc.slug,
  name: doc.name,
  color: doc.color ?? undefined,
  order: doc.order,
  archived: doc.archived,
  createdAt: doc.createdAt
})

/**
 * Default colors for auto-created environments (cycle through)
 * Uses the dtap logo gradient colors
 */
const DEFAULT_COLORS = [
  "#22D3EE", // cyan (d)
  "#10B981", // green (t)
  "#F59E0B", // yellow (a)
  "#8B5CF6" // purple (p)
]

/**
 * Live implementation of EnvironmentsRepository
 */
export const EnvironmentsRepositoryLive = Layer.effect(
  EnvironmentsRepository,
  Effect.gen(function*() {
    const db = yield* MongoDatabase
    const collection = db.collection<EnvironmentDocument>("environments")

    return {
      create: (input) =>
        Effect.gen(function*() {
          const userId = yield* OwnerId
          // Check if environment with same slug already exists
          const existsResult = yield* Effect.tryPromise({
            try: () => collection.findOne({ userId, slug: input.slug }),
            catch: (error) =>
              new DatabaseError({
                operation: "findOne",
                message: "Failed to check if environment exists",
                cause: error
              })
          })

          if (existsResult) {
            return yield* Effect.fail(
              new EnvironmentAlreadyExists({
                projectId: userId, // TODO: Update EnvironmentAlreadyExists error to use userId
                name: input.slug,
                message: `Environment with slug "${input.slug}" already exists for this user`
              })
            )
          }

          // Get next order if not provided
          const order = input.order ?? (yield* Effect.tryPromise({
            try: async () => {
              const result = await collection
                .find({ userId })
                .sort({ order: -1 })
                .limit(1)
                .toArray()
              return result.length > 0 ? result[0].order + 1 : 0
            },
            catch: (error) =>
              new DatabaseError({
                operation: "find",
                message: "Failed to get next environment order",
                cause: error
              })
          }))

          const environmentDoc: Omit<EnvironmentDocument, "_id"> = {
            userId,
            slug: input.slug,
            name: input.name,
            color: input.color ?? null,
            order,
            archived: false,
            createdAt: new Date()
          }

          const result = yield* Effect.tryPromise({
            try: () => collection.insertOne(environmentDoc as any),
            catch: (error) =>
              new DatabaseError({
                operation: "insertOne",
                message: "Failed to create environment",
                cause: error
              })
          })

          return docToEnvironment({ _id: result.insertedId, ...environmentDoc })
        }),

      findById: (environmentId) =>
        Effect.gen(function*() {
          const userId = yield* OwnerId
          const result = yield* Effect.tryPromise({
            try: () => collection.findOne({ _id: toObjectId(environmentId), userId }),
            catch: (error) =>
              new DatabaseError({
                operation: "findOne",
                message: "Failed to find environment",
                cause: error
              })
          })

          if (!result) {
            return yield* Effect.fail(
              new EnvironmentNotFound({
                environmentId,
                message: `Environment with ID ${environmentId} not found`
              })
            )
          }

          return docToEnvironment(result)
        }),

      list: (includeArchived = false) =>
        Effect.gen(function*() {
          const userId = yield* OwnerId
          const filter: any = { userId }
          if (!includeArchived) {
            filter.archived = false
          }

          const results = yield* Effect.tryPromise({
            try: () => collection.find(filter).sort({ order: 1 }).toArray(),
            catch: (error) =>
              new DatabaseError({
                operation: "find",
                message: "Failed to find environments by user ID",
                cause: error
              })
          })

          return results.map(docToEnvironment)
        }),

      findByName: (slug) =>
        Effect.gen(function*() {
          const userId = yield* OwnerId
          const result = yield* Effect.tryPromise({
            try: () => collection.findOne({ userId, slug }),
            catch: (error) =>
              new DatabaseError({
                operation: "findOne",
                message: "Failed to find environment by slug",
                cause: error
              })
          })

          return result ? docToEnvironment(result) : null
        }),

      getOrCreate: (slug, name) =>
        Effect.gen(function*() {
          const userId = yield* OwnerId
          // Try to find existing environment
          const existing = yield* Effect.tryPromise({
            try: () => collection.findOne({ userId, slug }),
            catch: (error) =>
              new DatabaseError({
                operation: "findOne",
                message: "Failed to find environment",
                cause: error
              })
          })

          if (existing) {
            return docToEnvironment(existing)
          }

          // Create new environment with auto-generated values
          const count = yield* Effect.tryPromise({
            try: () => collection.countDocuments({ userId }),
            catch: (error) =>
              new DatabaseError({
                operation: "countDocuments",
                message: "Failed to count environments",
                cause: error
              })
          })

          const environmentDoc: Omit<EnvironmentDocument, "_id"> = {
            userId,
            slug,
            name: name ?? slug.charAt(0).toUpperCase() + slug.slice(1),
            color: DEFAULT_COLORS[count % DEFAULT_COLORS.length],
            order: count,
            archived: false,
            createdAt: new Date()
          }

          const result = yield* Effect.tryPromise({
            try: () => collection.insertOne(environmentDoc as any),
            catch: (error) =>
              new DatabaseError({
                operation: "insertOne",
                message: "Failed to auto-create environment",
                cause: error
              })
          })

          return docToEnvironment({ _id: result.insertedId, ...environmentDoc })
        }),

      update: (environmentId, input) =>
        Effect.gen(function*() {
          const userId = yield* OwnerId
          const updateFields: Record<string, any> = {}

          if (input.name !== undefined) updateFields.name = input.name
          if (input.color !== undefined) updateFields.color = input.color ?? null

          const result = yield* Effect.tryPromise({
            try: () =>
              collection.findOneAndUpdate(
                { _id: toObjectId(environmentId), userId },
                { $set: updateFields },
                { returnDocument: "after" }
              ),
            catch: (error) =>
              new DatabaseError({
                operation: "findOneAndUpdate",
                message: "Failed to update environment",
                cause: error
              })
          })

          if (!result) {
            return yield* Effect.fail(
              new EnvironmentNotFound({
                environmentId,
                message: `Environment with ID ${environmentId} not found`
              })
            )
          }

          return docToEnvironment(result)
        }),

      archive: (environmentId) =>
        Effect.gen(function*() {
          const userId = yield* OwnerId
          const result = yield* Effect.tryPromise({
            try: () =>
              collection.findOneAndUpdate(
                { _id: toObjectId(environmentId), userId },
                { $set: { archived: true } },
                { returnDocument: "after" }
              ),
            catch: (error) =>
              new DatabaseError({
                operation: "findOneAndUpdate",
                message: "Failed to archive environment",
                cause: error
              })
          })

          if (!result) {
            return yield* Effect.fail(
              new EnvironmentNotFound({
                environmentId,
                message: `Environment with ID ${environmentId} not found`
              })
            )
          }
        }),

      hardDelete: (environmentId) =>
        Effect.gen(function*() {
          const userId = yield* OwnerId
          // An environment of someone else fails like a missing one, before its deployments are counted
          const owned = yield* Effect.tryPromise({
            try: () => collection.findOne({ _id: toObjectId(environmentId), userId }),
            catch: (error) =>
              new DatabaseError({
                operation: "findOne",
                message: "Failed to find environment",
                cause: error
              })
          })

          if (!owned) {
            return yield* Effect.fail(
              new EnvironmentNotFound({
                environmentId,
                message: `Environment with ID ${environmentId} not found`
              })
            )
          }

          // Check if environment has any deployments
          const deploymentsCollection = db.collection("deployments")
          const deploymentCount = yield* Effect.tryPromise({
            try: () => deploymentsCollection.countDocuments({ environmentId }),
            catch: (error) =>
              new DatabaseError({
                operation: "countDocuments",
                message: "Failed to count deployments for environment",
                cause: error
              })
          })

          if (deploymentCount > 0) {
            return yield* Effect.fail(
              new EnvironmentHasDeployments({
                environmentId,
                deploymentCount,
                message: `Cannot delete environment with ${deploymentCount} deployment(s). Archive it instead.`
              })
            )
          }

          const result = yield* Effect.tryPromise({
            try: () => collection.deleteOne({ _id: toObjectId(environmentId), userId }),
            catch: (error) =>
              new DatabaseError({
                operation: "deleteOne",
                message: "Failed to delete environment",
                cause: error
              })
          })

          if (result.deletedCount === 0) {
            return yield* Effect.fail(
              new EnvironmentNotFound({
                environmentId,
                message: `Environment with ID ${environmentId} not found`
              })
            )
          }
        }),

      exists: (slug) =>
        Effect.gen(function*() {
          const userId = yield* OwnerId
          const result = yield* Effect.tryPromise({
            try: () => collection.findOne({ userId, slug }),
            catch: (error) =>
              new DatabaseError({
                operation: "findOne",
                message: "Failed to check if environment exists",
                cause: error
              })
          })

          return result !== null
        }),

      getNextOrder: () =>
        Effect.gen(function*() {
          const userId = yield* OwnerId
          const result = yield* Effect.tryPromise({
            try: () =>
              collection
                .find({ userId })
                .sort({ order: -1 })
                .limit(1)
                .toArray(),
            catch: (error) =>
              new DatabaseError({
                operation: "find",
                message: "Failed to get next order",
                cause: error
              })
          })

          return result.length > 0 ? result[0].order + 1 : 0
        }),

      reorder: (environmentId, newOrder) =>
        Effect.gen(function*() {
          const userId = yield* OwnerId
          // 1. Find the environment being moved
          const env = yield* Effect.tryPromise({
            try: () => collection.findOne({ _id: toObjectId(environmentId), userId }),
            catch: (error) =>
              new DatabaseError({
                operation: "findOne",
                message: "Failed to find environment for reorder",
                cause: error
              })
          })

          if (!env) {
            return yield* Effect.fail(
              new EnvironmentNotFound({
                environmentId,
                message: `Environment with ID ${environmentId} not found`
              })
            )
          }

          const oldOrder = env.order

          // If the order hasn't changed, no-op
          if (oldOrder === newOrder) {
            return
          }

          // 2. Get all environments for this user, sorted by order
          const allEnvs = yield* Effect.tryPromise({
            try: () =>
              collection
                .find({ userId, archived: false })
                .sort({ order: 1 })
                .toArray(),
            catch: (error) =>
              new DatabaseError({
                operation: "find",
                message: "Failed to find all environments",
                cause: error
              })
          })

          // 3. Build update operations for bulk write
          const updates: Array<any> = []

          if (newOrder < oldOrder) {
            // Moving up: shift items down between newOrder and oldOrder
            allEnvs.forEach((e) => {
              if (e.order >= newOrder && e.order < oldOrder) {
                updates.push({
                  updateOne: {
                    filter: { _id: e._id, userId },
                    update: { $set: { order: e.order + 1 } }
                  }
                })
              }
            })
          } else if (newOrder > oldOrder) {
            // Moving down: shift items up between oldOrder and newOrder
            allEnvs.forEach((e) => {
              if (e.order > oldOrder && e.order <= newOrder) {
                updates.push({
                  updateOne: {
                    filter: { _id: e._id, userId },
                    update: { $set: { order: e.order - 1 } }
                  }
                })
              }
            })
          }

          // 4. Update the moved environment
          updates.push({
            updateOne: {
              filter: { _id: env._id, userId },
              update: { $set: { order: newOrder } }
            }
          })

          // 5. Execute all updates atomically
          if (updates.length > 0) {
            yield* Effect.tryPromise({
              try: () => collection.bulkWrite(updates),
              catch: (error) =>
                new DatabaseError({
                  operation: "bulkWrite",
                  message: "Failed to reorder environments",
                  cause: error
                })
            })
          }
        })
    }
  })
)

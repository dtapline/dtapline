import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import * as SchemaGetter from "effect/SchemaGetter"
import * as SchemaIssue from "effect/SchemaIssue"
import { ObjectId as MongoObjectId } from "mongodb"

/**
 * Schema for MongoDB ObjectId that stays as ObjectId instance
 * Used internally in repositories
 */
export const ObjectIdFromSelf = Schema.instanceOf(MongoObjectId, {
  identifier: "ObjectIdFromSelf",
  description: "MongoDB ObjectId instance"
})

/**
 * Schema that transforms between string (external) and ObjectId (internal)
 * - Decode: string -> ObjectId (when reading from API/domain)
 * - Encode: ObjectId -> string (when returning to API/domain)
 *
 * This keeps ObjectId internal to repositories - external code only sees strings
 */
export const ObjectIdFromString = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[0-9a-fA-F]{24}$/)),
  Schema.annotate({
    description: "24-character hexadecimal ObjectId string"
  }),
  Schema.decodeTo(ObjectIdFromSelf, {
    decode: SchemaGetter.transformOrFail((str) =>
      Effect.try({
        try: () => new MongoObjectId(str),
        catch: (error: any) => new SchemaIssue.InvalidValue({ message: `Invalid ObjectId format: ${error.message}` })
      })
    ),
    encode: SchemaGetter.transformOrFail((objectId) =>
      Effect.try({
        try: () => objectId.toHexString(),
        catch: (error: any) =>
          new SchemaIssue.InvalidValue({ message: `Failed to convert ObjectId to string: ${error.message}` })
      })
    )
  })
)

/**
 * Helper to validate if a string is a valid ObjectId
 */
export const isValidObjectId = (id: string): boolean => {
  return MongoObjectId.isValid(id)
}

/**
 * Helper to create ObjectId from string (throws on invalid)
 */
export const toObjectId = (id: string): MongoObjectId => {
  if (!MongoObjectId.isValid(id)) {
    throw new Error(`Invalid ObjectId: ${id}`)
  }
  return new MongoObjectId(id)
}

/**
 * Helper to convert ObjectId to string
 */
export const fromObjectId = (id: MongoObjectId): string => {
  return id.toHexString()
}

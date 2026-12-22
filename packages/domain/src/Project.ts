import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { EnvironmentId } from "./Environment.js"
import { UserId } from "./User.js"

// Branded type for Project ID
export class ProjectId extends Schema.String.pipe(Schema.brand("ProjectId")) {}

// Project tier for future monetization
export const ProjectTier = Schema.Literals(["free", "pro", "enterprise"])
export type ProjectTier = Schema.Schema.Type<typeof ProjectTier>

// Project schema
export class Project extends Schema.Class<Project>("Project")({
  id: ProjectId,
  userId: UserId,
  name: Schema.NonEmptyString.check(Schema.isMaxLength(100)),
  description: Schema.optional(Schema.String),
  gitRepoUrl: Schema.optional(Schema.String.check(Schema.isPattern(/^https?:\/\/.+/))),
  selectedEnvironmentIds: Schema.Array(EnvironmentId).pipe(Schema.optional), // Environments enabled for this project
  tier: ProjectTier.pipe(Schema.optional, Schema.withDecodingDefault(Effect.succeed("free" as const))),
  createdAt: Schema.Date,
  updatedAt: Schema.Date
}) {}

// Create project input (for API)
export class CreateProjectInput extends Schema.Struct({
  name: Schema.NonEmptyString.check(Schema.isMaxLength(100)),
  description: Schema.optional(Schema.String),
  gitRepoUrl: Schema.optional(Schema.String.check(Schema.isPattern(/^https?:\/\/.+/)))
}) {}

// Update project input
export class UpdateProjectInput extends Schema.Struct({
  name: Schema.optional(Schema.NonEmptyString.check(Schema.isMaxLength(100))),
  description: Schema.optional(Schema.String),
  gitRepoUrl: Schema.optional(Schema.String.check(Schema.isPattern(/^https?:\/\/.+/))),
  selectedEnvironmentIds: Schema.optional(Schema.Array(EnvironmentId))
}) {}

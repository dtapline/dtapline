import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { EnvironmentId } from "./Environment.js"
import { ProjectId } from "./Project.js"
import { ServiceId } from "./Service.js"

// Branded type for Deployment ID
export class DeploymentId extends Schema.String.pipe(Schema.brand("DeploymentId")) {}

// Deployment status
export const DeploymentStatus = Schema.Literals(["success", "failed", "in_progress", "rolled_back"])
export type DeploymentStatus = Schema.Schema.Type<typeof DeploymentStatus>

// Status history entry
export const DeploymentStatusHistoryEntry = Schema.Struct({
  status: DeploymentStatus,
  timestamp: Schema.Date,
  cicdBuildId: Schema.optional(Schema.String),
  cicdBuildUrl: Schema.optional(Schema.String.check(Schema.isPattern(/^https?:\/\/.+/)))
})
export type DeploymentStatusHistoryEntry = Schema.Schema.Type<typeof DeploymentStatusHistoryEntry>

// Deployment schema
export class Deployment extends Schema.Class<Deployment>("Deployment")({
  id: DeploymentId,
  deploymentHash: Schema.String, // Deterministic hash for upsert identity
  projectId: ProjectId,
  environmentId: EnvironmentId,
  serviceId: ServiceId,

  // Version information
  version: Schema.String, // Extracted version or commitSha
  commitSha: Schema.String,
  gitTag: Schema.optional(Schema.String),
  pullRequestUrl: Schema.optional(Schema.String.check(Schema.isPattern(/^https?:\/\/.+/))),

  // Metadata
  deployedBy: Schema.optional(Schema.String),
  deployedAt: Schema.Date,
  status: DeploymentStatus,

  // Status history - tracks all status changes and retries
  statusHistory: Schema.Array(DeploymentStatusHistoryEntry),

  // Optional rich data
  buildUrl: Schema.optional(Schema.String.check(Schema.isPattern(/^https?:\/\/.+/))),
  diffUrl: Schema.optional(Schema.String.check(Schema.isPattern(/^https?:\/\/.+/))),
  releaseNotes: Schema.optional(Schema.String),
  metadata: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),

  // CI/CD platform information
  cicdPlatform: Schema.optional(Schema.String),
  cicdBuildUrl: Schema.optional(Schema.String.check(Schema.isPattern(/^https?:\/\/.+/))),
  cicdBuildId: Schema.optional(Schema.String)
}) {}

// Create deployment input (webhook payload)
export class CreateDeploymentInput extends Schema.Struct({
  environment: Schema.NonEmptyString,
  service: Schema.NonEmptyString,

  // Version info
  version: Schema.optional(Schema.String), // Explicit semantic version (e.g., "1.2.3")
  gitTag: Schema.optional(Schema.String),
  commitSha: Schema.String,
  pullRequestUrl: Schema.optional(Schema.String.check(Schema.isPattern(/^https?:\/\/.+/))),

  // Optional metadata
  deployedBy: Schema.optional(Schema.String),
  status: DeploymentStatus.pipe(Schema.optional, Schema.withDecodingDefault(Effect.succeed("success" as const))),
  buildUrl: Schema.optional(Schema.String.check(Schema.isPattern(/^https?:\/\/.+/))),
  diffUrl: Schema.optional(Schema.String.check(Schema.isPattern(/^https?:\/\/.+/))),
  releaseNotes: Schema.optional(Schema.String),
  metadata: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),

  // CI/CD platform information
  cicdPlatform: Schema.optional(Schema.String),
  cicdBuildUrl: Schema.optional(Schema.String.check(Schema.isPattern(/^https?:\/\/.+/))),
  cicdBuildId: Schema.optional(Schema.String)
}) {}

// Query filters for deployment history
export class DeploymentFilters extends Schema.Struct({
  environmentId: Schema.optional(Schema.String),
  serviceId: Schema.optional(Schema.String),
  status: Schema.optional(Schema.String), // Changed from DeploymentStatus to accept string in URL
  from: Schema.optional(Schema.String), // ISO date string
  to: Schema.optional(Schema.String), // ISO date string
  limit: Schema.NumberFromString.check(
    Schema.isInt(),
    Schema.isGreaterThan(0),
    Schema.isLessThanOrEqualTo(500)
  ).pipe(Schema.optional, Schema.withDecodingDefault(Effect.succeed("50"))),
  offset: Schema.NumberFromString.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0)).pipe(
    Schema.optional,
    Schema.withDecodingDefault(Effect.succeed("0"))
  )
}) {}

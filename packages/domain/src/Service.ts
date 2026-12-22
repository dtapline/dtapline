import * as Schema from "effect/Schema"
import { ProjectId } from "./Project.js"

// Branded type for Service ID
export class ServiceId extends Schema.String.pipe(Schema.brand("ServiceId")) {}

// Service schema
export class Service extends Schema.Class<Service>("Service")({
  id: ServiceId,
  projectId: ProjectId,
  slug: Schema.NonEmptyString.check(Schema.isMaxLength(50)), // e.g., "api-server"
  name: Schema.NonEmptyString.check(Schema.isMaxLength(100)), // e.g., "API Server"
  repositoryUrl: Schema.optional(Schema.String.check(Schema.isPattern(/^https?:\/\/.+/))),
  iconUrl: Schema.optional(Schema.String.check(Schema.isPattern(/^https?:\/\/.+/))),
  archived: Schema.Boolean,
  createdAt: Schema.Date
}) {}

// Create service input
export class CreateServiceInput extends Schema.Struct({
  slug: Schema.NonEmptyString.check(Schema.isMaxLength(50)),
  name: Schema.NonEmptyString.check(Schema.isMaxLength(100)),
  repositoryUrl: Schema.optional(Schema.String.check(Schema.isPattern(/^https?:\/\/.+/))),
  iconUrl: Schema.optional(Schema.String.check(Schema.isPattern(/^https?:\/\/.+/)))
}) {}

// Update service input
export class UpdateServiceInput extends Schema.Struct({
  name: Schema.optional(Schema.NonEmptyString.check(Schema.isMaxLength(100))),
  repositoryUrl: Schema.optional(Schema.String.check(Schema.isPattern(/^https?:\/\/.+/))),
  iconUrl: Schema.optional(Schema.String.check(Schema.isPattern(/^https?:\/\/.+/)))
}) {}

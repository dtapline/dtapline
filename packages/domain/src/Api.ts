import * as Schema from "effect/Schema"
import { HttpApi, HttpApiEndpoint, HttpApiError, HttpApiGroup, HttpApiMiddleware } from "effect/unstable/httpapi"
import { ApiKeyResponse, CreateApiKeyInput } from "./ApiKey.js"
import { CreateDeploymentInput, Deployment, DeploymentFilters, DeploymentId } from "./Deployment.js"
import { CreateEnvironmentInput, Environment, EnvironmentId, UpdateEnvironmentInput } from "./Environment.js"
import * as Errors from "./Errors.js"
import { CreateProjectInput, Project, ProjectId, UpdateProjectInput } from "./Project.js"
import { CreateServiceInput, Service, ServiceId, UpdateServiceInput } from "./Service.js"
import { User } from "./User.js"
import { TestPatternRequest, TestPatternResponse, UpdateVersionPatternInput, VersionPattern } from "./VersionPattern.js"

// Convert branded types to string for path params
const ProjectIdFromString = Schema.String.pipe(Schema.decodeTo(ProjectId))
const EnvironmentIdFromString = Schema.String.pipe(Schema.decodeTo(EnvironmentId))
const ServiceIdFromString = Schema.String.pipe(Schema.decodeTo(ServiceId))
const DeploymentIdFromString = Schema.String.pipe(Schema.decodeTo(DeploymentId))

// ============================================================================
// Webhook API (Public - requires API key)
// ============================================================================

export class DeploymentsWebhookGroup extends HttpApiGroup.make("deploymentsWebhook")
  .add(
    HttpApiEndpoint.post("createDeployment", "/api/v1/deployments", {
      payload: CreateDeploymentInput,
      success: Schema.Struct({
        id: DeploymentId,
        version: Schema.String,
        message: Schema.String
      }),
      error: [
        Errors.UnauthorizedApiKey,
        Errors.InvalidApiKey,
        Errors.ApiKeyExpired,
        Errors.ProjectNotFound,
        Errors.PlanLimitExceeded,
        Errors.ValidationError,
        Errors.DatabaseError
      ]
    })
  )
{}

// ============================================================================
// Projects API
// ============================================================================

export class ProjectsGroup extends HttpApiGroup.make("projects")
  .add(
    HttpApiEndpoint.get("listProjects", "/api/v1/projects", {
      success: Schema.Struct({
        projects: Schema.Array(Project)
      }),
      error: [Errors.Unauthorized, Errors.DatabaseError]
    })
  )
  .add(
    HttpApiEndpoint.post("createProject", "/api/v1/projects", {
      payload: CreateProjectInput,
      success: Schema.Struct({
        project: Project
      }),
      error: [
        Errors.Unauthorized,
        Errors.Forbidden,
        Errors.PlanLimitExceeded,
        Errors.ProjectAlreadyExists,
        Errors.ValidationError,
        Errors.DatabaseError
      ]
    })
  )
  .add(
    HttpApiEndpoint.get("getProject", "/api/v1/projects/:projectId", {
      params: Schema.Struct({ projectId: ProjectIdFromString }),
      success: Project,
      error: [Errors.Unauthorized, Errors.ProjectNotFound, Errors.DatabaseError]
    })
  )
  .add(
    HttpApiEndpoint.put("updateProject", "/api/v1/projects/:projectId", {
      params: Schema.Struct({ projectId: ProjectIdFromString }),
      payload: UpdateProjectInput,
      success: Schema.Struct({
        project: Project
      }),
      error: [
        Errors.Unauthorized,
        Errors.Forbidden,
        Errors.ProjectNotFound,
        Errors.ValidationError,
        Errors.DatabaseError
      ]
    })
  )
  .add(
    HttpApiEndpoint.delete("deleteProject", "/api/v1/projects/:projectId", {
      params: Schema.Struct({ projectId: ProjectIdFromString }),
      error: [Errors.Unauthorized, Errors.Forbidden, Errors.ProjectNotFound, Errors.DatabaseError]
    })
  )
  .add(
    HttpApiEndpoint.get("getMatrix", "/api/v1/projects/:projectId/matrix", {
      params: Schema.Struct({ projectId: ProjectIdFromString }),
      success: Schema.Struct({
        environments: Schema.Array(Environment),
        services: Schema.Array(Service),
        deployments: Schema.Record(
          Schema.String,
          Schema.Record(Schema.String, Schema.NullOr(Deployment))
        )
      }),
      error: [Errors.Unauthorized, Errors.ProjectNotFound, Errors.DatabaseError]
    })
  )
  .add(
    HttpApiEndpoint.get("getDeployments", "/api/v1/projects/:projectId/deployments", {
      params: Schema.Struct({ projectId: ProjectIdFromString }),
      query: DeploymentFilters,
      success: Schema.Struct({
        deployments: Schema.Array(
          Schema.Struct({
            id: DeploymentId,
            projectId: ProjectId,
            environmentId: EnvironmentId,
            serviceId: ServiceId,
            version: Schema.String,
            commitSha: Schema.String,
            gitTag: Schema.optional(Schema.String),
            pullRequestUrl: Schema.optional(Schema.String),
            deployedBy: Schema.optional(Schema.String),
            deployedAt: Schema.Date,
            status: Schema.Literals(["success", "failed", "in_progress", "rolled_back"]),
            buildUrl: Schema.optional(Schema.String),
            releaseNotes: Schema.optional(Schema.String),
            metadata: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
            environment: Environment,
            service: Service
          })
        ),
        total: Schema.Number,
        limit: Schema.Number,
        offset: Schema.Number
      }),
      error: [
        Errors.Unauthorized,
        Errors.ProjectNotFound,
        Errors.EnvironmentNotFound,
        Errors.ServiceNotFound,
        Errors.DatabaseError
      ]
    })
  )
  .add(
    HttpApiEndpoint.get("getDeployment", "/api/v1/projects/:projectId/deployments/:deploymentId", {
      params: Schema.Struct({
        projectId: ProjectIdFromString,
        deploymentId: DeploymentIdFromString
      }),
      success: Deployment,
      error: [Errors.Unauthorized, Errors.DeploymentNotFound, Errors.ProjectNotFound, Errors.DatabaseError]
    })
  )
  .add(
    HttpApiEndpoint.get("compareEnvironments", "/api/v1/projects/:projectId/compare", {
      params: Schema.Struct({ projectId: ProjectIdFromString }),
      query: Schema.Struct({
        env1: EnvironmentIdFromString,
        env2: EnvironmentIdFromString
      }),
      success: Schema.Struct({
        env1: Environment,
        env2: Environment,
        differences: Schema.Array(
          Schema.Struct({
            service: Service,
            env1Deployment: Schema.NullOr(
              Schema.Struct({
                version: Schema.String,
                commitSha: Schema.String,
                deployedAt: Schema.Date,
                gitTag: Schema.optional(Schema.String),
                pullRequestUrl: Schema.optional(Schema.String)
              })
            ),
            env2Deployment: Schema.NullOr(
              Schema.Struct({
                version: Schema.String,
                commitSha: Schema.String,
                deployedAt: Schema.Date,
                gitTag: Schema.optional(Schema.String),
                pullRequestUrl: Schema.optional(Schema.String)
              })
            ),
            status: Schema.Literals(["same", "different", "only_in_env1", "only_in_env2"]),
            compareUrl: Schema.optional(Schema.String)
          })
        )
      }),
      error: [Errors.Unauthorized, Errors.ProjectNotFound, Errors.EnvironmentNotFound, Errors.DatabaseError]
    })
  )
{}

// ============================================================================
// Environments API (Global - per user/tenant, not per project)
// ============================================================================

export class EnvironmentsGroup extends HttpApiGroup.make("environments")
  .add(
    HttpApiEndpoint.get("listEnvironments", "/api/v1/environments", {
      success: Schema.Struct({
        environments: Schema.Array(Environment)
      }),
      error: [Errors.Unauthorized, Errors.DatabaseError]
    })
  )
  .add(
    HttpApiEndpoint.post("createEnvironment", "/api/v1/environments", {
      payload: CreateEnvironmentInput,
      success: Schema.Struct({
        environment: Environment
      }),
      error: [
        Errors.Unauthorized,
        Errors.Forbidden,
        Errors.EnvironmentAlreadyExists,
        Errors.ValidationError,
        Errors.DatabaseError
      ]
    })
  )
  .add(
    HttpApiEndpoint.put("updateEnvironment", "/api/v1/environments/:environmentId", {
      params: Schema.Struct({
        environmentId: EnvironmentIdFromString
      }),
      payload: UpdateEnvironmentInput,
      success: Schema.Struct({
        environment: Environment
      }),
      error: [
        Errors.Unauthorized,
        Errors.Forbidden,
        Errors.EnvironmentNotFound,
        Errors.ValidationError,
        Errors.DatabaseError
      ]
    })
  )
  .add(
    HttpApiEndpoint.delete("archiveEnvironment", "/api/v1/environments/:environmentId", {
      params: Schema.Struct({
        environmentId: EnvironmentIdFromString
      }),
      error: [Errors.Unauthorized, Errors.Forbidden, Errors.EnvironmentNotFound, Errors.DatabaseError]
    })
  )
  .add(
    HttpApiEndpoint.put("reorderEnvironment", "/api/v1/environments/:environmentId/reorder", {
      params: Schema.Struct({
        environmentId: EnvironmentIdFromString
      }),
      payload: Schema.Struct({
        newOrder: Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0))
      }),
      error: [Errors.Unauthorized, Errors.Forbidden, Errors.EnvironmentNotFound, Errors.DatabaseError]
    })
  )
  .add(
    HttpApiEndpoint.delete("deleteEnvironment", "/api/v1/environments/:environmentId/hard", {
      params: Schema.Struct({
        environmentId: EnvironmentIdFromString
      }),
      error: [
        Errors.Unauthorized,
        Errors.Forbidden,
        Errors.EnvironmentNotFound,
        Errors.EnvironmentHasDeployments,
        Errors.DatabaseError
      ]
    })
  )
{}

// ============================================================================
// Services API
// ============================================================================

export class ServicesGroup extends HttpApiGroup.make("services")
  .add(
    HttpApiEndpoint.get("listServices", "/api/v1/projects/:projectId/services", {
      params: Schema.Struct({ projectId: ProjectIdFromString }),
      success: Schema.Struct({
        services: Schema.Array(Service)
      }),
      error: [Errors.Unauthorized, Errors.ProjectNotFound, Errors.DatabaseError]
    })
  )
  .add(
    HttpApiEndpoint.post("createService", "/api/v1/projects/:projectId/services", {
      params: Schema.Struct({ projectId: ProjectIdFromString }),
      payload: CreateServiceInput,
      success: Schema.Struct({
        service: Service
      }),
      error: [
        Errors.Unauthorized,
        Errors.Forbidden,
        Errors.PlanLimitExceeded,
        Errors.ProjectNotFound,
        Errors.ServiceAlreadyExists,
        Errors.ValidationError,
        Errors.DatabaseError
      ]
    })
  )
  .add(
    HttpApiEndpoint.put("updateService", "/api/v1/projects/:projectId/services/:serviceId", {
      params: Schema.Struct({
        projectId: ProjectIdFromString,
        serviceId: ServiceIdFromString
      }),
      payload: UpdateServiceInput,
      success: Schema.Struct({
        service: Service
      }),
      error: [
        Errors.Unauthorized,
        Errors.Forbidden,
        Errors.ServiceNotFound,
        Errors.ValidationError,
        Errors.DatabaseError
      ]
    })
  )
  .add(
    HttpApiEndpoint.delete("archiveService", "/api/v1/projects/:projectId/services/:serviceId", {
      params: Schema.Struct({
        projectId: ProjectIdFromString,
        serviceId: ServiceIdFromString
      }),
      error: [Errors.Unauthorized, Errors.Forbidden, Errors.ServiceNotFound, Errors.DatabaseError]
    })
  )
  .add(
    HttpApiEndpoint.delete("deleteService", "/api/v1/projects/:projectId/services/:serviceId/hard", {
      params: Schema.Struct({
        projectId: ProjectIdFromString,
        serviceId: ServiceIdFromString
      }),
      error: [
        Errors.Unauthorized,
        Errors.Forbidden,
        Errors.ServiceNotFound,
        Errors.ServiceHasDeployments,
        Errors.DatabaseError
      ]
    })
  )
{}

// ============================================================================
// API Keys API
// ============================================================================

export class ApiKeysGroup extends HttpApiGroup.make("apiKeys")
  .add(
    HttpApiEndpoint.get("listApiKeys", "/api/v1/projects/:projectId/api-keys", {
      params: Schema.Struct({ projectId: ProjectIdFromString }),
      success: Schema.Struct({
        apiKeys: Schema.Array(ApiKeyResponse)
      }),
      error: [Errors.Unauthorized, Errors.ProjectNotFound, Errors.DatabaseError]
    })
  )
  .add(
    HttpApiEndpoint.post("createApiKey", "/api/v1/projects/:projectId/api-keys", {
      params: Schema.Struct({ projectId: ProjectIdFromString }),
      payload: CreateApiKeyInput,
      success: ApiKeyResponse,
      error: [
        Errors.Unauthorized,
        Errors.Forbidden,
        Errors.ProjectNotFound,
        Errors.ValidationError,
        Errors.DatabaseError
      ]
    })
  )
  .add(
    HttpApiEndpoint.delete("revokeApiKey", "/api/v1/projects/:projectId/api-keys/:apiKeyId", {
      params: Schema.Struct({
        projectId: ProjectIdFromString,
        apiKeyId: Schema.String
      }),
      error: [Errors.Unauthorized, Errors.Forbidden, Errors.ApiKeyNotFound, Errors.DatabaseError]
    })
  )
{}

// ============================================================================
// Version Patterns API
// ============================================================================

export class VersionPatternsGroup extends HttpApiGroup.make("versionPatterns")
  .add(
    HttpApiEndpoint.get("getVersionPattern", "/api/v1/projects/:projectId/version-patterns", {
      params: Schema.Struct({ projectId: ProjectIdFromString }),
      success: VersionPattern,
      error: [Errors.Unauthorized, Errors.ProjectNotFound, Errors.DatabaseError]
    })
  )
  .add(
    HttpApiEndpoint.put("updateVersionPattern", "/api/v1/projects/:projectId/version-patterns", {
      params: Schema.Struct({ projectId: ProjectIdFromString }),
      payload: UpdateVersionPatternInput,
      success: VersionPattern,
      error: [
        Errors.Unauthorized,
        Errors.Forbidden,
        Errors.ProjectNotFound,
        Errors.ValidationError,
        Errors.DatabaseError
      ]
    })
  )
  .add(
    HttpApiEndpoint.post("testPattern", "/api/v1/projects/:projectId/version-patterns/test", {
      params: Schema.Struct({ projectId: ProjectIdFromString }),
      payload: TestPatternRequest,
      success: TestPatternResponse,
      error: [Errors.Unauthorized, Errors.ValidationError]
    })
  )
{}

// ============================================================================
// User API
// ============================================================================

export class UserGroup extends HttpApiGroup.make("user")
  .add(
    HttpApiEndpoint.get("getCurrentUser", "/api/v1/user/me", {
      success: User,
      error: [Errors.Unauthorized, Errors.DatabaseError]
    })
  )
{}

// ============================================================================
// Auth API (Better Auth endpoints)
// ============================================================================

/**
 * Auth API Group for Better Auth endpoints
 *
 * All authentication requests (sign in, sign up, OAuth, session management)
 * are handled by Better Auth at /api/auth/*
 *
 * This group uses a catch-all route pattern to forward all requests to Better Auth
 */
export class AuthGroup extends HttpApiGroup.make("auth")
  .add(
    HttpApiEndpoint.get("handleAuth", "/api/auth/*", {
      // Better Auth returns raw HTTP responses, so we don't define a success schema
      // The response is handled directly by the Better Auth handler
      error: [Errors.DatabaseError]
    })
  )
  .add(
    HttpApiEndpoint.post("handleAuthPost", "/api/auth/*", {
      error: [Errors.DatabaseError]
    })
  )
{}

// ============================================================================
// Middlewares
// ============================================================================

/**
 * Middleware that blocks non-GET requests for demo users
 *
 * Demo users can view all data (GET requests) but cannot create, update, or delete
 * anything (POST, PUT, PATCH, DELETE requests).
 *
 * This provides a cleaner authorization approach than checking `requireWriteAccess`
 * in every single endpoint handler.
 */
export class DemoUserMiddleware extends HttpApiMiddleware.Service<DemoUserMiddleware>()("DemoUserMiddleware", {
  error: HttpApiError.Forbidden
}) {}

/**
 * Middleware that converts request decoding failures (invalid params, query,
 * headers, or payload) into a `ValidationError` with a descriptive message.
 *
 * By default, Effect's HttpApi responds to schema decode failures with an
 * empty 400 response (to avoid leaking internal schema details). This
 * middleware restores a JSON error body describing what failed, matching the
 * rest of this API's error responses.
 */
export class SchemaErrorMiddleware extends HttpApiMiddleware.Service<SchemaErrorMiddleware>()(
  "SchemaErrorMiddleware",
  {
    error: Errors.ValidationError
  }
) {}

// ============================================================================
// Main API
// ============================================================================

export class DtaplineApi extends HttpApi.make("dtapline-api")
  .add(DeploymentsWebhookGroup)
  .add(AuthGroup)
  .add(ProjectsGroup)
  .add(EnvironmentsGroup)
  .add(ServicesGroup)
  .add(ApiKeysGroup)
  .add(VersionPatternsGroup)
  .add(UserGroup)
  .middleware(DemoUserMiddleware) // Apply demo user middleware to all endpoints
  .middleware(SchemaErrorMiddleware) // Convert schema decode failures into descriptive ValidationError responses
{}

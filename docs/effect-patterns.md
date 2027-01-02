# Effect Patterns

## Domain Models (Effect Schema)

```typescript
// Domain models
export class Todo extends Schema.Class<Todo>("Todo")({
  id: TodoId,
  title: Schema.NonEmptyTrimmedString,
  completed: Schema.Boolean
}) {}

// Branded types
export class TodoId extends Schema.Brand<TodoId>("TodoId")<
  Schema.Schema.Type<typeof Schema.Number>
>(Schema.Number, {}) {}
```

## Error Handling

**Define tagged errors:**
```typescript
export class TodoNotFound extends Schema.TaggedError<TodoNotFound>()(
  "TodoNotFound",
  { id: TodoId }
) {}
```

**Return errors in Effect type:**
```typescript
getById(id: TodoId): Effect.Effect<Todo, TodoNotFound>
```

**Handle specific errors:**
```typescript
Effect.gen(function*() {
  return yield* todosRepo.getById(id)
}).pipe(
  Effect.catchTag("TodoNotFound", () => 
    Effect.succeed(/* fallback */)
  )
)
```

**Critical principles:**
- **Never use try/catch in Effect code**
- Errors are first-class values in Effect types
- Use `Schema.TaggedError` for domain errors
- Use `Effect.catchTag` for specific error handling
- Map errors to HTTP statuses in API definitions

## Effect Composition

**Generator syntax:**
```typescript
Effect.gen(function*() {
  const repo = yield* TodosRepository
  const todo = yield* repo.getById(id)
  return todo
})
```

**Always use `yield*` to unwrap Effect values**

## Services & Dependency Injection

**Service definition:**
```typescript
export class TodosRepository extends Effect.Service<TodosRepository>()(
  "TodosRepository",
  { /* dependencies */ }
) {}
```

**Layer composition:**
```typescript
export const TodosRepositoryLive = Layer.succeed(
  TodosRepository,
  TodosRepository.of({ /* implementation */ })
)
```

## API Definitions

```typescript
HttpApiEndpoint.get("getById", "/todos/:id")
  .addError(TodoNotFound, { status: 404 })
  .setSuccess(Todo)
```

## Current User and Owner

The API boundary and the data layer are separate:

- `packages/domain/src/Middlewares.ts` (shared with the UI) defines `AuthenticationMiddleware`, which requires a session and provides `CurrentUser` (the user, with its role) to the handlers, and `DemoUserMiddleware`, which is applied once, on `DtaplineApi`. Every group declares `AuthenticationMiddleware`, except `auth` (Better Auth) and `deploymentsWebhook` (API key).
- `OwnerId` is defined in the data layer, in `packages/api/src/Repositories/OwnerId.ts`. It is the id of the user whose data an operation works on. Repositories (and the services that use them) import only this. They never import the middleware definitions or `CurrentUser`.

The methods of `ProjectsRepository` and `EnvironmentsRepository` require `OwnerId` from the Effect context (it appears in their `R` type) and use it in every filter and insert: `findById(projectId)`, `list()`, `create(input)`. A project or environment of someone else fails with the same not-found error as one that does not exist. Because the requirement is in the type, running these methods where no owner is provided does not compile.

The handlers provide it from `CurrentUser` with `asOwner` (`packages/api/src/Utils/AsOwner.ts`), which has no other lookup and no cast. The result requires `CurrentUser`, which `AuthenticationMiddleware` provides. `asOwner` is applied at the handler boundary, to every handler of the owner-scoped groups (projects, environments, services, apiKeys, versionPatterns), whether or not the handler strictly needs it; services and repositories only require `OwnerId` in their types and never apply it:

```typescript
.handle("listEnvironments", () =>
  asOwner(Effect.gen(function*() {
    const environments = yield* environmentsRepo.list(false)
    return { environments }
  })))
```

The webhook has no `CurrentUser`: it uses `Effect.provideService(OwnerId, apiKey.userId)`. The tests use `asOwner(userId)` from `packages/api/test/_owner.ts`.

Services, deployments, API keys and version patterns store only the id of their project, so their methods take `(projectId, id)`. For an endpoint with a `:projectId` in its path, the project is looked up by the service for `getMatrix`, `compareEnvironments` and `processWebhook` (the handler passes the project id on), and by the handler for `getDeployment` and every other handler. In the second case the handler starts with `projectsRepo.findById(projectId)`, binds the project it returns and passes `project.id` on (this is `updateService` in `packages/api/src/Api/ServicesGroup.ts`):

```typescript
.handle("updateService", ({ path: { projectId, serviceId }, payload }) =>
  asOwner(Effect.gen(function*() {
    const project = yield* projectsRepo.findById(projectId) // fails with ProjectNotFound unless the owner has the project
    const service = yield* servicesRepo.update(project.id, serviceId, payload)
    return { service }
  })))
```

A handler backed by `getMatrix`, `compareEnvironments` or `processWebhook` passes the project id on and the service looks the project up (`getMatrix` in `packages/api/src/Api/ProjectsGroup.ts`):

```typescript
.handle("getMatrix", ({ path: { projectId } }) =>
  asOwner(Effect.gen(function*() {
    const matrix = yield* matrixService.getMatrix(projectId) // the service calls projectsRepo.findById(projectId)
    // ...
  })))
```

## Workspace Dependencies

Use `workspace:^` for internal dependencies in package.json:
```json
{
  "dependencies": {
    "@dtapline/domain": "workspace:^"
  }
}
```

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

The middlewares are defined in `packages/domain/src/Middlewares.ts`:

- `Authentication` requires a session and provides `CurrentUser` (the user, with its role) to the handlers. Every group declares it, except `auth` (Better Auth) and `deploymentsWebhook` (API key).
- `OwnerScope` provides `OwnerId` (the id of the current user) from `CurrentUser`, without another lookup. It runs inside `Authentication`: the middleware declared last runs first, so declare `.middleware(OwnerScope)` before `.middleware(Authentication)`.
- `DemoUserMiddleware` is applied once, on `DtaplineApi`.

`OwnerId` is the user whose data an operation works on. The methods of `ProjectsRepository` and `EnvironmentsRepository` require it from the Effect context (it appears in their `R` type) and use it in every filter and insert: `findById(projectId)`, `list()`, `create(input)`. A project or environment of someone else fails with the same not-found error as one that does not exist. Because the requirement is in the type, calling these methods where no owner is provided does not compile. Where there is no `OwnerScope`, provide it explicitly (the webhook uses `Effect.provideService(OwnerId, apiKey.userId)`, the tests use `asOwner(userId)` from `packages/api/test/_owner.ts`).

Services, deployments, API keys and version patterns store only the id of their project, so their methods take `(projectId, id)`. The handler of an endpoint with a `:projectId` in its path starts with `projectsRepo.findById(projectId)`, which also provides the project:

```typescript
.handle("getService", ({ path: { projectId, serviceId } }) =>
  Effect.gen(function*() {
    yield* projectsRepo.findById(projectId) // fails with ProjectNotFound unless the owner has the project
    return yield* servicesRepo.findById(projectId, serviceId)
  }))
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

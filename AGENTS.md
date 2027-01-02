# Dtapline - Deployment Tracking Dashboard

Visualize and track deployments across environments in a 2D matrix. Effect-TS backend + React UI + CLI for CI/CD integration.

**Tech Stack:** Effect-TS, MongoDB, React 19, TanStack Router, Tailwind CSS  
**Package Manager:** `pnpm` (v9.10.0)

## Quick Start

```bash
# Start backend (requires MongoDB running)
cd packages/api && pnpm dev

# Start frontend
cd packages/ui && pnpm dev

# Test CLI
cd packages/cli && node bin/dtapline.js --help
```

**Prerequisites:** MongoDB running locally or Atlas connection. See [packages/api/README.md](packages/api/README.md) for setup.

## Essential Commands

```bash
pnpm build         # Build all packages
pnpm check         # Type check
pnpm test          # Run all tests
pnpm test:smoke    # Smoke tests of api, cli and ui (see docs/testing.md)
pnpm dedupe        # Deduplicate dependencies (run after adding/updating deps)
```

**Single test:** `pnpm vitest path/to/test.test.ts`

## Critical Rules

1. **No automatic commits or pushes:** NEVER commit or push code without explicit user consent. Always ask the user before running `git commit` commands. NEVER run `git push` under any circumstances - the user will push manually.

2. **ESM imports in Effect packages:** Use `.js` extensions in relative imports

   ```typescript
   import { TodosRepository } from "./TodosRepository.js" // Required!
   ```

3. **Effect error handling:** Never use try/catch. Use `Effect.catchTag` for tagged errors.

4. **Deduplicate dependencies:** After adding or updating dependencies, always run `pnpm dedupe` to keep the lock file optimized and prevent duplicate package versions

5. **MongoDB null handling:** MongoDB stores optional fields as `null`, but Effect Schema expects `undefined`

   ```typescript
   // Document interface
   interface Document {
     field?: string | null  // Allow null from MongoDB
   }
   
   // Reading from DB (convert null → undefined)
   const entity = {
     field: doc.field ?? undefined
   }
   
   // Writing to DB (convert undefined → null)
   const document = {
     field: input.field ?? null
   }
   ```
   
   This pattern is applied in all 6 MongoDB repositories (ProjectsRepository, EnvironmentsRepository, ServicesRepository, DeploymentsRepository, ApiKeysRepository, VersionPatternsRepository). See any repository for examples.

6. **Current user and owner:** The API boundary (handlers) reads the user with `yield* CurrentUser` (provided by `AuthenticationMiddleware`). Repositories never import middleware or `CurrentUser`: the methods for projects and environments require `OwnerId`, a data-layer context tag defined in `packages/api/src/Repositories/OwnerId.ts`, so they only see the data of that user, and forgetting the owner is a compile error. `asOwner(...)` (`packages/api/src/Utils/AsOwner.ts`) is applied at the handler boundary, to every handler of the owner-scoped groups (projects, environments, services, apiKeys, versionPatterns); services and repositories only require `OwnerId` in their types. The webhook provides it from the API key. For an endpoint with a `:projectId`, `getMatrix`, `compareEnvironments` and `processWebhook` find the project inside the service; `getDeployment` and every other `:projectId` handler start with `const project = yield* projectsRepo.findById(projectId)` and pass `project.id` on. See [Effect Patterns](docs/effect-patterns.md#current-user-and-owner).

## Security

- **Gitleaks** runs on pre-push hook automatically to prevent secrets from being committed
- Never commit secrets (API keys, MongoDB URIs, etc.)
- Run `pnpm gitleaks:staged` before committing sensitive changes
- Custom rules defined in [.gitleaks.toml](.gitleaks.toml)

## Detailed Guides

- [Commands Reference](docs/commands.md) - All build, test, lint commands
- [TypeScript Style Guide](docs/typescript-style.md) - Formatting, imports, naming, types
- [Effect Patterns](docs/effect-patterns.md) - Services, errors, schemas, dependency injection
- [React Patterns](docs/react-patterns.md) - Components, styling, TanStack Router
- [Testing Guide](docs/testing.md) - Vitest patterns and structure
- [Release Pipeline](docs/release-pipeline.md) - Changesets workflow and automated deployments

## Resources

- [Effect Documentation](https://effect.website/llms.txt)
- [TanStack Router](https://tanstack.com/router)

import { SchemaErrorMiddleware } from "@dtapline/domain/Api"
import { ValidationError } from "@dtapline/domain/Errors"
import * as Effect from "effect/Effect"
import * as SchemaIssue from "effect/SchemaIssue"
import { HttpApiMiddleware } from "effect/unstable/httpapi"

// ============================================================================
// Tree formatter — port of Effect 3's `ParseResult.TreeFormatter`, adapted to
// Effect 4's `SchemaIssue.Issue` model.
//
// Effect 4 dropped the old ASCII tree formatter in favor of a flatter default
// (`"<message>\n  at <path>"`). This restores the pre-migration tree output
// (e.g. `["name"]\n└─ Expected ...`), including proper `├─`/`└─` branching
// when multiple fields fail at once, which the flat formatter can't express.
//
// The tree-drawing algorithm (`makeTree`/`draw`/`drawTree`) is copied
// verbatim from `effect@3`'s `ParseResult.ts`, since it operates on a generic
// `{ value, forest }` tree shape unrelated to the schema internals that
// changed between v3 and v4. Only `issueForest` (which walks the issue tree)
// is new, built from v4's `SchemaIssue` tags and its public `defaultLeafHook`
// / `defaultCheckHook` formatters so the actual message text still comes from
// Effect's own code, not reimplemented here.
// ============================================================================

interface Tree {
  readonly value: string
  readonly forest: ReadonlyArray<Tree>
}

const makeTree = (value: string, forest: ReadonlyArray<Tree> = []): Tree => ({ value, forest })

const draw = (indentation: string, forest: ReadonlyArray<Tree>): string => {
  let result = ""
  const len = forest.length
  for (let i = 0; i < len; i++) {
    const tree = forest[i]
    const isLast = i === len - 1
    result += indentation + (isLast ? "└" : "├") + "─ " + tree.value
    result += draw(indentation + (len > 1 && !isLast ? "│  " : "   "), tree.forest)
  }
  return result
}

const drawTree = (tree: Tree): string => tree.value + draw("\n", tree.forest)

const formatPathKey = (key: PropertyKey): string =>
  typeof key === "string" ? `[${JSON.stringify(key)}]` : `[${String(key)}]`
const formatPath = (path: ReadonlyArray<PropertyKey>): string => path.map(formatPathKey).join("")

/**
 * Walks a `SchemaIssue.Issue` into a forest of `Tree` nodes.
 *
 * `Composite`/`AnyOf`/`Encoding` are transparent (no wrapper node — v4's AST
 * doesn't expose the readable struct signatures v3 printed as titles, so a
 * generic `<Objects>`/`<String>` label would only add noise). `Pointer`
 * contributes a path node. `Filter` uses the built-in `defaultCheckHook`,
 * falling back to the filter's `expected` annotation. Leaves use the
 * built-in `defaultLeafHook`.
 */
const issueForest = (issue: SchemaIssue.Issue): ReadonlyArray<Tree> => {
  switch (issue._tag) {
    case "Composite":
    case "AnyOf":
      return issue.issues.flatMap(issueForest)
    case "Encoding":
      return issueForest(issue.issue)
    case "Pointer":
      return [makeTree(formatPath(issue.path), issueForest(issue.issue))]
    case "Filter": {
      const message = SchemaIssue.defaultCheckHook(issue)
      if (message !== undefined) {
        return [makeTree(message)]
      }
      const expected = (issue.filter.annotations as { expected?: unknown } | undefined)?.expected
      if (typeof expected === "string") {
        return [makeTree(`Expected ${expected}`)]
      }
      return issueForest(issue.issue)
    }
    default:
      return [makeTree(SchemaIssue.defaultLeafHook(issue))]
  }
}

const formatIssueTree = (issue: SchemaIssue.Issue): string => {
  const forest = issueForest(issue)
  if (forest.length === 0) return ""
  if (forest.length === 1) return drawTree(forest[0])
  return draw("\n", forest).replace(/^\n/, "")
}

/**
 * Converts Effect HttpApi's default (empty-body) schema decode failures into
 * a descriptive `ValidationError` JSON response, matching the rest of the
 * API's error shape and restoring the tree-style formatting used before the
 * Effect 4 migration.
 */
export const SchemaErrorMiddlewareLive = HttpApiMiddleware.layerSchemaErrorTransform(
  SchemaErrorMiddleware,
  (schemaError) =>
    Effect.fail(
      new ValidationError({
        field: schemaError.kind,
        message: formatIssueTree(schemaError.cause.issue)
      })
    )
)

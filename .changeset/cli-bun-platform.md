---
"@dtapline/cli": patch
---

Run the CLI on the Bun platform (`@effect/platform-bun`) instead of `@effect/platform-node`, matching the compiled Bun binary that is shipped. The CLI now uses Bun's fetch for HTTP, so `HTTP_PROXY`/`HTTPS_PROXY`/`NO_PROXY` are honoured (set `NO_PROXY` for internal or localhost servers). Redirects are not followed for `deploy` and the dashboard's data requests, and a 3xx response is reported as a failure, as before.

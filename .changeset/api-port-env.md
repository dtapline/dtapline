---
"@dtapline/api": patch
---

Make the API server port configurable via the `PORT` environment variable (default 3000). The startup banner now prints the actual port, and an invalid `PORT` fails with a readable configuration error.

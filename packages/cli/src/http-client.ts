import { FetchHttpClient } from "@effect/platform"
import { Layer } from "effect"

/**
 * Fetch-based HttpClient that does not follow redirects, so a 3xx response
 * surfaces as a failure instead of silently turning a POST into a GET.
 */
export const HttpClientLayer = FetchHttpClient.layer.pipe(
  Layer.provide(Layer.succeed(FetchHttpClient.RequestInit, { redirect: "manual" }))
)

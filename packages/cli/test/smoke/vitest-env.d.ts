import "vitest"

declare module "vitest" {
  export interface ProvidedContext {
    smokeApiUrl: string
  }
}

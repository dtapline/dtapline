import "vitest"

declare module "vitest" {
  export interface ProvidedContext {
    e2eApiUrl: string
  }
}

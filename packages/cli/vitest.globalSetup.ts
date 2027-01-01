import type { RunningApi, RunningMongo } from "@dtapline/test-utils/stack"
import { startApi, startMongo } from "@dtapline/test-utils/stack"
import type { GlobalSetupContext } from "vitest/node"

let mongo: RunningMongo | undefined
let api: RunningApi | undefined

/**
 * Starts an in-memory MongoDB replica set and the real API server for the CLI smoke tests,
 * and provides the API URL to tests via inject("smokeApiUrl").
 */
export async function setup({ provide }: GlobalSetupContext) {
  mongo = await startMongo()
  try {
    api = await startApi({ mongoUri: mongo.uri })
  } catch (error) {
    await mongo.stop()
    mongo = undefined
    throw error
  }
  provide("smokeApiUrl", api.url)
}

export async function teardown() {
  await api?.stop()
  await mongo?.stop()
  api = undefined
  mongo = undefined
}

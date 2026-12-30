import type { GlobalSetupContext } from "vitest/node"
import type { RunningApi, RunningMongo } from "./stack.js"
import { startApi, startMongo } from "./stack.js"

let mongo: RunningMongo | undefined
let api: RunningApi | undefined

/**
 * Starts an in-memory MongoDB replica set and the real API server for the CLI e2e tests,
 * and provides the API URL to tests via inject("e2eApiUrl").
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
  provide("e2eApiUrl", api.url)
}

export async function teardown() {
  await api?.stop()
  await mongo?.stop()
  api = undefined
  mongo = undefined
}

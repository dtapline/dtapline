import { getFreePort, startApi, startMongo, startUi } from "./stack.js"

/**
 * Starts MongoDB (in-memory replica set), the real API server and the UI's Vite dev server
 * (pointed at that API) for the Playwright flow. The URLs are exported through the environment
 * so tests (which run in worker processes started afterwards) can read them. The returned
 * function is Playwright's teardown.
 */
export default async function globalSetup() {
  const uiPort = await getFreePort()
  const uiOrigin = `http://localhost:${uiPort}`

  const mongo = await startMongo()
  const stops: Array<() => Promise<void>> = [mongo.stop]
  const stopAll = async () => {
    for (const stop of stops.reverse()) await stop()
  }

  try {
    const api = await startApi({ mongoUri: mongo.uri, corsOrigins: [uiOrigin] })
    stops.push(api.stop)
    const ui = await startUi({ port: uiPort, apiUrl: api.url })
    stops.push(ui.stop)

    process.env.E2E_API_URL = api.url
    process.env.E2E_UI_URL = ui.url
  } catch (error) {
    await stopAll()
    throw error
  }

  return stopAll
}

import { reservePort, startApi, startMongo, startUi } from "@dtapline/test-utils/stack"

/**
 * Starts MongoDB (in-memory replica set), the real API server and the UI's Vite dev server
 * (pointed at that API) for the Playwright flow. The URLs are exported through the environment
 * so tests (which run in worker processes started afterwards) can read them. The returned
 * function is Playwright's teardown.
 */
export default async function globalSetup() {
  const mongo = await startMongo()
  // The API's CORS origin must name the UI origin, so the UI port is reserved before the API starts
  // (and after the slow MongoDB start) and held until just before Vite binds it
  const uiPort = await reservePort()
  const stops: Array<() => Promise<void>> = [mongo.stop]
  const stopAll = async () => {
    await uiPort.release()
    for (const stop of stops.reverse()) await stop()
  }

  try {
    const api = await startApi({ mongoUri: mongo.uri, corsOrigins: [`http://localhost:${uiPort.port}`] })
    stops.push(api.stop)
    const ui = await startUi({ port: uiPort, apiUrl: api.url })
    stops.push(ui.stop)

    process.env.SMOKE_API_URL = api.url
    process.env.SMOKE_UI_URL = ui.url
  } catch (error) {
    await stopAll()
    throw error
  }

  return stopAll
}

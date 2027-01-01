import { expect, test } from "@playwright/test"

const requireEnv = (name: string) => {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is not set; the Playwright globalSetup did not run`)
  return value
}

test("sign up, set up a project, report a deployment and see it in the matrix", async ({ page, request }) => {
  const apiUrl = requireEnv("SMOKE_API_URL")
  const uiUrl = requireEnv("SMOKE_UI_URL")
  const email = `ui-smoke-${Date.now()}@example.com`
  const password = "testpass123"

  const consoleErrors: Array<string> = []
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(`[console.error] ${message.text()}`)
  })
  page.on("pageerror", (error) => {
    consoleErrors.push(`[pageerror] ${error.message}`)
  })

  // The API server has no WebSocket endpoint (that lives in the separate API Gateway Lambda
  // in production), so answer the UI's realtime connection in the browser instead of letting
  // it fail and retry.
  await page.routeWebSocket(/\/ws\?token=/, () => {})

  // 1. Sign up with email and password
  await page.goto(`${uiUrl}/signup`)
  await page.getByLabel("Name", { exact: true }).fill("UI Smoke User")
  await page.getByLabel("Email").fill(email)
  await page.getByLabel("Password", { exact: true }).fill(password)
  await page.getByLabel("Confirm Password").fill(password)
  await page.getByRole("button", { name: "Sign up" }).click()
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible()

  // 2. Create a project
  await page.getByRole("button", { name: "Create your first project" }).click()
  await page.getByRole("dialog").getByLabel("Name", { exact: true }).fill("Smoke Project")
  await page.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
  await expect(page.getByRole("heading", { name: "Smoke Project", level: 1 })).toBeVisible()
  const projectUrl = page.url()

  // 3. Add an environment (environments are global to the user)
  await page.getByRole("link", { name: "Environments" }).click()
  await page.getByRole("button", { name: "Add Environment" }).click()
  await page.getByRole("dialog").getByLabel("Name", { exact: true }).fill("Production")
  await page.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
  await expect(page.getByRole("heading", { name: "Production", level: 3 })).toBeVisible()

  // 4. Add a service to the project
  await page.goto(projectUrl)
  await page.getByRole("button", { name: "Services", exact: true }).click()
  await page.getByRole("button", { name: "Add Service" }).click()
  await page.getByRole("dialog").getByLabel("Name", { exact: true }).fill("API Server")
  await page.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
  await expect(page.getByRole("heading", { name: "API Server", level: 3 })).toBeVisible()

  // 5. Create an API key
  await page.getByRole("button", { name: "Settings", exact: true }).click()
  await page.getByRole("button", { name: "Create API Key" }).click()
  await page.getByRole("dialog").getByLabel("Key Name").fill("smoke-ci")
  await page.getByRole("dialog").getByRole("button", { name: "Create API Key" }).click()
  const keyInput = page.getByRole("dialog").locator("input[readonly]")
  await expect(keyInput).toBeVisible()
  const apiKey = await keyInput.inputValue()
  expect(apiKey.length).toBeGreaterThan(10)
  await page.getByRole("button", { name: "I've saved the key" }).click()

  // 6. Report a deployment through the webhook
  const webhook = await request.post(`${apiUrl}/api/v1/deployments`, {
    headers: { authorization: `Bearer ${apiKey}` },
    data: { environment: "production", service: "api-server", commitSha: "abc123def4567890", version: "1.2.3" }
  })
  expect(webhook.status()).toBe(200)
  expect(await webhook.json()).toMatchObject({ version: "1.2.3" })

  // 7. It shows up in the matrix (the page also renders a hidden mobile layout, so only count visible text)
  await page.goto(projectUrl)
  await expect(page.getByRole("heading", { name: "Deployment Matrix" })).toBeVisible()
  await expect(page.getByRole("columnheader", { name: "Production" })).toBeVisible()
  await expect(page.getByText("API Server").filter({ visible: true }).first()).toBeVisible()
  await expect(page.getByText("1.2.3").filter({ visible: true }).first()).toBeVisible()

  expect(consoleErrors).toEqual([])
})

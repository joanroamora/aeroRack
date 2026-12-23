import { test, expect } from "@playwright/test"

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (e) => {
    throw e
  })
  await page.goto("/")
  await expect(page.locator("canvas")).toBeVisible({ timeout: 15000 })
})

async function canvasSignature(page: import("@playwright/test").Page) {
  return page.locator('[data-pov-viewport] canvas').evaluate((el) => {
    const canvas = el as HTMLCanvasElement
    const ctx = canvas.getContext("2d")!
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data
    const colors = new Set<number>()
    let checksum = 0
    for (let i = 0; i < data.length; i += 64) {
      const rgb = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2]
      colors.add(rgb)
      checksum = (checksum * 31 + rgb) >>> 0
    }
    return { colors: colors.size, checksum }
  })
}

test("16-bit PoV camera renders live 3D warehouse scenes in Fleet and updates during movement", async ({
  page,
}) => {
  await page.locator("nav").getByRole("button", { name: "Flota" }).click()
  await expect(page.getByLabel("Modelo comercial")).toBeVisible()
  await page.getByLabel("Velocidad del reloj").selectOption("1")
  await page.getByRole("button", { name: "Simular ciclo" }).click()
  await page.getByLabel("Pausar").click()
  await page.getByLabel("Siguiente estado").click()

  await page.getByRole("button", { name: "Abrir vista PoV" }).click()
  await expect(page.locator("[data-pov-viewport]")).toBeVisible()
  // Wait for several requestAnimationFrame draws
  await page.waitForTimeout(250)
  const firstFrame = await canvasSignature(page)
  expect(firstFrame.colors).toBeGreaterThan(10)

  await page.screenshot({ path: "../.tmp/pov-fleet.png", animations: "disabled" })

  // Advance drone along its inspection path and verify the PoV camera feed updates
  const clock = page.getByLabel("Tiempo simulado")
  const t0 = Number(await clock.inputValue())
  await clock.fill(String(t0 + 35))
  await page.waitForTimeout(250)
  const movedFrame = await canvasSignature(page)
  expect(movedFrame.colors).toBeGreaterThan(10)
  expect(movedFrame.checksum).not.toBe(firstFrame.checksum)

  // Switch active PoV drone to D02 and toggle expanded mode
  await page.locator(".povDrones").getByRole("button", { name: "D02" }).click()
  await page.getByLabel("Ampliar vista PoV").click()
  await expect(page.locator(".povWindow.expanded")).toBeVisible()
  await page.getByLabel("Ocultar PoV").click()
  await expect(page.locator("[data-pov-viewport]")).toHaveCount(0)
})

test("hardware health modal models component degradation, wear presets and electrical telemetry", async ({
  page,
}) => {
  await page.locator("nav").getByRole("button", { name: "Flota" }).click()
  await expect(page.getByLabel("Modelo comercial")).toBeVisible()
  await page.getByRole("button", { name: "Simular ciclo" }).click()
  await page.getByLabel("Pausar").click()
  await page.getByLabel("Siguiente estado").click()
  await expect(page.locator(".flightStatus")).toContainText("W")
  await expect(page.locator(".flightStatus")).toContainText("V")

  await page.getByRole("button", { name: /Desgaste y hardware/ }).click()
  const dialog = page.getByRole("dialog", { name: "Estado de hardware y degradación" })
  await expect(dialog).toBeVisible()
  await expect(dialog.locator(".compItem")).toHaveCount(6)
  await expect(dialog).toContainText("Batería LiPo")
  await expect(dialog).toContainText("Motores Brushless")
  await expect(dialog).toContainText("Hélices")

  // Apply heavy wear preset and re-run to verify SoH & autonomy impact update
  await dialog.getByRole("button", { name: "Alto desgaste (340 ciclos)" }).click()
  await dialog.getByRole("button", { name: "Aplicar y simular" }).click()
  await expect(dialog).toContainText(/8[23]\.\d%/)
  await expect(dialog).toContainText("mΩ")
  await page.screenshot({ path: "../.tmp/hardware-health.png", animations: "disabled" })
  await dialog.getByLabel("Cerrar diagnóstico").click()
  await expect(dialog).toHaveCount(0)
})

test("16-bit PoV camera works in Missions with physical stock and bilingual HUD", async ({ page }) => {
  await page.locator("nav").getByLabel("Misiones").click()
  await page.getByRole("button", { name: "Generar ejemplo", exact: true }).click()
  await expect(page.getByRole("button", { name: "Iniciar misión", exact: true })).toBeEnabled()
  await page.getByRole("button", { name: "Iniciar misión", exact: true }).click()
  await page.getByLabel("Velocidad del reloj").selectOption("30")
  await expect(page.locator(".capture")).toBeVisible({ timeout: 15000 })
  await page.getByRole("button", { name: "Pausar", exact: true }).click()

  await page.getByRole("button", { name: "Abrir vista PoV" }).click()
  await expect(page.locator("[data-pov-viewport]")).toBeVisible()
  await page.waitForTimeout(250)
  const sig = await canvasSignature(page)
  expect(sig.colors).toBeGreaterThan(10)
  await page.screenshot({ path: "../.tmp/pov-mission.png", animations: "disabled" })

  // Switch to English and verify translated PoV controls
  await page.getByLabel("Idioma").selectOption("en")
  await expect(page.locator(".povHeader b")).toHaveText("PoV Camera")
})

import { test, expect, type Page } from "@playwright/test"
import { readFile } from "node:fs/promises"

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true })

async function openMissionSetup(page: Page) {
  await page.locator("nav").getByLabel("Misiones").click()
  await expect(button(page, "Generar ejemplo")).toBeEnabled()
  await button(page, "Generar ejemplo").click()
  await expect(button(page, "Iniciar misión")).toBeEnabled()
}

async function downloadJson(page: Page) {
  const download = page.waitForEvent("download")
  await button(page, "JSON").click()
  return JSON.parse(await readFile(await (await download).path(), "utf8"))
}

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (e) => {
    throw e
  })
  await page.goto("/")
  await expect(page.locator("canvas")).toBeVisible({ timeout: 15000 })
})

test("command center visualizes level-aware obstacles, enforces human no-overflight, and executes live RTH reassignment", async ({
  page,
}) => {
  await openMissionSetup(page)

  // Open Command Center obstacle panel
  await page.getByText("Centro de mando · Obstáculos").click()
  await expect(page.locator(".policyNote")).toContainText("prohibido sobrevolar personas")

  // Add a forklift preset on Aisle 2 (blocks N1-N2, N3 clear)
  await page.locator('[data-preset="forklift"]').click()
  // Add a custom human operator on Aisle 3 (blocks all levels N1-N3, no overflight)
  await page.getByLabel("Pasillo", { exact: true }).selectOption("3")
  await page.getByLabel("Obstáculo", { exact: true }).selectOption("human")
  await page.locator('[data-add-obstacle="true"]').click()

  await expect(page.locator("[data-obs-item]")).toHaveCount(2)

  // Level 1: both forklift (Aisle 2) and human (Aisle 3) are actively blocking
  await expect(page.locator('[data-obstacle="OBS-01"]')).toHaveAttribute(
    "data-obstacle-state",
    "blocking",
  )
  await expect(page.locator('[data-obstacle="OBS-02"]')).toHaveAttribute(
    "data-obstacle-state",
    "blocking",
  )
  await page.screenshot({ path: "../.tmp/command-map-n1.png" })

  // Level 3: forklift switches to underneath (N3 LIBRE!), while human STILL blocks N3!
  await button(page, "Nivel 3").click()
  await expect(page.locator('[data-obstacle="OBS-01"]')).toHaveAttribute(
    "data-obstacle-state",
    "underneath",
  )
  await expect(page.locator('[data-obstacle="OBS-01"]')).toContainText("N3 LIBRE")
  await expect(page.locator('[data-obstacle="OBS-02"]')).toHaveAttribute(
    "data-obstacle-state",
    "blocking",
  )
  await page.screenshot({ path: "../.tmp/command-map-n3.png" })

  // Start mission
  await button(page, "Iniciar misión").click()
  await page.getByLabel("Velocidad del reloj").selectOption("30")
  await expect(page.locator(".capture")).toBeVisible({ timeout: 15000 })
  await button(page, "Pausar").click()

  // Open 16-bit PoV camera to confirm obstacles & HUD render without errors
  await page.getByRole("button", { name: "Abrir vista PoV" }).click()
  await expect(page.locator("[data-pov-viewport]")).toBeVisible()
  await page.waitForTimeout(250)

  // Trigger live RTH on D01 and verify alert + reassignment in Command Console
  await page.locator('[data-rth-drone="D01"]').click()
  await expect(page.locator('[data-rth-drone="D01"]')).toBeDisabled()
  await page.getByRole("tab", { name: /Alertas/ }).click()
  await expect(page.locator('[data-alert-code="rth_reassigned"]')).toBeVisible({ timeout: 10000 })
  await expect(page.locator('[data-alert-code="human_no_overflight"]')).toBeVisible()
  await expect(page.locator('[data-alert-code="overflight_levels_clear"]')).toBeVisible()
  await page.screenshot({ path: "../.tmp/command-live-rth.png" })

  // Jump to end and open report
  await page.getByLabel("Ocultar PoV").click()
  await button(page, "Ir al final").click()
  await button(page, "Ver reporte").click()
  await expect(page.getByRole("dialog")).toBeVisible()

  // Default omits Level 1 (160 targets across L2-L3):
  // Forklift on Aisle 2 blocks 20 slots (L2 of R03+R04), Human on Aisle 3 blocks 40 slots (L2+L3 of R05+R06) = 60 blocked, 100 inspected!
  const data = await downloadJson(page)
  expect(data.result.report.include_level_1).toBe(false)
  expect(data.result.report.requested).toBe(160)
  expect(data.result.report.blocked).toBe(60)
  expect(data.result.report.positions).toBe(100)
  expect(data.result.report.rth_count).toBe(1)
  // Aisle 2 L03 slots (R03-L03-*, R04-L03-*) MUST have been inspected over the forklift!
  const observedLocs = new Set(
    data.result.observations.map((o: { location: string }) => o.location),
  )
  expect(observedLocs.has("R03-L03-B01-S01")).toBe(true)
  expect(observedLocs.has("R04-L03-B05-S02")).toBe(true)
  // Zero slots from Level 1 (omitted), Aisle 3 (human) or Aisle 2 L2 (forklift) were inspected!
  expect(observedLocs.has("R01-L01-B01-S01")).toBe(false)
  expect(observedLocs.has("R03-L02-B01-S01")).toBe(false)
  expect(observedLocs.has("R05-L03-B01-S01")).toBe(false)
  await expect(page.locator(".blockedSummary")).toContainText("(60)")
})

test("live obstacle injection mid-mission reroutes cleanly without breaking playback", async ({
  page,
}) => {
  await openMissionSetup(page)
  await page.getByLabel("Posiciones a inspeccionar").selectOption("rack")
  await page.getByLabel("Rack", { exact: true }).selectOption("R03")
  await button(page, "Iniciar misión").click()
  await page.getByLabel("Velocidad del reloj").selectOption("10")
  await expect(page.locator(".capture")).toBeVisible({ timeout: 15000 })
  await button(page, "Pausar").click()

  // Inject a human obstacle live onto Aisle 2 (where R03 resides)
  await page.getByText("Inyectar obstáculo en vivo").click()
  await page.locator('[data-inject-obstacle="true"]').click()
  await expect(page.locator('[data-obstacle="OBS-01"]')).toBeVisible()

  await button(page, "Ir al final").click()
  await button(page, "Ver reporte").click()
  const data = await downloadJson(page)
  expect(data.result.report.blocked).toBeGreaterThan(0)
  expect(data.result.report.positions + data.result.report.blocked).toBe(20)
})

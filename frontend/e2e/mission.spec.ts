import { test, expect, type Page } from "@playwright/test"
import { readFile } from "node:fs/promises"
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true })
async function example(page: Page, authorizeLevel1 = true) {
  await page.locator("nav").getByLabel("Misiones").click()
  await expect(button(page, "Generar ejemplo")).toBeEnabled()
  await button(page, "Generar ejemplo").click()
  await expect(button(page, "Iniciar misión")).toBeEnabled()
  if (authorizeLevel1) {
    await page.locator('[data-mission-l1="authorize"]').click()
  }
}
async function download(page: Page, name: string) {
  const download = page.waitForEvent("download")
  await button(page, name).click()
  return readFile(await (await download).path(), "utf8")
}
test.beforeEach(async ({ page }) => {
  page.on("pageerror", (e) => {
    throw e
  })
  await page.goto("/")
  await expect(page.locator("canvas")).toBeVisible({ timeout: 15000 })
})

test("a full mission detects six differences and posts only after approval", async ({ page }) => {
  await example(page)
  await page.getByText("Sensor simulado", { exact: true }).click()
  await page.getByLabel("Ilegibles (%)").fill("0")
  await page.getByLabel("Error de lectura (%)").fill("0")
  await page.getByText("Sensor simulado", { exact: true }).click()
  await page.screenshot({ path: "../.tmp/mission-setup.png" })
  await button(page, "Iniciar misión").click()
  await page.getByLabel("Velocidad del reloj").selectOption("30")
  await expect(page.locator(".capture")).toBeVisible({ timeout: 15000 })
  await button(page, "Pausar").click()
  await expect(page.locator("[data-drone]")).toHaveCount(2)
  await page.screenshot({ path: "../.tmp/mission-live.png" })
  await button(page, "Continuar").click()
  await button(page, "Ir al final").click()
  await button(page, "Ver reporte").click()
  await expect(page.getByRole("dialog")).toBeVisible()
  await page.screenshot({ path: "../.tmp/mission-report.png" })
  const data = JSON.parse(await download(page, "JSON"))
  expect(data.result.observations).toHaveLength(240)
  expect(data.result.report.detected).toBe(6)
  expect(data.result.report.accuracy).toBe(1)
  expect(data.result.report.roi_year1).toBeNull()
  expect((await download(page, "CSV")).split("\n")).toHaveLength(241)
  await expect(page.getByRole("button", { name: /Actualizar WMS/ })).toBeDisabled()
  await page.getByLabel(/Seleccionar ajustes/).check()
  page.once("dialog", (d) => d.dismiss())
  await page.getByRole("button", { name: /Actualizar WMS/ }).click()
  await expect(page.getByRole("button", { name: /Actualizar WMS/ })).toBeEnabled()
  page.once("dialog", (d) => d.accept())
  await page.getByRole("button", { name: /Actualizar WMS/ }).click()
  await expect(page.getByRole("status")).toContainText("WMS v1")
  await button(page, "Cerrar reporte").click()
  await button(page, "Inventario").click()
  const stock = JSON.parse(await download(page, "Exportar")).inventory
  expect(stock.physical.revision).toBe(0)
  expect(stock.wms.revision).toBe(1)
  expect(stock.differences).toEqual({})
})
test("manual slot review freezes on unreadable evidence and queues a new capture", async ({
  page,
}) => {
  await example(page)
  await page.getByLabel("Modo de ejecución").selectOption("review")
  await page.getByText("Sensor simulado", { exact: true }).click()
  await page.getByLabel("Ilegibles (%)").fill("100")
  await button(page, "Rack R01").click()
  await expect(page.locator(".targetCount strong")).toHaveText("1")
  await button(page, "Iniciar misión").click()
  await page.getByLabel("Velocidad del reloj").selectOption("120")
  await expect(button(page, "Validar y continuar")).toBeVisible()
  await expect(page.locator(".outcome")).toContainText("Ilegible")
  await page.screenshot({ path: "../.tmp/mission-review.png" })
  await button(page, "Reinspeccionar").click()
  await expect(page.locator(".outcome")).toContainText("Intento 2", { timeout: 10000 })
  await button(page, "Validar y continuar").click()
  await button(page, "Ver reporte").click()
  const data = JSON.parse(await download(page, "JSON"))
  expect(data.result.observations).toHaveLength(2)
  expect(data.result.report.unreadable).toBe(1)
  expect(data.actions.map((a: { action: string }) => a.action)).toEqual([
    "start",
    "reinspect",
    "validate",
  ])
  await expect(page.getByRole("button", { name: /Actualizar WMS/ })).toHaveCount(0)
})
test("debug mode steps one event, changes units, stops and resets", async ({ page }) => {
  await example(page)
  await page.getByLabel("Modo de ejecución").selectOption("debug")
  await page.getByLabel("Posiciones a inspeccionar").selectOption("level")
  await expect(page.locator(".targetCount strong")).toHaveText("80")
  await page.locator(".unitList input").last().uncheck()
  await button(page, "Iniciar misión").click()
  await expect(page.locator(".progressBox")).toContainText("Evento 1 ·")
  await button(page, "Siguiente paso").click()
  await expect(page.locator(".progressBox")).toContainText("Evento 2 ·")
  await page.getByLabel("Idioma").selectOption("en")
  await expect(page.locator(".progressBox")).toContainText("Event 2 ·")
  await button(page, "Next step").click()
  const data = JSON.parse(await download(page, "Export")).mission
  expect(data.result.events).toHaveLength(3)
  expect(data.result.observations).toEqual([])
  expect(data.result.report).toBeUndefined()
  await button(page, "Stop").click()
  await expect(page.locator(".progressBox")).toContainText("Stopped")
  page.once("dialog", (d) => d.accept())
  await button(page, "Reset").click()
  await expect(button(page, "Start mission")).toBeEnabled()
})
test("narrow mission playback and report remain usable", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await example(page)
  await button(page, "Iniciar misión").click()
  await button(page, "Ir al final").click()
  await button(page, "Reporte de misión").click()
  await expect(page.getByRole("dialog")).toBeVisible()
  await expect(page.locator(".missionReport .missionWarning")).toContainText("237/240")
  await page.screenshot({ path: "../.tmp/mission-mobile.png" })
  await button(page, "Reinspeccionar ilegibles (3)").click()
  await button(page, "Ir al final").click()
  await button(page, "Reporte de misión").click()
  const repeat = JSON.parse(await download(page, "JSON"))
  expect(repeat.input.rechecks).toHaveLength(3)
  expect(repeat.result.report.readable).toBe(240)
  expect(repeat.result.observations).toHaveLength(243)
  await button(page, "Cerrar reporte").click()
  await expect(page.locator(".missionStrip")).toContainText("240/240")
})
test("the drone moves between opposite faces and follows a selected upper level", async ({
  page,
}) => {
  await example(page)
  await page.getByLabel("Modo de ejecución").selectOption("review")
  await page.locator(".unitList input").last().uncheck()
  const cell = async (id: string) => {
    const rack = button(page, "Rack " + id)
    const box = (await rack.boundingBox())!
    await rack.click({ position: { x: box.width / 2, y: box.height * 0.45 } })
  }
  await cell("R01")
  await cell("R02")
  await button(page, "Nivel 3").click()
  await cell("R02")
  await button(page, "Iniciar misión").click()
  await page.getByLabel("Velocidad del reloj").selectOption("30")
  const pin = page.locator('[data-drone="D01"]')
  const drone = page.locator('[data-mission-drone="D01"]')
  const validate = button(page, "Validar y continuar")
  for (const [i, key] of ["R01-L01-B03-S01", "R02-L01-B03-S01", "R02-L03-B03-S01"].entries()) {
    const level = i === 2 ? 3 : 1
    await expect(page.locator(".camera code")).toHaveText(key, { timeout: 10000 })
    await expect(validate).toBeVisible()
    await expect(page.locator('[data-scan="' + key + '"]')).toHaveCount(1)
    await expect(button(page, "Nivel " + level)).toHaveAttribute("aria-pressed", "true")
    await expect(drone.locator(".flightLevel")).toHaveText("Nivel " + level)
    await expect(pin).toContainText("N" + level)
    await expect(drone.locator("strong")).toHaveText(i + 1 + " / 3")
    const p = (await pin.boundingBox())!
    const a = (await page.locator(".aisle").first().boundingBox())!
    expect(p.x + p.width / 2).toBeCloseTo(a.x + a.width * (i === 0 ? 0.25 : 0.75), 0)
    if (i === 2) {
      await page.screenshot({ path: "../.tmp/level-review.png" })
      await page.getByLabel("Idioma").selectOption("en")
      await expect(drone.locator(".flightLevel")).toHaveText("Level 3")
      await expect(pin).toContainText("L3")
    } else await validate.click()
  }
})
test("one rack splits into two non-overlapping sets and reports the assignment", async ({
  page,
}) => {
  await example(page)
  await page.getByLabel("Posiciones a inspeccionar").selectOption("rack")
  await button(page, "Iniciar misión").click()
  await expect(page.locator(".miniFleet strong")).toHaveText(["0 / 15", "0 / 15"])
  await button(page, "Ir al final").click()
  await expect(page.locator(".miniFleet strong")).toHaveText(["15 / 15", "15 / 15"])
  await button(page, "Ver reporte").click()
  const data = JSON.parse(await download(page, "JSON"))
  expect(data.result.report.drones.map((d: { assigned: number }) => d.assigned)).toEqual([15, 15])
  expect(new Set(data.result.observations.map((o: { location: string }) => o.location)).size).toBe(
    30,
  )
})
test("rack scope uses the assigned drone price and custom rate for ROI", async ({ page }) => {
  await button(page, "Flota").click()
  await page.getByLabel("Precio opcional").fill("750")
  await example(page)
  await page.locator(".unitList input").last().uncheck()
  await page.getByLabel("Posiciones a inspeccionar").selectOption("rack")
  await page.getByLabel("Rack", { exact: true }).selectOption("R04")
  await page.getByText("Supuestos de costo · USD").click()
  await page.getByLabel("Tarifa / posición").fill("0.12")
  await button(page, "Iniciar misión").click()
  await button(page, "Ir al final").click()
  await button(page, "Ver reporte").click()
  const data = JSON.parse(await download(page, "JSON"))
  expect(data.result.report.positions).toBe(30)
  expect(data.result.report.drones).toHaveLength(1)
  expect(data.result.report.revenue_usd).toBeCloseTo(3.6)
  expect(data.result.report.capex_usd).toBe(750)
  expect(data.result.report.roi_year1).toBeCloseTo(
    (data.result.report.annual_margin_usd - 750) / 750,
  )
  expect(
    data.result.observations.every((o: { location: string }) => o.location.startsWith("R04-")),
  ).toBe(true)
})
test("mission can include gate verification and aisle patrol alongside rack inspection", async ({
  page,
}) => {
  await example(page)
  await page.getByLabel("Posiciones a inspeccionar").selectOption("rack")
  await page.getByLabel("Verificar puertas (recepción y despacho)").check()
  await page.getByLabel("Patrullar pasillos").check()
  await expect(page.locator("[data-gate-target]")).toHaveCount(4)
  await expect(page.locator("[data-patrol]")).toHaveCount(4)
  await button(page, "Iniciar misión").click()
  await button(page, "Ir al final").click()
  await button(page, "Ver reporte").click()
  await expect(page.getByRole("dialog")).toContainText("4 puertas verificadas")
  await expect(page.getByRole("dialog")).toContainText("4 pasillos patrullados")
  const data = JSON.parse(await download(page, "JSON"))
  expect(data.result.report.gate_checks).toBe(4)
  expect(data.result.report.aisle_patrols).toBe(4)
  expect(data.result.task_checks).toHaveLength(8)
})
test("omitting level 1 by default skips picking floor and supports bay-level inspection scope", async ({
  page,
}) => {
  await example(page, false)
  // Default omits Level 1 -> 160 positions across Levels 2 & 3 and picking banner on Level 1.
  await expect(page.locator('[data-mission-l1="omit"]')).toHaveAttribute("aria-pressed", "true")
  await expect(page.locator(".targetCount strong")).toHaveText("160")
  await expect(page.locator("[data-level1-omitted]")).toBeVisible()
  // Bay scope inspects 2 slots per authorized level (4 slots across L02 & L03).
  await page.getByLabel("Posiciones a inspeccionar").selectOption("bay")
  await page.getByLabel("Cuerpo", { exact: true }).selectOption("2")
  await expect(page.locator(".targetCount strong")).toHaveText("4")
  await button(page, "Iniciar misión").click()
  await button(page, "Ir al final").click()
  await button(page, "Ver reporte").click()
  const data = JSON.parse(await download(page, "JSON"))
  expect(data.result.report.include_level_1).toBe(false)
  expect(data.result.report.positions).toBe(4)
  expect(data.result.observations.map((o: { location: string }) => o.location).sort()).toEqual([
    "R01-L02-B02-S01",
    "R01-L02-B02-S02",
    "R01-L03-B02-S01",
    "R01-L03-B02-S02",
  ])
})

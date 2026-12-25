import { test, expect, type Page } from "@playwright/test"
import { readFile } from "node:fs/promises"

function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true })
}
async function exported(page: Page) {
  const download = page.waitForEvent("download")
  await button(page, "Exportar").click()
  return JSON.parse(await readFile(await (await download).path(), "utf8"))
}

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (error) => {
    throw error
  })
  await page.goto("/")
  await expect(page.locator("canvas")).toBeVisible({ timeout: 15000 })
  await button(page, "Inventario").click()
})

test("repeat a seed, inspect labels and compare both layers", async ({ page }) => {
  await page.locator("#seed").fill("314")
  await button(page, "Randomize").click()
  await expect(page.locator(".stockCounts")).toContainText("180")
  await expect(page.locator(".diffList h3 b")).toHaveText("6")
  await expect(page.locator("canvas")).toBeVisible()
  await page.screenshot({ path: "../.tmp/inventory.png", animations: "disabled" })
  const first = (await exported(page)).inventory
  expect(Object.keys(first.physical.slots)).toHaveLength(180)
  expect(Object.keys(first.differences)).toHaveLength(6)
  const id = Object.keys(first.differences).find((key) => first.physical.slots[key])!
  await page.locator(".diffList button").filter({ hasText: id }).click()
  await expect(page.locator(".stockLabel code")).toHaveText(first.physical.slots[id].barcode)
  await expect(page.locator(".coords")).toBeVisible()
  await expect(page.locator(".stockDetails .record")).toHaveCount(2)
  const dimensions = page.locator(".stockDetails dd")
  const cubicMetres = parseFloat(await dimensions.last().innerText())
  await page.getByLabel("Idioma").selectOption("en")
  await expect(dimensions.first()).toContainText(" ft")
  await expect(dimensions.last()).toContainText(" ft³")
  expect(parseFloat(await dimensions.last().innerText())).toBeCloseTo(cubicMetres / 0.3048 ** 3, 2)
  await page.getByLabel("Language").selectOption("es")
  await expect(dimensions.last()).toContainText(" m³")
  expect((await exported(page)).inventory).toEqual(first)
  await expect(page.locator("canvas")).toBeVisible()
  await page.screenshot({ path: "../.tmp/inventory-slot.png", animations: "disabled" })
  await button(page, "WMS").click()
  await expect(page.locator(".record.active")).toContainText("WMS")
  await button(page, "Randomize").click()
  page.once("dialog", (d) => d.accept())
  await button(page, "Randomize").click()
  await expect(page.locator(".stockRate")).toBeVisible()
  expect((await exported(page)).inventory).toEqual(first)
  await page.getByLabel("Idioma").selectOption("en")
  await button(page, "Receive").click()
  await expect(page.getByText("Also post to WMS")).toBeVisible()
})

test("receive, put away, transfer and ship with explicit digital posting", async ({ page }) => {
  await button(page, "Empezar sin mercancía").click()
  const move = async (label: string, source: string, destination: string) => {
    await button(page, label).click()
    if (source) await page.getByLabel("Origen", { exact: true }).selectOption(source)
    if (!source) await page.getByLabel("Empaques", { exact: true }).fill("3")
    await page.getByLabel("Destino", { exact: true }).selectOption(destination)
    const approved = page.getByRole("checkbox")
    await expect(approved).not.toBeChecked()
    await approved.check()
    await button(page, "Confirmar").click()
    await expect(page.locator(".commands")).toBeVisible()
    await expect(page.locator(".diffList h3 b")).toHaveText("0")
  }
  await move("Recibir", "", "IN02")
  await expect(page.locator(".staged")).toContainText("IN02")
  await move("Almacenar", "IN02", "R01-L02-B01-S02")
  await expect(page.locator(".inspector>code")).toHaveText("R01-L02-B01-S02")
  await move("Trasladar", "R01-L02-B01-S02", "R04-L03-B05-S02")
  await expect(page.locator(".inspector>code")).toHaveText("R04-L03-B05-S02")
  await move("Despachar", "R04-L03-B05-S02", "OUT01")
  const result = (await exported(page)).inventory
  expect(result.physical.slots).toEqual({})
  expect(result.wms.slots).toEqual({})
  expect(result.wms.revision).toBe(4)
  expect(result.events.map((e: { time_s: number }) => e.time_s)).toEqual([60, 120, 180, 240])
  expect(result.events[0].item).toEqual(result.events[3].item)
  await page.screenshot({ path: "../.tmp/operations.png", animations: "disabled" })
})

test("physical-only moves preserve WMS, reject conflicts and protect inventory on regeneration", async ({
  page,
}) => {
  await button(page, "Empezar sin mercancía").click()
  await button(page, "Recibir").click()
  await button(page, "Confirmar").click()
  await expect(page.locator(".diffList h3 b")).toHaveText("1")
  await button(page, "Almacenar").click()
  await page.getByRole("checkbox").check()
  await expect(page.getByRole("alert")).toContainText("WMS")
  await expect(button(page, "Confirmar")).toBeDisabled()
  await page.getByRole("checkbox").uncheck()
  await button(page, "Confirmar").click()
  await expect(page.locator(".stockLog h3 b")).toHaveText("2")
  const first = await exported(page)
  expect(first.inventory.wms.revision).toBe(0)
  await button(page, "Plano").click()
  await button(page, "Rack R01").focus()
  await page.keyboard.press("ArrowDown")
  await expect(button(page, "Deshacer")).toBeEnabled()
  expect((await exported(page)).inventory).toEqual(first.inventory)
  page.once("dialog", (d) => d.dismiss())
  await button(page, "Generar bodega").click()
  expect((await exported(page)).inventory).toEqual(first.inventory)
  page.once("dialog", (d) => d.accept())
  await button(page, "Generar bodega").click()
  expect((await exported(page)).inventory).toBeUndefined()
})
test("inventory controls on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await button(page, "Inventario").click()
  await button(page, "Randomize").click()
  await expect(page.locator(".stockBody")).toBeHidden()
  await expect(page.locator(".toggle")).toHaveText("Inventario")
  await page.locator(".toggle").click()
  await page.locator(".diffList button").first().click()
  await expect(page.locator(".record.active")).toBeVisible()
  await expect(page.locator(".inspector")).toBeInViewport()
  await page.screenshot({ path: "../.tmp/inventory-mobile.png", animations: "disabled" })
})

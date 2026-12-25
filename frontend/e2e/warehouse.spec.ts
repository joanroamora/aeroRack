import { test, expect } from "@playwright/test"
import { readFile } from "node:fs/promises"

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (e) => {
    throw e
  })
  await page.goto("/")
  await expect(page.locator("canvas")).toBeVisible({ timeout: 15000 })
  await expect(page.locator("footer")).toContainText("240")
})

test("each level has a matching rack palette, picker and elevation", async ({ page }) => {
  await page.getByRole("button", { name: "Rack R01" }).click()
  const racks = new Set<string>()
  const accents = new Set<string>()
  for (const level of [1, 2, 3]) {
    const picker = page.getByRole("button", { name: "Nivel " + level })
    await picker.click()
    await expect(picker).toHaveAttribute("aria-pressed", "true")
    await expect(page.locator(".elevation .current strong")).toHaveText(String(level))
    const accent = await page
      .locator(".elevation .current strong")
      .evaluate((el) => getComputedStyle(el).backgroundColor)
    await expect(picker).toHaveCSS("background-color", accent)
    accents.add(accent)
    const legend = await page
      .locator(".legend .racks")
      .evaluate((el) => getComputedStyle(el).backgroundColor)
    // Empty floors share the same geometry. Only the rack paint should change.
    await expect
      .poll(async () =>
        page.locator(".art canvas").evaluate((el, color) => {
          const canvas = el as HTMLCanvasElement
          const ctx = canvas.getContext("2d")!
          const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
          const [r, g, b] = color.match(/\d+/g)!.map(Number)
          for (let i = 0; i < data.length; i += 4) {
            if (
              Math.abs(data[i] - r) <= 1 &&
              Math.abs(data[i + 1] - g) <= 1 &&
              Math.abs(data[i + 2] - b) <= 1
            )
              return true
          }
          return false
        }, legend),
      )
      .toBe(true)
    racks.add(legend)
    await page.screenshot({ path: "../.tmp/level-" + level + ".png", animations: "disabled" })
  }
  expect(accents.size).toBe(3)
  expect(racks.size).toBe(3)
})

test("inspect and regenerate with four levels", async ({ page }) => {
  await page.screenshot({ path: "../.tmp/example.png" })
  await page.locator("#levels").fill("4")
  await page.getByText("Generar bodega").click()
  await expect(page.locator("footer")).toContainText("320")
  await page.getByRole("button", { name: "Nivel 4" }).click()
  await page.getByRole("button", { name: "Rack R01" }).click()
  await expect(page.locator(".inspector")).toContainText("5.4 m")
  await expect(page.locator(".inspector")).toContainText("5 cuerpos")
  await page.getByRole("button", { name: "R01-L03-B04-S01" }).click()
  await expect(page.locator("code")).toHaveText("R01-L03-B04-S01")
  await expect(page.locator(".slotHierarchy")).toContainText("Cuerpo 04 · Slot 1")
  await expect(page.getByRole("button", { name: "Nivel 3" })).toHaveAttribute(
    "aria-pressed",
    "true",
  )
  await page.screenshot({ path: "../.tmp/elevation.png", animations: "disabled" })
  await page.getByLabel("Idioma").selectOption("en")
  await expect(page.getByText("Generate warehouse")).toBeVisible()
  await expect(page.locator("code")).toHaveText("R01-L03-B04-S01")
  await expect(page.locator(".slotHierarchy")).toContainText("Bay 04 · Slot 1")
  await page.getByText("Country / Units").click()
  await expect(page.getByLabel("Country", { exact: true })).toHaveValue("US")
  await expect(page.getByLabel("Units", { exact: true })).toHaveValue("ft")
  await expect(page.locator(".measure.horizontal")).toHaveText("98.425 ft")
  await expect(page.locator(".coords")).toContainText("11.811 ft")
  await expect(page.locator("footer")).toContainText("6458.3 ft²")
  await expect(page.locator("#width")).toHaveValue("98.425")
  await page.getByText("Horizontal", { exact: true }).click()
  await page.getByText("Generate warehouse").click()
  await expect(page.getByRole("alert")).toContainText("Insufficient space")
  await page.getByText("Fit dimensions").click()
  await expect(page.getByRole("alert")).toHaveCount(0)
  await expect(page.locator("canvas")).toBeVisible()
  await page.screenshot({ path: "../.tmp/english.png" })
  const down = page.waitForEvent("download")
  await page.getByRole("button", { name: "Export", exact: true }).click()
  const json = JSON.parse(await readFile(await (await down).path(), "utf8"))
  expect(json.config.orientation).toBe("horizontal")
  expect(json.config.depth).toBe(24)
  expect(json.positions).toBe(320)
  expect(json.config.width).toBe(30)
  expect(json.unit).toBe("ft")
  expect(json.geometryUnit).toBe("m")
  await page.getByLabel("Language").selectOption("es")
  await expect(page.getByLabel("País", { exact: true })).toHaveValue("CO")
  await expect(page.getByLabel("Unidades", { exact: true })).toHaveValue("m")
  await expect(page.locator("#width")).toHaveValue("30")
  await expect(page.locator(".measure.vertical")).toHaveText("24 m")
})

test("drag, undo, redo and reject an invalid move", async ({ page }) => {
  const rack = page.getByRole("button", { name: "Rack R01" })
  const b = (await rack.boundingBox())!
  const move = async (dx: number, dy: number) => {
    const pos = (await rack.boundingBox())!
    const x = pos.x + pos.width / 2,
      y = pos.y + pos.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + dx, y + dy, { steps: 6 })
    await page.mouse.up()
  }
  await move(0, 18)
  await expect.poll(async () => (await rack.boundingBox())!.y).toBeGreaterThan(b.y + 12)
  await page.getByLabel("Deshacer").click()
  await expect.poll(async () => (await rack.boundingBox())!.y).toBeCloseTo(b.y, 1)
  await page.getByLabel("Rehacer").click()
  await expect.poll(async () => (await rack.boundingBox())!.y).toBeGreaterThan(b.y + 12)
  await move(65, 0)
  await expect(page.getByRole("alert")).toContainText("Movimiento rechazado")
  expect((await rack.boundingBox())!.x).toBeCloseTo(b.x, 1)
  await page.getByLabel("Acercar").click()
  await expect(page.locator(".zoom")).toContainText("120%")
  await page.getByLabel("Ajustar al plano").click()
  await expect(page.locator(".zoom")).toContainText("100%")
})
test("mobile controls keep the current plan when input is invalid", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: "../.tmp/mobile.png" })
  await page.locator(".toggle").click()
  await page.locator("#width").fill("3")
  await page.getByText("Generar bodega").click()
  await expect(page.getByRole("alert")).toContainText("Espacio insuficiente")
  await page.getByText("Ajustar dimensiones").click()
  await expect(page.getByRole("alert")).toHaveCount(0)
  await expect(page.locator("footer")).toContainText("240")
  await expect(page.locator(".measure.horizontal")).toHaveText("24 m")
})

test("customize rack count, pallet pitch and service areas, then reset", async ({ page }) => {
  await page.locator("#racks").fill("6")
  await page.locator("#aisles").fill("3")
  await page.locator("#bays").fill("4")
  await page.getByText("Estibas y alturas").click()
  await page.locator("#pallet_width").fill("1.1")
  await page.locator("#level_pitch").fill("2")
  await page.getByText("Puertas y equipos").click()
  await page.locator("#receiving").fill("1")
  await page.locator("#dispatch").fill("3")
  await page.locator("#chargers").fill("2")
  await page.locator("#capacity").fill("4")
  await page.getByText("Generar bodega").click()
  await expect(page.locator(".rack")).toHaveCount(6)
  await expect(page.locator("footer")).toContainText("144")
  await expect(page.locator(".gate")).toHaveCount(6)
  await page.getByRole("button", { name: "Nivel 3" }).click()
  await page.getByRole("button", { name: "Rack R02" }).focus()
  await page.keyboard.press("Enter")
  await expect(page.locator(".inspector")).toContainText("4 m")
  await page.keyboard.press("ArrowUp")
  await expect(page.getByLabel("Deshacer")).toBeEnabled()
  page.once("dialog", (dialog) => dialog.accept())
  await page.getByLabel("Restablecer valores").click()
  await expect(page.locator("footer")).toContainText("240")
  await expect(page.getByLabel("Deshacer")).toBeDisabled()
})

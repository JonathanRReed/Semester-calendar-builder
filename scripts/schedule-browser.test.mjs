// Run against a local build with Playwright available to Node.
// SCHEDULE_URL=http://127.0.0.1:3000 node --test scripts/schedule-browser.test.mjs
import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { after, before, test } from "node:test"

const { chromium } = createRequire(import.meta.url)("playwright")
const url = new URL(process.env.SCHEDULE_URL ?? "http://127.0.0.1:3000")
assert.ok(["127.0.0.1", "localhost"].includes(url.hostname))

let browser
before(async () => { browser = await chromium.launch() })
after(async () => { await browser?.close() })

async function tab(context) {
  const page = await context.newPage()
  await page.goto(url.href)
  await page.getByRole("button", { name: "Add event", exact: true }).first().waitFor()
  return page
}

async function add(page, title, day) {
  await page.getByRole("button", { name: "Add event", exact: true }).first().click()
  const dialog = page.getByRole("dialog")
  await dialog.getByLabel("Title", { exact: true }).fill(title)
  await dialog.getByRole("button", { name: day, exact: true }).click()
  await dialog.getByLabel("Start time").fill("09:00")
  await dialog.getByLabel("End time").fill("10:00")
  await dialog.getByRole("button", { name: "Add event", exact: true }).click()
  await page.waitForFunction(name => JSON.parse(localStorage.getItem("schedule-data") || "{}")
    .courses?.some(course => course.title === name), title)
}

function card(page, title) {
  return page.locator("[data-event-day]:visible").filter({ hasText: title }).first()
}

function titles(page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem("schedule-data")).courses.map(course => course.title))
}

test("undo cannot restore a snapshot from before another tab's save", async t => {
  const context = await browser.newContext()
  t.after(() => context.close())
  const first = await tab(context)
  const second = await tab(context)
  await add(first, "Biology", "Mon")
  await card(second, "Biology").waitFor()
  await add(second, "Chemistry", "Tue")
  await card(first, "Chemistry").waitFor()
  await first.keyboard.press("Control+z")
  await first.waitForTimeout(650)
  assert.deepEqual(await titles(first), ["Biology", "Chemistry"])
  await add(first, "French", "Wed")
  await first.getByRole("button", { name: "Undo last change" }).click()
  await card(first, "French").waitFor({ state: "hidden" })
  assert.deepEqual(await titles(first), ["Biology", "Chemistry"])
})

test("an immediate reload keeps the edited title", async t => {
  const context = await browser.newContext()
  t.after(() => context.close())
  const page = await tab(context)
  await add(page, "French", "Mon")
  await card(page, "French").click()
  await page.waitForFunction(() => document.querySelector("#title")?.value === "French")
  await page.getByLabel("Title", { exact: true }).fill("Italian")
  assert.equal(await page.locator("#title").inputValue(), "Italian")
  await page.getByRole("button", { name: "Save", exact: true }).click()
  await page.reload()
  assert.deepEqual(await titles(page), ["Italian"])
})

// Renders scripts/social-card/card.html to public/og/semester-calendar-card.png (1200 x 630).
// Needs Playwright with Chromium, which this repo does not install. Run it from a folder
// where `playwright` is installed:  node /path/to/repo/scripts/render-social-card.mjs
import { createRequire } from "node:module"
import { fileURLToPath, pathToFileURL } from "node:url"
import path from "node:path"

const require = createRequire(path.join(process.cwd(), "noop.js"))
const { chromium } = require("playwright")

const here = path.dirname(fileURLToPath(import.meta.url))
const html = path.join(here, "social-card", "card.html")
const out = path.join(here, "..", "public", "og", "semester-calendar-card.png")

const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 })
  await page.goto(pathToFileURL(html).href)
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: out, clip: { x: 0, y: 0, width: 1200, height: 630 } })
  console.log(`wrote ${out}`)
} finally {
  await browser.close()
}

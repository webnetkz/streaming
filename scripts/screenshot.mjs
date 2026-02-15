import { chromium } from "playwright";

const base = process.env.BASE_URL || "http://localhost:3000";
const outDir = process.env.OUT_DIR || "./screenshots";

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });

await page.goto(base, { waitUntil: "networkidle" });
await page.waitForTimeout(1000);
await page.screenshot({ path: `${outDir}/home-desktop.png`, fullPage: true });

await page.setViewportSize({ width: 430, height: 900 });
await page.waitForTimeout(500);
await page.screenshot({ path: `${outDir}/home-mobile.png`, fullPage: true });

await browser.close();

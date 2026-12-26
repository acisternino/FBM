import { existsSync } from "node:fs";
import { createServer } from "vite";
import { chromium } from "@playwright/test";

const port = 4175;
const systemChromium = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ??
  (existsSync("/usr/bin/chromium-browser") ? "/usr/bin/chromium-browser" : undefined);

const server = await createServer({
  root: process.cwd(),
  server: { host: "127.0.0.1", port, strictPort: true },
  logLevel: "silent",
});
await server.listen();

const browser = await chromium.launch({
  executablePath: systemChromium,
  headless: true,
  args: [
    "--disable-dev-shm-usage",
    "--enable-precise-memory-info",
    "--js-flags=--expose-gc",
  ],
});

try {
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${port}/bench.html`);
  await page.waitForFunction(() => Boolean(window.__M3_BENCHMARK__), null, {
    timeout: 120000,
  });
  const result = await page.evaluate(() => window.__M3_BENCHMARK__);
  console.log(JSON.stringify(result, null, 2));
} finally {
  await browser.close();
  await server.close();
}

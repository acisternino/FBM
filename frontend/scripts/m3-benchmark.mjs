import { existsSync } from "node:fs";
import { createServer } from "vite";
import { chromium } from "@playwright/test";

const port = 4175;
const SAMPLES = 3;
const systemChromium =
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ??
  (existsSync("/usr/bin/chromium-browser") ? "/usr/bin/chromium-browser" : undefined);

function assertSample(result, virtualization) {
  if (!result || result.error) {
    throw new Error(`benchmark error: ${JSON.stringify(result)}`);
  }
  if (result.nodeCount !== 20000) throw new Error(`nodeCount=${result.nodeCount}`);
  if (result.visibleRowsPerPane !== 19999) {
    throw new Error(`visibleRowsPerPane=${result.visibleRowsPerPane}`);
  }
  if (result.historyEntries !== 100) throw new Error(`historyEntries=${result.historyEntries}`);
  if (result.selectedRows !== 1) throw new Error(`selectedRows=${result.selectedRows}`);
  if (!result.memoryApiAvailable) throw new Error("performance.memory unavailable");
  if (!result.gcAvailable) throw new Error("gc unavailable");
  const expectedDomRows = virtualization ? null : 39998;
  if (virtualization) {
    if (!(result.domRowCount > 0 && result.domRowCount < 500)) {
      throw new Error(`virtualized domRowCount out of range: ${result.domRowCount}`);
    }
  } else if (result.domRowCount !== expectedDomRows) {
    throw new Error(`non-virtualized domRowCount=${result.domRowCount}, want ${expectedDomRows}`);
  }
  for (const key of ["initialRenderMs", "selectionUpdateMs", "historyHeapDeltaMB"]) {
    if (typeof result[key] !== "number" || !Number.isFinite(result[key])) {
      throw new Error(`missing numeric metric ${key}`);
    }
  }
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function summarize(samples) {
  const keys = [
    "initialRenderMs",
    "selectionUpdateMs",
    "domRowCount",
    "renderHeapDeltaMB",
    "historyHeapDeltaMB",
  ];
  const result = {};
  for (const key of keys) {
    result[key] = median(samples.map((sample) => sample[key]));
  }
  return result;
}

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
  const onSamples = [];
  const offSamples = [];
  for (let i = 0; i < SAMPLES; i += 1) {
    for (const virtualization of [true, false]) {
      const page = await browser.newPage();
      page.on("pageerror", (error) => {
        console.error("pageerror:", error.message);
      });
      await page.goto(
        `http://127.0.0.1:${port}/bench.html?virtualization=${virtualization ? "on" : "off"}`,
      );
      await page.waitForFunction(() => Boolean(window.__M3_BENCHMARK__), null, {
        timeout: 120000,
      });
      const result = await page.evaluate(() => window.__M3_BENCHMARK__);
      assertSample(result, virtualization);
      (virtualization ? onSamples : offSamples).push(result);
      await page.close();
    }
  }
  console.log(
    JSON.stringify(
      {
        samplesPerMode: SAMPLES,
        environment: {
          userAgent: onSamples[0].userAgent,
          node: process.version,
        },
        virtualized: {
          samples: onSamples,
          median: summarize(onSamples),
        },
        nonVirtualized: {
          samples: offSamples,
          median: summarize(offSamples),
        },
      },
      null,
      2,
    ),
  );
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await browser.close();
  await server.close();
}

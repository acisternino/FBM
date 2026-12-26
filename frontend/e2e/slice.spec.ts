import { expect, test } from "@playwright/test";
import {
  MINIMAL_PLACES_BACKUP,
  MINIMAL_PLACES_NODE_COUNT,
} from "../src/schema/places/fixtures/minimal";

test("vertical slice opens the fake document and writes a 2-space indented copy", async ({ page }) => {
  const requestedUrls: string[] = [];
  page.on("request", (request) => requestedUrls.push(request.url()));

  await page.goto("/");
  await expect(page.getByTestId("empty-hint")).toBeVisible();
  await expect(page.getByTestId("save-copy-button")).toBeDisabled();

  await page.getByTestId("open-button").click();
  await expect(page.getByTestId("node-count")).toHaveText(String(MINIMAL_PLACES_NODE_COUNT));
  await expect(page.getByTestId("file-path")).toHaveText("/virtual/bookmarks-2026-12-26.json");
  await expect(page.getByTestId("file-sha256")).toHaveText(/^[0-9a-f]{64}$/);
  await expect(page.getByTestId("save-copy-button")).toBeEnabled();

  await page.getByTestId("save-copy-button").click();
  await expect(page.getByTestId("saved-path")).toContainText("/virtual/bookmarks-copy.json");

  const saved = await page.evaluate(() => window.__FBM_FAKE__?.saved ?? []);
  expect(saved).toHaveLength(1);
  const expected = JSON.stringify(MINIMAL_PLACES_BACKUP, null, 2) + "\n";
  expect(saved[0].content).toBe(expected);
  expect(saved[0].content.endsWith("\n")).toBe(true);
  expect(JSON.parse(saved[0].content)).toEqual(MINIMAL_PLACES_BACKUP);

  // The browser slice runs entirely against the fake provider; no backend or
  // remote network requests are made (only the local Vite dev assets).
  for (const url of requestedUrls) {
    expect(url.startsWith("http://127.0.0.1:4173/")).toBe(true);
  }
});

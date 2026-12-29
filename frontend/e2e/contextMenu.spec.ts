import { expect, test, type Page } from "@playwright/test";
import { createRichPlacesDoc } from "../src/schema/places/fixtures/builders";

const MENU = "menu________";
const AAAA = "aaaaaaaaaaaa";
const SEP = "ssssssssssss";
const BBBB = "bbbbbbbbbbbb";
const DDDD = "dddddddddddd";

async function openApp(page: Page) {
  await page.addInitScript((content: string) => {
    window.__FBM_FAKE_SAMPLE__ = content;
  }, JSON.stringify(createRichPlacesDoc()));
  await page.goto("/");
  await page.getByTestId("toolbar-open").click();
  await expect(page.getByTestId("status-message")).toContainText("Opened");
}

async function expand(page: Page, pane: "left" | "right", rowId: string) {
  await page.getByTestId(`tree-row-${pane}-${rowId}`).getByRole("button").click();
}

async function rowIds(page: Page, pane: "left" | "right") {
  return page.locator(`[data-testid^="tree-row-${pane}-"]`).evaluateAll((rows) =>
    rows.map((row) => row.getAttribute("data-row-id")),
  );
}

function findNode(object: unknown, guid: string): Record<string, unknown> | undefined {
  if (!object || typeof object !== "object") return undefined;
  const record = object as Record<string, unknown>;
  if (record.guid === guid) return record;
  if (Array.isArray(record.children)) {
    for (const child of record.children) {
      const found = findNode(child, guid);
      if (found) return found;
    }
  }
  return undefined;
}

test("Open in Firefox uses the fake native boundary and place: stays disabled", async ({ page }) => {
  await openApp(page);
  await expand(page, "left", MENU);
  await page.getByTestId(`tree-row-left-${AAAA}`).click({ button: "right" });
  await expect(page.getByTestId("context-menu-open")).toBeFocused();
  await page.getByTestId("context-menu-open").click();
  await expect(page.getByTestId("status-message")).toHaveText('Firefox launch requested for "Zebra"');
  expect(await page.evaluate(() => window.__FBM_FAKE__?.firefoxOpened)).toEqual([
    "https://example.com/zebra",
  ]);
  await expect(page.getByTestId("dirty-marker")).toHaveCount(0);

  await page.getByTestId(`tree-row-left-${BBBB}`).click({ button: "right" });
  const placeOpen = page.getByTestId("context-menu-open");
  await expect(placeOpen).toBeDisabled();
  const reasonId = await placeOpen.getAttribute("aria-describedby");
  expect(reasonId).toBeTruthy();
  await expect(page.locator(`#${reasonId}`)).toContainText("smart queries are not supported");
  await expect(page.getByTestId("context-menu-add-separator")).toBeEnabled();
  await page.keyboard.press("Escape");

  await page.evaluate(() => window.__FBM_FAKE__?.failNextFirefoxOpen?.());
  await page.getByTestId(`tree-row-left-${AAAA}`).click({ button: "right" });
  await page.getByTestId("context-menu-open").click();
  await expect(page.getByTestId("status-message")).toContainText("simulated Firefox launch failure");
  expect(await page.evaluate(() => window.__FBM_FAKE__?.firefoxOpened)).toEqual([
    "https://example.com/zebra",
  ]);
  await expect(page.getByTestId("dirty-marker")).toHaveCount(0);
});

test("Add separator below supports dual-pane undo/redo and exact saved JSON", async ({ page }) => {
  await openApp(page);
  await expand(page, "left", MENU);
  await expand(page, "right", MENU);
  await page.getByTestId(`tree-row-right-${DDDD}`).click();
  await expect(page.getByTestId("pane-right")).toHaveAttribute("data-active", "true");
  await page.getByTestId(`tree-row-left-${AAAA}`).click({ button: "right" });
  await page.getByTestId("context-menu-add-separator").click();

  const rows = await rowIds(page, "left");
  const createdId = rows[2];
  expect(createdId).toBeTruthy();
  expect(rows.slice(1, 5)).toEqual([AAAA, createdId, SEP, BBBB]);
  await expect(page.getByTestId(`tree-row-left-${createdId}`)).toHaveAttribute(
    "data-selected",
    "true",
  );
  await expect(page.getByTestId("pane-left")).toHaveAttribute("data-active", "true");
  await expect(page.getByTestId("status-message")).toContainText('Added separator below "Zebra"');
  await expect(page.getByTestId("dirty-marker")).toBeVisible();

  await page.keyboard.press("Control+z");
  await expect(page.getByTestId(`tree-row-left-${createdId}`)).toHaveCount(0);
  await expect(page.getByTestId("pane-right")).toHaveAttribute("data-active", "true");
  await expect(page.getByTestId("dirty-marker")).toHaveCount(0);
  await page.keyboard.press("Control+Shift+z");
  await expect(page.getByTestId(`tree-row-left-${createdId}`)).toHaveAttribute(
    "data-selected",
    "true",
  );
  await expect(page.getByTestId("pane-left")).toHaveAttribute("data-active", "true");
  await expect(page.getByTestId("dirty-marker")).toBeVisible();

  await page.getByTestId("toolbar-save").click();
  await expect(page.getByTestId("status-message")).toContainText("Saved");
  const content = await page.evaluate(() => {
    const saved = window.__FBM_FAKE__?.saved ?? [];
    return saved[saved.length - 1]?.content ?? "";
  });
  const saved = JSON.parse(content);
  const menu = findNode(saved, MENU)!;
  const children = menu.children as Record<string, unknown>[];
  expect(children.map((child) => child.guid)).toEqual([AAAA, createdId, SEP, BBBB, "ffffffffffff", DDDD]);
  expect(children.map((child) => child.index)).toEqual([0, 1, 2, 3, 4, 5]);
  expect(children[1]).toMatchObject({
    guid: createdId,
    title: "",
    typeCode: 3,
    type: "text/x-moz-place-separator",
  });
});

test("separator keyboard insertion, originating-pane cancel, and resize invalidation", async ({ page }) => {
  await openApp(page);
  await expand(page, "left", MENU);
  await expand(page, "right", MENU);
  await page.getByTestId(`tree-row-right-${DDDD}`).click();
  await page.getByTestId(`tree-row-left-${AAAA}`).click({ button: "right" });
  await expect(page.getByTestId("pane-right")).toHaveAttribute("data-active", "true");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("pane-left")).toHaveAttribute("data-active", "true");

  await page.getByTestId(`tree-row-left-${SEP}`).click({ button: "right" });
  await expect(page.getByTestId("context-menu-open")).toBeDisabled();
  await expect(page.getByTestId("context-menu-add-separator")).toBeFocused();
  await page.keyboard.press("Enter");
  const rows = await rowIds(page, "left");
  expect(rows.slice(1, 5)).toEqual([AAAA, SEP, rows[3], BBBB]);
  expect(rows[3]).not.toBe(SEP);

  await page.getByTestId(`tree-row-left-${AAAA}`).click({ button: "right" });
  await expect(page.getByTestId("context-menu")).toBeVisible();
  await page.setViewportSize({ width: 1200, height: 800 });
  await expect(page.getByTestId("context-menu")).toHaveCount(0);
});

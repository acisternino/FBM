import { expect, test, type Page } from "@playwright/test";
import { createRichPlacesDoc } from "../src/schema/places/fixtures/builders";

const MENU = "menu________";
const AAAA = "aaaaaaaaaaaa";
const SEP = "ssssssssssss";
const BBBB = "bbbbbbbbbbbb";
const DDDD = "dddddddddddd";
const FFFF = "ffffffffffff";
const UNFILED = "unfiled_____";

async function rowIds(page: Page, pane: "left" | "right") {
  return page.locator(`[data-testid^="tree-row-${pane}-"]`).evaluateAll((rows) =>
    rows.map((row) => row.getAttribute("data-row-id")),
  );
}

async function expand(page: Page, pane: "left" | "right", rowId: string) {
  await page
    .getByTestId(`tree-row-${pane}-${rowId}`)
    .getByRole("button")
    .click();
}

test("folder context menu sorts separator-delimited sections with undo/redo and keyboard access", async ({
  page,
}) => {
  await page.addInitScript((content: string) => {
    (window as unknown as { __FBM_FAKE_SAMPLE__?: string }).__FBM_FAKE_SAMPLE__ = content;
  }, JSON.stringify(createRichPlacesDoc()));

  await page.goto("/");
  await page.getByTestId("toolbar-open").click();
  await expect(page.getByTestId("status-message")).toContainText("Opened");
  await expand(page, "left", MENU);
  await expand(page, "right", MENU);

  const originalOrder = [MENU, AAAA, SEP, BBBB, FFFF, DDDD, "toolbar_____", UNFILED, "mobile______"];
  const sortedOrder = [MENU, AAAA, SEP, FFFF, DDDD, BBBB, "toolbar_____", UNFILED, "mobile______"];
  expect(await rowIds(page, "left")).toEqual(originalOrder);
  expect(await rowIds(page, "right")).toEqual(originalOrder);

  // Selections in both panes, active pane on the right.
  await page.getByTestId(`tree-row-left-${BBBB}`).click();
  await page.getByTestId(`tree-row-right-${DDDD}`).click();
  await expect(page.getByTestId("status-selection")).toContainText("Right: 1 selected");
  await expect(page.getByTestId("pane-right")).toHaveAttribute("data-active", "true");

  // Right-click the left Bookmarks Menu row: targets clicked folder, highlights
  // without changing selection, and leaves both panes' selections/cursors alone.
  await page.getByTestId(`tree-row-left-${MENU}`).click({ button: "right" });
  await expect(page.getByTestId("context-menu")).toBeVisible();
  await expect(page.getByTestId("context-menu-new-folder")).toBeEnabled();
  await expect(page.getByTestId("context-menu-sort")).toBeEnabled();
  await expect(page.getByTestId("context-menu-new-folder")).toBeFocused();
  await expect(page.getByTestId(`tree-row-left-${MENU}`)).toHaveAttribute(
    "data-context-target",
    "true",
  );
  await expect(page.getByTestId(`tree-row-left-${MENU}`)).not.toHaveAttribute(
    "data-selected",
    "true",
  );
  await expect(page.getByTestId(`tree-row-left-${BBBB}`)).toHaveAttribute(
    "data-selected",
    "true",
  );
  await expect(page.getByTestId(`tree-row-right-${DDDD}`)).toHaveAttribute(
    "data-selected",
    "true",
  );
  await expect(page.getByTestId("status-selection")).toContainText("Right: 1 selected");

  await page.getByTestId("context-menu-sort").click();
  await expect(page.getByTestId("context-menu")).toHaveCount(0);
  await expect(page.getByTestId("status-message")).toHaveText(
    "Sorted 'Bookmarks Menu' — 4 items in 2 sections",
  );
  await expect(page.getByTestId("dirty-marker")).toBeVisible();
  expect(await rowIds(page, "left")).toEqual(sortedOrder);
  expect(await rowIds(page, "right")).toEqual(sortedOrder);
  // Separator stays fixed at index 2 and no item crossed it (Zebra stayed before).
  expect((await rowIds(page, "left"))[2]).toBe(SEP);
  expect((await rowIds(page, "left"))[1]).toBe(AAAA);
  // Within the second section the folder (File 2) moved to the top, ahead of
  // the alphabetically earlier bookmark titles alpha / File 10.
  expect((await rowIds(page, "left"))[3]).toBe(FFFF);
  expect((await rowIds(page, "left"))[4]).toBe(DDDD);
  expect((await rowIds(page, "left"))[5]).toBe(BBBB);
  // Selection/cursor stayed attached to the same guids in both panes.
  await expect(page.getByTestId(`tree-row-left-${BBBB}`)).toHaveAttribute(
    "data-selected",
    "true",
  );
  await expect(page.getByTestId(`tree-row-left-${BBBB}`)).toHaveAttribute(
    "data-cursor",
    "true",
  );
  await expect(page.getByTestId(`tree-row-right-${DDDD}`)).toHaveAttribute(
    "data-selected",
    "true",
  );
  await expect(page.getByTestId(`tree-row-right-${DDDD}`)).toHaveAttribute(
    "data-cursor",
    "true",
  );
  await expect(page.getByTestId("pane-left")).toHaveAttribute("data-active", "true");

  await page.keyboard.press("Control+z");
  await expect(page.getByTestId("status-message")).toHaveText("Undo: Sort");
  await expect(page.getByTestId("dirty-marker")).toHaveCount(0);
  expect(await rowIds(page, "left")).toEqual(originalOrder);
  expect(await rowIds(page, "right")).toEqual(originalOrder);
  await expect(page.getByTestId(`tree-row-left-${BBBB}`)).toHaveAttribute(
    "data-selected",
    "true",
  );
  await expect(page.getByTestId(`tree-row-right-${DDDD}`)).toHaveAttribute(
    "data-selected",
    "true",
  );

  await page.keyboard.press("Control+Shift+z");
  await expect(page.getByTestId("status-message")).toHaveText("Redo: Sort");
  await expect(page.getByTestId("dirty-marker")).toBeVisible();
  expect(await rowIds(page, "left")).toEqual(sortedOrder);
  await page.keyboard.press("Control+z");
  await expect(page.getByTestId("dirty-marker")).toHaveCount(0);
  expect(await rowIds(page, "left")).toEqual(originalOrder);

  // Shift+F10 opens on the focused folder row; Enter activates the menu item.
  await page.getByTestId(`tree-row-right-${MENU}`).click();
  await page.keyboard.press("Shift+F10");
  await expect(page.getByTestId("context-menu")).toBeVisible();
  await expect(page.getByTestId("context-menu-new-folder")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("context-menu-sort")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("context-menu")).toHaveCount(0);
  await expect(page.getByTestId("status-message")).toHaveText(
    "Sorted 'Bookmarks Menu' — 4 items in 2 sections",
  );
  await expect(page.getByTestId("dirty-marker")).toBeVisible();
  expect(await rowIds(page, "right")).toEqual(sortedOrder);

  // Unsortable built-in folder shows a disabled item; outside click closes.
  await page.getByTestId(`tree-row-right-${UNFILED}`).click({ button: "right" });
  await expect(page.getByTestId("context-menu")).toBeVisible();
  await expect(page.getByTestId("context-menu-sort")).toBeDisabled();
  // Click an empty area below the rows (not a chevron/row control) to close.
  await page.mouse.click(200, 700);
  await expect(page.getByTestId("context-menu")).toHaveCount(0);

  // Leaf rows suppress the native menu and open both non-folder commands.
  await page.getByTestId(`tree-row-right-${AAAA}`).click({ button: "right" });
  await expect(page.getByTestId("context-menu-open")).toBeVisible();
  await expect(page.getByTestId("context-menu-add-separator")).toBeVisible();
});

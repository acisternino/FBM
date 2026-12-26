import { expect, test, type Page } from "@playwright/test";

const MENU = "menu________";
const FOLDER = "KqtHyRpn9LM4";
const SEP = "sep_________";
const TOOLBAR = "toolbar_____";
const UNFILED = "unfiled_____";
const MOBILE = "mobile______";
const UNFILED_BOOKMARK = "unfiledBmk12";

async function openApp(page: Page) {
  await page.goto("/");
  await page.getByTestId("toolbar-open").click();
  await expect(page.getByTestId("status-message")).toContainText("Opened");
}

async function expand(page: Page, pane: "left" | "right", rowId: string) {
  await page
    .getByTestId(`tree-row-${pane}-${rowId}`)
    .getByRole("button")
    .click();
}

async function rowIds(page: Page, pane: "left" | "right") {
  return page.locator(`[data-testid^="tree-row-${pane}-"]`).evaluateAll((rows) =>
    rows.map((row) => row.getAttribute("data-row-id")),
  );
}

test("copy/paste with fresh ids, persistent snapshot, cut dimming, undo/redo and dirty tracking", async ({
  page,
}) => {
  await openApp(page);
  await expand(page, "left", MENU);
  await expand(page, "right", MENU);

  // Cut dims the payload row in both panes without modifying the document.
  await page.getByTestId(`tree-row-left-${FOLDER}`).click();
  await page.keyboard.press("Control+x");
  await expect(page.getByTestId("status-message")).toHaveText("Cut 1 item");
  await expect(page.getByTestId(`tree-row-left-${FOLDER}`)).toHaveClass(/\bcut\b/);
  await expect(page.getByTestId(`tree-row-right-${FOLDER}`)).toHaveClass(/\bcut\b/);
  await expect(page.getByTestId("dirty-marker")).toHaveCount(0);
  await expect(page).toHaveTitle("FBM — bookmarks-2026-12-26.json");

  // Copy replaces the cut clipboard and removes cut dimming.
  await page.keyboard.press("Control+c");
  await expect(page.getByTestId("status-message")).toHaveText("Copied 1 item");
  await expect(page.getByTestId(`tree-row-left-${FOLDER}`)).not.toHaveClass(/\bcut\b/);
  await expect(page.getByTestId(`tree-row-right-${FOLDER}`)).not.toHaveClass(/\bcut\b/);
  await expect(page.getByTestId("dirty-marker")).toHaveCount(0);

  // Paste copy into the Toolbar folder on the right pane (cursor-based target).
  await page.getByTestId(`tree-row-right-${TOOLBAR}`).click();
  await page.keyboard.press("Control+v");
  await expect(page.getByTestId("status-message")).toHaveText("Pasted 1 item");
  await expect(page.getByTestId("status-counts")).toContainText("11 nodes");
  await expect(page.getByTestId("pane-right")).toHaveAttribute("data-active", "true");
  await expect(page.getByTestId("dirty-marker")).toBeVisible();
  await expect(page).toHaveTitle("FBM — bookmarks-2026-12-26.json ●");

  let rightIds = await rowIds(page, "right");
  expect(rightIds).toHaveLength(7);
  expect(rightIds.slice(0, 4)).toEqual([MENU, FOLDER, SEP, TOOLBAR]);
  const copiedFolderId = rightIds[4];
  expect(copiedFolderId).not.toBe(FOLDER);
  const copiedRow = page.getByTestId(`tree-row-right-${copiedFolderId}`);
  await expect(copiedRow).toHaveAttribute("data-selected", "true");
  await expect(copiedRow).toContainText("Mozilla Firefox");
  await expect(page.getByTestId("status-selection")).toContainText("Right: 1 selected");
  // Source folder still exists in both panes.
  await expect(page.getByTestId(`tree-row-left-${FOLDER}`)).toBeVisible();

  // Copy snapshot persists: paste a second fresh copy into Toolbar.
  await page.getByTestId(`tree-row-right-${TOOLBAR}`).click();
  await page.keyboard.press("Control+v");
  await expect(page.getByTestId("status-message")).toHaveText("Pasted 1 item");
  await expect(page.getByTestId("status-counts")).toContainText("13 nodes");
  rightIds = await rowIds(page, "right");
  expect(rightIds).toHaveLength(8);
  const secondCopyId = rightIds[5];
  expect(secondCopyId).not.toBe(copiedFolderId);
  expect(secondCopyId).not.toBe(FOLDER);

  // Undo restores document, selection/cursor and dirty state against saved revision.
  await page.keyboard.press("Control+z");
  await expect(page.getByTestId("status-message")).toHaveText("Undo: Paste");
  await expect(page.getByTestId("status-counts")).toContainText("11 nodes");
  await expect(page.getByTestId(`tree-row-right-${TOOLBAR}`)).toHaveAttribute(
    "data-selected",
    "true",
  );
  await expect(page.getByTestId("dirty-marker")).toBeVisible();

  await page.keyboard.press("Control+z");
  await expect(page.getByTestId("status-message")).toHaveText("Undo: Paste");
  await expect(page.getByTestId("status-counts")).toContainText("9 nodes");
  await expect(page.getByTestId("dirty-marker")).toHaveCount(0);
  await expect(page).toHaveTitle("FBM — bookmarks-2026-12-26.json");
  await expect(page.getByTestId(`tree-row-right-${TOOLBAR}`)).toHaveAttribute(
    "data-selected",
    "true",
  );

  await page.keyboard.press("Control+Shift+z");
  await expect(page.getByTestId("status-message")).toHaveText("Redo: Paste");
  await expect(page.getByTestId("status-counts")).toContainText("11 nodes");
  await expect(page.getByTestId(`tree-row-right-${copiedFolderId}`)).toHaveAttribute(
    "data-selected",
    "true",
  );
  await expect(page.getByTestId("dirty-marker")).toBeVisible();
});

test("cut/paste moves the subtree, clears clipboard/dimming and restores views via undo/redo", async ({
  page,
}) => {
  await openApp(page);
  await expand(page, "left", MENU);
  await expand(page, "right", MENU);

  await page.getByTestId(`tree-row-left-${FOLDER}`).click();
  await page.keyboard.press("Control+x");
  await expect(page.getByTestId("status-message")).toHaveText("Cut 1 item");
  await expect(page.getByTestId(`tree-row-left-${FOLDER}`)).toHaveClass(/\bcut\b/);

  await page.getByTestId(`tree-row-right-${TOOLBAR}`).click();
  await page.keyboard.press("Control+v");
  await expect(page.getByTestId("status-message")).toHaveText("Pasted 1 item");
  await expect(page.getByTestId("status-counts")).toContainText("9 nodes");
  await expect(page.getByTestId("pane-right")).toHaveAttribute("data-active", "true");
  await expect(page.getByTestId("dirty-marker")).toBeVisible();
  // Cut clipboard cleared -> no cut dimming anywhere.
  await expect(page.locator(".tree-row.cut")).toHaveCount(0);
  expect(await rowIds(page, "left")).toEqual([MENU, SEP, TOOLBAR, UNFILED, MOBILE]);
  expect(await rowIds(page, "right")).toEqual([
    MENU,
    SEP,
    TOOLBAR,
    FOLDER,
    UNFILED,
    MOBILE,
  ]);
  const movedRow = page.getByTestId(`tree-row-right-${FOLDER}`);
  await expect(movedRow).toHaveAttribute("data-selected", "true");

  // Selection/cursor before paste (Toolbar) restored on undo; redo returns moved selection.
  await page.keyboard.press("Control+z");
  await expect(page.getByTestId("status-message")).toHaveText("Undo: Paste");
  await expect(page.getByTestId("dirty-marker")).toHaveCount(0);
  await expect(page.getByTestId(`tree-row-right-${TOOLBAR}`)).toHaveAttribute(
    "data-selected",
    "true",
  );
  expect(await rowIds(page, "left")).toEqual([
    MENU,
    FOLDER,
    SEP,
    TOOLBAR,
    UNFILED,
    MOBILE,
  ]);
  expect(await rowIds(page, "right")).toEqual([
    MENU,
    FOLDER,
    SEP,
    TOOLBAR,
    UNFILED,
    MOBILE,
  ]);

  await page.keyboard.press("Control+Shift+z");
  await expect(page.getByTestId("status-message")).toHaveText("Redo: Paste");
  await expect(page.getByTestId(`tree-row-right-${FOLDER}`)).toHaveAttribute(
    "data-selected",
    "true",
  );
  expect(await rowIds(page, "left")).toEqual([MENU, SEP, TOOLBAR, UNFILED, MOBILE]);

  // D14 on paste shows the reason and keeps the cut clipboard/dimming.
  await expand(page, "left", UNFILED);
  await page.getByTestId(`tree-row-left-${UNFILED_BOOKMARK}`).click();
  await page.keyboard.press("Control+x");
  await expect(page.getByTestId(`tree-row-left-${UNFILED_BOOKMARK}`)).toHaveClass(/\bcut\b/);
  await page.getByTestId(`tree-row-right-${TOOLBAR}`).click();
  await page.keyboard.press("Control+v");
  await expect(page.getByTestId("status-message")).toContainText(
    'Paste failed: Cannot empty the built-in root "Other Bookmarks".',
  );
  await expect(page.getByTestId(`tree-row-left-${UNFILED_BOOKMARK}`)).toHaveClass(/\bcut\b/);
});

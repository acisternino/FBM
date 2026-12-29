import { expect, test, type Page } from "@playwright/test";
import { createRichPlacesDoc } from "../src/schema/places/fixtures/builders";

const MENU = "menu________";
const TOOLBAR = "toolbar_____";
const UNFILED = "unfiled_____";
const AAAA = "aaaaaaaaaaaa";
const SEP = "ssssssssssss";
const BBBB = "bbbbbbbbbbbb";
const FFFF = "ffffffffffff";
const DDDD = "dddddddddddd";

async function openApp(page: Page) {
  await page.addInitScript((content: string) => {
    window.__FBM_FAKE_SAMPLE__ = content;
  }, JSON.stringify(createRichPlacesDoc()));
  await page.goto("/");
  await page.getByTestId("toolbar-open").click();
  await expect(page.getByTestId("status-message")).toContainText("Opened");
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

test("creates default folders from collapsed and expanded folders and saves exact empty-folder payload", async ({
  page,
}) => {
  await openApp(page);
  // Built-in Bookmarks Menu starts collapsed; creating inside auto-expands it.
  await page.getByTestId(`tree-row-left-${MENU}`).click({ button: "right" });
  await expect(page.getByTestId("context-menu-new-folder")).toBeFocused();
  await expect(page.getByTestId("context-menu-new-folder")).toHaveText("New folder inside");
  await page.getByTestId("context-menu-new-folder").click();

  let rows = await rowIds(page, "left");
  const firstCreated = rows[6];
  expect(rows.slice(0, 8)).toEqual([
    MENU,
    AAAA,
    SEP,
    BBBB,
    FFFF,
    DDDD,
    firstCreated,
    TOOLBAR,
  ]);
  await expect(page.getByTestId(`tree-row-left-${firstCreated}`)).toHaveText("New folder");
  await expect(page.getByTestId(`tree-row-left-${firstCreated}`)).toHaveAttribute(
    "data-selected",
    "true",
  );
  await expect(page.getByTestId("pane-left")).toHaveAttribute("data-active", "true");
  await expect(page.getByTestId("pane-left").locator('[role="tree"]')).toBeFocused();
  await expect(page.getByTestId("inspector")).toHaveAttribute("data-open", "true");
  await expect(page.getByTestId("inspector-title")).toHaveValue("New folder");
  await expect(page.getByTestId("inspector-type")).toHaveText("Folder");
  await expect(page.getByTestId("dirty-marker")).toBeVisible();
  await expect(page.getByTestId("status-message")).toContainText(
    'Added folder inside "Bookmarks Menu"',
  );

  // Expanded destination: append a second duplicate default title at the end.
  await page.getByTestId(`tree-row-left-${MENU}`).click({ button: "right" });
  await expect(page.getByTestId("context-menu-new-folder")).toBeFocused();
  await page.getByTestId("context-menu-new-folder").click();
  rows = await rowIds(page, "left");
  const secondCreated = rows[7];
  expect(rows.slice(0, 9)).toEqual([
    MENU,
    AAAA,
    SEP,
    BBBB,
    FFFF,
    DDDD,
    firstCreated,
    secondCreated,
    TOOLBAR,
  ]);
  await expect(page.getByTestId(`tree-row-left-${secondCreated}`)).toHaveText("New folder");
  await expect(page.getByTestId(`tree-row-left-${secondCreated}`)).toHaveAttribute(
    "data-selected",
    "true",
  );

  await page.getByTestId("toolbar-save").click();
  await expect(page.getByTestId("status-message")).toContainText("Saved");
  const content = await page.evaluate(() => {
    const saved = window.__FBM_FAKE__?.saved ?? [];
    return saved[saved.length - 1]?.content ?? "";
  });
  const saved = JSON.parse(content);
  const menu = findNode(saved, MENU)!;
  const children = menu.children as Record<string, unknown>[];
  expect(children.map((child) => child.guid)).toEqual([
    AAAA,
    SEP,
    BBBB,
    FFFF,
    DDDD,
    firstCreated,
    secondCreated,
  ]);
  expect(children.map((child) => child.index)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  const first = children[5];
  expect(Object.keys(first)).toEqual([
    "guid",
    "title",
    "index",
    "dateAdded",
    "lastModified",
    "id",
    "typeCode",
    "type",
  ]);
  expect(first).toMatchObject({
    guid: firstCreated,
    title: "New folder",
    index: 5,
    typeCode: 2,
    type: "text/x-moz-place-container",
  });
  expect(first.children).toBeUndefined();
  expect(children[6]).toMatchObject({
    guid: secondCreated,
    title: "New folder",
    index: 6,
    typeCode: 2,
    type: "text/x-moz-place-container",
  });
  expect(children[6].children).toBeUndefined();
});

test("creates inside a built-in root from an inactive pane with undo/redo and dirty tracking", async ({
  page,
}) => {
  await openApp(page);
  await page.getByTestId(`tree-row-right-${MENU}`).getByRole("button").click();
  await page.getByTestId(`tree-row-right-${DDDD}`).click();
  await expect(page.getByTestId("pane-right")).toHaveAttribute("data-active", "true");

  await page.getByTestId(`tree-row-left-${TOOLBAR}`).click({ button: "right" });
  await expect(page.getByTestId("context-menu-new-folder")).toBeFocused();
  await page.getByTestId("context-menu-new-folder").click();

  const rows = await rowIds(page, "left");
  const createdId = rows[3];
  expect(rows.slice(0, 5)).toEqual([MENU, TOOLBAR, "eeeeeeeeeeee", createdId, UNFILED]);
  await expect(page.getByTestId(`tree-row-left-${createdId}`)).toHaveText("New folder");
  await expect(page.getByTestId(`tree-row-left-${createdId}`)).toHaveAttribute(
    "data-selected",
    "true",
  );
  await expect(page.getByTestId("pane-left")).toHaveAttribute("data-active", "true");
  await expect(page.getByTestId(`tree-row-right-${DDDD}`)).toHaveAttribute(
    "data-selected",
    "true",
  );
  await expect(page.getByTestId("status-message")).toContainText(
    'Added folder inside "Bookmarks Toolbar"',
  );
  await expect(page.getByTestId("dirty-marker")).toBeVisible();

  await page.keyboard.press("Control+z");
  await expect(page.getByTestId(`tree-row-left-${createdId}`)).toHaveCount(0);
  await expect(page.getByTestId("pane-right")).toHaveAttribute("data-active", "true");
  await expect(page.getByTestId(`tree-row-right-${DDDD}`)).toHaveAttribute(
    "data-selected",
    "true",
  );
  await expect(page.getByTestId("dirty-marker")).toHaveCount(0);

  await page.keyboard.press("Control+Shift+z");
  await expect(page.getByTestId(`tree-row-left-${createdId}`)).toHaveText("New folder");
  await expect(page.getByTestId(`tree-row-left-${createdId}`)).toHaveAttribute(
    "data-selected",
    "true",
  );
  await expect(page.getByTestId("pane-left")).toHaveAttribute("data-active", "true");
  await expect(page.getByTestId("dirty-marker")).toBeVisible();
});

test("creates from the keyboard via Shift+F10 and orders New folder before Sort by title", async ({
  page,
}) => {
  await openApp(page);
  await page.getByTestId(`tree-row-left-${MENU}`).click();
  await page.keyboard.press("Shift+F10");
  await expect(page.getByTestId("context-menu")).toBeVisible();
  await expect(
    page.getByTestId("context-menu").getByRole("menuitem"),
  ).toHaveText(["New folder inside", "Sort by title"]);
  await expect(page.getByTestId("context-menu-new-folder")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("context-menu-sort")).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(page.getByTestId("context-menu-new-folder")).toBeFocused();
  await page.keyboard.press("Enter");

  const rows = await rowIds(page, "left");
  const createdId = rows[6];
  expect(rows.slice(0, 8)).toEqual([
    MENU,
    AAAA,
    SEP,
    BBBB,
    FFFF,
    DDDD,
    createdId,
    TOOLBAR,
  ]);
  await expect(page.getByTestId(`tree-row-left-${createdId}`)).toHaveText("New folder");
  await expect(page.getByTestId(`tree-row-left-${createdId}`)).toHaveAttribute(
    "data-selected",
    "true",
  );
  await expect(page.getByTestId("inspector-title")).toHaveValue("New folder");
  await expect(page.getByTestId("status-message")).toContainText(
    'Added folder inside "Bookmarks Menu"',
  );
});

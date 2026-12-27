import { expect, test, type Page } from "@playwright/test";
import { loadPlacesBackup } from "../src/schema/places/adapter";
import {
  cloneJson,
  createRichPlacesDoc,
  createValidPlacesDoc,
  findChild,
  makeBookmark,
  makeFolder,
} from "../src/schema/places/fixtures/builders";

const SAMPLE = "/virtual/bookmarks-2026-12-26.json";
const MENU = "menu________";
const TOOLBAR = "toolbar_____";
const UNFILED = "unfiled_____";
const MOBILE = "mobile______";
const AAAA = "aaaaaaaaaaaa";
const BBBB = "bbbbbbbbbbbb";
const DDDD = "dddddddddddd";
const FOLDER = "ffffffffffff";
const NESTED = "cccccccccccc";
const SEP = "ssssssssssss";
const MINIMAL_FOLDER = "KqtHyRpn9LM4";
const MINIMAL_SEP = "sep_________";
const UNFILED_BOOKMARK = "unfiledBmk12";
const LARGE_FOLDER = "largeFold012";
const OUTSIDE_REF = "outsideRef01";
const OUTSIDE_URI = `place:parent=${LARGE_FOLDER}&queryType=1`;
const REFERENCE_WARNING =
  "Warning: 1 smart bookmark references a removed node through a place: parent query; the reference was left unchanged.";

type JsonObject = Record<string, unknown>;
type Pane = "left" | "right";

function largeChildGuid(index: number): string {
  return `largeChild${String(index).padStart(2, "0")}`;
}

function createLargeDeleteDoc(): JsonObject {
  const doc = cloneJson(createValidPlacesDoc());
  const menu = findChild(doc, MENU)!;
  const toolbar = findChild(doc, TOOLBAR)!;
  const children = Array.from({ length: 9 }, (_, index) =>
    makeBookmark({
      guid: largeChildGuid(index),
      title: `Large child ${index + 1}`,
      uri: `https://example.com/large/${index + 1}`,
      index,
      id: 101 + index,
    }),
  );
  (menu.children as JsonObject[]).push(
    makeFolder({
      guid: LARGE_FOLDER,
      title: "Large folder",
      index: 1,
      id: 100,
      children,
    }),
  );
  (toolbar.children as JsonObject[]).push(
    makeBookmark({
      guid: OUTSIDE_REF,
      title: "Outside reference",
      uri: OUTSIDE_URI,
      index: 1,
      id: 110,
    }),
  );
  return doc;
}

function findNode(object: unknown, guid: string): JsonObject | undefined {
  if (!object || typeof object !== "object") return undefined;
  const record = object as JsonObject;
  if (record.guid === guid) return record;
  if (Array.isArray(record.children)) {
    for (const child of record.children) {
      const found = findNode(child, guid);
      if (found) return found;
    }
  }
  return undefined;
}

async function injectFixture(page: Page, doc: unknown) {
  await page.addInitScript((content: string) => {
    (window as unknown as { __FBM_FAKE_SAMPLE__?: string }).__FBM_FAKE_SAMPLE__ = content;
  }, JSON.stringify(doc));
}

async function openApp(page: Page) {
  await page.goto("/");
  await page.getByTestId("toolbar-open").click();
  await expect(page.getByTestId("status-message")).toContainText("Opened");
}

async function expand(page: Page, pane: Pane, rowId: string) {
  await page
    .getByTestId(`tree-row-${pane}-${rowId}`)
    .getByRole("button")
    .click();
}

async function center(page: Page, pane: Pane, rowId: string) {
  const box = await page.getByTestId(`tree-row-${pane}-${rowId}`).boundingBox();
  if (!box) throw new Error(`row ${pane}/${rowId} has no box`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test("Delete immediately removes a plain bookmark", async ({ page }) => {
  await injectFixture(page, createRichPlacesDoc());
  await openApp(page);
  await expand(page, "left", MENU);
  await page.getByTestId(`tree-row-left-${AAAA}`).click();

  await page.keyboard.press("Delete");

  await expect(page.getByTestId("delete-confirm-dialog")).toHaveCount(0);
  await expect(page.getByTestId(`tree-row-left-${AAAA}`)).toHaveCount(0);
  await expect(page.getByTestId("status-message")).toHaveText(
    'Deleted "Zebra" (1 node) — Ctrl+Z to undo',
  );
  await expect(page.getByTestId("status-counts")).toContainText("13 nodes");
  await expect(page.getByTestId("dirty-marker")).toBeVisible();
});

test("Delete falls back to the cursor row only after Escape clears selection", async ({
  page,
}) => {
  await injectFixture(page, createRichPlacesDoc());
  await openApp(page);
  await expand(page, "left", MENU);
  const bookmark = page.getByTestId(`tree-row-left-${BBBB}`);
  await bookmark.click();
  await page.keyboard.press("Escape");

  await expect(page.getByTestId("status-selection")).toHaveText("Left: none");
  await expect(bookmark).toHaveAttribute("data-cursor", "true");
  await expect(bookmark).not.toHaveAttribute("data-selected", "true");
  await page.keyboard.press("Delete");

  await expect(bookmark).toHaveCount(0);
  await expect(page.getByTestId("status-message")).toHaveText(
    'Deleted "File 10" (1 node) — Ctrl+Z to undo',
  );
  await expect(page.getByTestId("status-selection")).toHaveText("Left: none");
  await expect(page.getByTestId(`tree-row-left-${FOLDER}`)).toHaveAttribute(
    "data-cursor",
    "true",
  );
});

test("Delete removes every top-level item in a multi-selection", async ({ page }) => {
  await injectFixture(page, createRichPlacesDoc());
  await openApp(page);
  await expand(page, "left", MENU);
  await page.getByTestId(`tree-row-left-${AAAA}`).click();
  await page.getByTestId(`tree-row-left-${DDDD}`).click({ modifiers: ["Control"] });
  await expect(page.getByTestId("status-selection")).toHaveText("Left: 2 selected");

  await page.keyboard.press("Delete");

  await expect(page.getByTestId("delete-confirm-dialog")).toHaveCount(0);
  await expect(page.getByTestId(`tree-row-left-${AAAA}`)).toHaveCount(0);
  await expect(page.getByTestId(`tree-row-left-${DDDD}`)).toHaveCount(0);
  await expect(page.getByTestId(`tree-row-left-${BBBB}`)).toBeVisible();
  await expect(page.getByTestId(`tree-row-left-${FOLDER}`)).toBeVisible();
  await expect(page.getByTestId("status-message")).toHaveText(
    "Deleted 2 items (2 nodes) — Ctrl+Z to undo",
  );
  await expect(page.getByTestId("status-counts")).toContainText("12 nodes");
});

test("a small expanded folder subtree deletes immediately and restores through undo/redo", async ({
  page,
}) => {
  await injectFixture(page, createRichPlacesDoc());
  await openApp(page);
  for (const pane of ["left", "right"] as const) {
    await expand(page, pane, MENU);
    await expand(page, pane, FOLDER);
  }
  await page.getByTestId(`tree-row-left-${FOLDER}`).click();

  await page.keyboard.press("Delete");

  await expect(page.getByTestId("delete-confirm-dialog")).toHaveCount(0);
  await expect(page.getByTestId("status-message")).toHaveText(
    'Deleted "File 2" (2 nodes) — Ctrl+Z to undo',
  );
  await expect(page.getByTestId("status-counts")).toContainText("12 nodes");
  for (const pane of ["left", "right"] as const) {
    await expect(page.getByTestId(`tree-row-${pane}-${FOLDER}`)).toHaveCount(0);
    await expect(page.getByTestId(`tree-row-${pane}-${NESTED}`)).toHaveCount(0);
  }
  await expect(page.getByTestId("dirty-marker")).toBeVisible();

  await page.keyboard.press("Control+z");
  await expect(page.getByTestId("status-message")).toHaveText("Undo: Delete");
  await expect(page.getByTestId("status-counts")).toContainText("14 nodes");
  await expect(page.getByTestId("dirty-marker")).toHaveCount(0);
  for (const pane of ["left", "right"] as const) {
    const folder = page.getByTestId(`tree-row-${pane}-${FOLDER}`);
    await expect(folder).toBeVisible();
    await expect(folder).toHaveAttribute("data-expanded", "true");
    await expect(page.getByTestId(`tree-row-${pane}-${NESTED}`)).toBeVisible();
  }
  await expect(page.getByTestId(`tree-row-left-${FOLDER}`)).toHaveAttribute(
    "data-selected",
    "true",
  );
  await expect(page.getByTestId(`tree-row-left-${FOLDER}`)).toHaveAttribute(
    "data-cursor",
    "true",
  );

  await page.keyboard.press("Control+Shift+z");
  await expect(page.getByTestId("status-message")).toHaveText("Redo: Delete");
  await expect(page.getByTestId("status-counts")).toContainText("12 nodes");
  await expect(page.getByTestId("dirty-marker")).toBeVisible();
  for (const pane of ["left", "right"] as const) {
    await expect(page.getByTestId(`tree-row-${pane}-${FOLDER}`)).toHaveCount(0);
    await expect(page.getByTestId(`tree-row-${pane}-${NESTED}`)).toHaveCount(0);
  }
});

test("a 10-node delete warns about external place references and honors cancel/confirm", async ({
  page,
}) => {
  await injectFixture(page, createLargeDeleteDoc());
  await openApp(page);
  await expand(page, "left", MENU);
  const folder = page.getByTestId(`tree-row-left-${LARGE_FOLDER}`);
  await folder.click();

  await page.keyboard.press("Delete");
  await expect(page.getByTestId("delete-confirm-dialog")).toBeVisible();
  await expect(page.getByTestId("delete-cancel")).toBeFocused();
  await expect(page.getByTestId("delete-confirm-summary")).toHaveText(
    "This will delete 1 item (10 nodes including descendants).",
  );
  await expect(page.getByTestId("delete-confirm-breakdown")).toHaveText(
    "Kind breakdown: 1 folder, 9 bookmarks.",
  );
  await expect(page.getByTestId("delete-confirm-warning")).toHaveText(REFERENCE_WARNING);
  await expect(folder).toBeVisible();
  await expect(page.getByTestId("status-counts")).toContainText("20 nodes");
  await expect(page.getByTestId("dirty-marker")).toHaveCount(0);

  await page.getByTestId("delete-cancel").click();
  await expect(page.getByTestId("delete-confirm-dialog")).toHaveCount(0);
  await expect(folder).toBeVisible();
  await expect(page.getByTestId("status-counts")).toContainText("20 nodes");
  await expect(page.getByTestId("dirty-marker")).toHaveCount(0);

  await page.keyboard.press("Delete");
  await expect(page.getByTestId("delete-confirm-dialog")).toBeVisible();
  await page.getByTestId("delete-confirm").click();
  await expect(page.getByTestId("delete-confirm-dialog")).toHaveCount(0);
  await expect(folder).toHaveCount(0);
  await expect(page.getByTestId("status-counts")).toContainText("10 nodes");
  await expect(page.getByTestId("status-message")).toHaveText(
    `Deleted "Large folder" (10 nodes) — Ctrl+Z to undo — ${REFERENCE_WARNING}`,
  );
  await expect(page.getByTestId("dirty-marker")).toBeVisible();

  await page.getByTestId("toolbar-save-as").click();
  await expect(page.getByTestId("status-message")).toContainText("Saved 2-space indented copy");
  const savedContent = await page.evaluate(
    () => window.__FBM_FAKE__?.saved?.[0]?.content ?? "",
  );
  const savedDoc = JSON.parse(savedContent) as JsonObject;
  expect(findNode(savedDoc, LARGE_FOLDER)).toBeUndefined();
  for (let index = 0; index < 9; index += 1) {
    expect(findNode(savedDoc, largeChildGuid(index))).toBeUndefined();
  }
  expect(findNode(savedDoc, OUTSIDE_REF)?.uri).toBe(OUTSIDE_URI);
  const reloaded = loadPlacesBackup(savedContent);
  expect(reloaded.status).toBe("ok");
  if (reloaded.status === "ok") expect(reloaded.validation.errors).toEqual([]);
});

test("D14 rejects deleting the last built-in-root child without mutation or history", async ({
  page,
}) => {
  await openApp(page);
  await expand(page, "left", UNFILED);
  const bookmark = page.getByTestId(`tree-row-left-${UNFILED_BOOKMARK}`);
  await bookmark.click();

  await page.keyboard.press("Delete");

  const error = 'Delete failed: Cannot empty the built-in root "Other Bookmarks".';
  await expect(page.getByTestId("status-message")).toHaveText(error);
  await expect(page.getByTestId("delete-confirm-dialog")).toHaveCount(0);
  await expect(bookmark).toBeVisible();
  await expect(bookmark).toHaveAttribute("data-selected", "true");
  await expect(page.getByTestId("status-counts")).toContainText("9 nodes");
  await expect(page.getByTestId("dirty-marker")).toHaveCount(0);

  // There is no Delete history entry to undo; the rejection remains visible.
  await page.keyboard.press("Control+z");
  await expect(page.getByTestId("status-message")).toHaveText(error);
  await expect(bookmark).toBeVisible();
  await expect(page.getByTestId("dirty-marker")).toHaveCount(0);
});

test("a locked-only selection is a no-op and never falls back to a deletable cursor", async ({
  page,
}) => {
  await openApp(page);
  await expand(page, "left", MENU);
  const locked = page.getByTestId(`tree-row-left-${MENU}`);
  const cursor = page.getByTestId(`tree-row-left-${MINIMAL_FOLDER}`);

  // Build a raw selection containing only the locked Menu root while leaving
  // the cursor on the deletable folder. Cursor fallback would delete it.
  await cursor.click();
  await locked.click({ modifiers: ["Control"] });
  await cursor.click({ modifiers: ["Control"] });
  await expect(page.getByTestId("status-selection")).toHaveText("Left: 1 selected");
  await expect(locked).toHaveAttribute("data-selected", "true");
  await expect(cursor).not.toHaveAttribute("data-selected", "true");
  await expect(cursor).toHaveAttribute("data-cursor", "true");

  await page.keyboard.press("Delete");

  await expect(page.getByTestId("status-message")).toHaveText("Ready");
  await expect(page.getByTestId("delete-confirm-dialog")).toHaveCount(0);
  await expect(cursor).toBeVisible();
  await expect(locked).toHaveAttribute("data-selected", "true");
  await expect(cursor).toHaveAttribute("data-cursor", "true");
  await expect(page.getByTestId("status-counts")).toContainText("9 nodes");
  await expect(page.getByTestId("dirty-marker")).toHaveCount(0);
});

test("Delete edits Title, URI and tag text without deleting the selected node", async ({
  page,
}) => {
  await injectFixture(page, createRichPlacesDoc());
  await openApp(page);
  await expand(page, "left", MENU);
  const row = page.getByTestId(`tree-row-left-${AAAA}`);
  await row.click();

  const title = page.getByTestId("inspector-title");
  await title.fill("Zebra");
  await title.press("Home");
  await title.press("Delete");
  await expect(title).toHaveValue("ebra");
  await expect(row).toBeVisible();
  await title.press("Escape");
  await expect(title).toHaveValue("Zebra");

  const uri = page.getByTestId("inspector-uri");
  await uri.fill("https://example.com/zebra");
  await uri.press("Home");
  await uri.press("Delete");
  await expect(uri).toHaveValue("ttps://example.com/zebra");
  await expect(row).toBeVisible();
  await uri.press("Escape");
  await expect(uri).toHaveValue("https://example.com/zebra");

  const tags = page.getByTestId("inspector-tags");
  await tags.fill("draft");
  await tags.press("Home");
  await tags.press("Delete");
  await expect(tags).toHaveValue("raft");
  await expect(row).toBeVisible();
  await tags.press("Escape");
  await expect(tags).toHaveValue("");

  await expect(page.getByTestId("delete-confirm-dialog")).toHaveCount(0);
  await expect(page.getByTestId("status-counts")).toContainText("14 nodes");
  await expect(page.getByTestId("dirty-marker")).toHaveCount(0);
});

test("a deleted bookmark stays deleted after save and reopen", async ({ page }) => {
  await injectFixture(page, createRichPlacesDoc());
  await openApp(page);
  await expand(page, "left", MENU);
  await page.getByTestId(`tree-row-left-${AAAA}`).click();
  await page.keyboard.press("Delete");
  await expect(page.getByTestId(`tree-row-left-${AAAA}`)).toHaveCount(0);

  await page.getByTestId("toolbar-save").click();
  await expect(page.getByTestId("status-message")).toHaveText(`Saved ${SAMPLE}`);
  await expect(page.getByTestId("dirty-marker")).toHaveCount(0);
  const savedContent = await page.evaluate(
    () => window.__FBM_FAKE__?.saved?.[0]?.content ?? "",
  );
  expect(findNode(JSON.parse(savedContent), AAAA)).toBeUndefined();
  const reloaded = loadPlacesBackup(savedContent);
  expect(reloaded.status).toBe("ok");
  if (reloaded.status === "ok") expect(reloaded.validation.errors).toEqual([]);

  await page.getByTestId("toolbar-open").click();
  await expect(page.getByTestId("status-message")).toContainText(`Opened ${SAMPLE}`);
  await expand(page, "left", MENU);
  await expect(page.getByTestId(`tree-row-left-${AAAA}`)).toHaveCount(0);
  await expect(page.getByTestId(`tree-row-left-${SEP}`)).toBeVisible();
  await expect(page.getByTestId("status-counts")).toContainText("13 nodes");
  expect(await page.evaluate(() => window.__FBM_FAKE__?.openedPaths)).toEqual([
    SAMPLE,
    SAMPLE,
  ]);
});

test("Delete is suppressed during an active pointer drag", async ({ page }) => {
  await openApp(page);
  await expand(page, "left", MENU);
  const sourceRow = page.getByTestId(`tree-row-left-${MINIMAL_SEP}`);
  await sourceRow.click();
  const source = await center(page, "left", MINIMAL_SEP);
  const target = await center(page, "right", MOBILE);

  await page.mouse.move(source.x, source.y);
  await page.mouse.down();
  await page.mouse.move(target.x, target.y, { steps: 8 });
  await expect(page.getByTestId("dnd-drag-preview")).toBeVisible();
  await expect(sourceRow).toHaveAttribute("data-dragging", "true");

  await page.keyboard.press("Delete");
  await expect(sourceRow).toBeVisible();
  await expect(page.getByTestId("delete-confirm-dialog")).toHaveCount(0);
  await expect(page.getByTestId("status-message")).toHaveText("Ready");
  await expect(page.getByTestId("status-counts")).toContainText("9 nodes");
  await expect(page.getByTestId("dirty-marker")).toHaveCount(0);

  await page.keyboard.press("Escape");
  await expect(page.getByTestId("dnd-drag-preview")).toHaveCount(0);
  await page.mouse.up();
  await expect(page.getByTestId("status-message")).toHaveText("Drag cancelled");
  await expect(sourceRow).toBeVisible();
  await expect(page.getByTestId("dirty-marker")).toHaveCount(0);
});

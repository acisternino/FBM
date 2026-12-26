import { expect, test, type Page } from "@playwright/test";
import { createRichPlacesDoc } from "../src/schema/places/fixtures/builders";
import { MINIMAL_PLACES_BACKUP_JSON } from "../src/schema/places/fixtures/minimal";

const SAMPLE = "/virtual/bookmarks-2026-12-26.json";
const MENU = "menu________";
const FOLDER = "KqtHyRpn9LM4";

async function openApp(page: Page) {
  await page.goto("/");
  await page.getByTestId("toolbar-open").click();
  await expect(page.getByTestId("status-message")).toContainText("Opened");
}

async function expand(page: Page, rowId: string) {
  await page
    .getByTestId(`tree-row-left-${rowId}`)
    .getByRole("button")
    .click();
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

async function editSelectedTitle(page: Page, title: string) {
  const input = page.getByTestId("inspector-title");
  await input.fill(title);
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("status-message")).toHaveText("Updated title");
}

test("same-path Save backs up once, clears dirty state and handles external-change conflicts", async ({
  page,
}) => {
  await openApp(page);
  await expand(page, MENU);
  await page.getByTestId(`tree-row-left-${FOLDER}`).click();
  await editSelectedTitle(page, "Mozilla Firefox Edited");
  await expect(page.getByTestId("dirty-marker")).toBeVisible();
  await expect(page).toHaveTitle("fbm — bookmarks-2026-12-26.json ●");
  await expect(page.getByTestId("toolbar-save")).toBeEnabled();

  await page.getByTestId("toolbar-save").click();
  await expect(page.getByTestId("status-message")).toHaveText(`Saved ${SAMPLE}`);
  await expect(page.getByTestId("dirty-marker")).toHaveCount(0);
  await expect(page).toHaveTitle("fbm — bookmarks-2026-12-26.json");
  await expect(page.getByTestId("toolbar-save")).toBeDisabled();

  const firstSave = await page.evaluate(() => {
    const debug = window.__FBM_FAKE__!;
    return {
      saved: debug.saved,
      backups: debug.backups ?? [],
      opened: debug.openedPaths,
    };
  });
  expect(firstSave.saved).toHaveLength(1);
  expect(firstSave.saved[0].path).toBe(SAMPLE);
  expect(firstSave.saved[0].content).toContain('\n  "guid": "root________"');
  expect(findNode(JSON.parse(firstSave.saved[0].content), FOLDER)?.title).toBe(
    "Mozilla Firefox Edited",
  );
  expect(firstSave.backups).toHaveLength(1);
  expect(firstSave.backups[0].sourcePath).toBe(SAMPLE);
  expect(firstSave.backups[0].content).toBe(MINIMAL_PLACES_BACKUP_JSON);

  // External modification triggers a conflict; Cancel leaves the document dirty.
  await editSelectedTitle(page, "Changed Again");
  const external = JSON.stringify(createRichPlacesDoc());
  await page.evaluate(
    ({ path, content }) => {
      window.__FBM_FAKE__?.writeExternalContent?.(path, content);
    },
    { path: SAMPLE, content: external },
  );
  await page.getByTestId("toolbar-save").click();
  await expect(page.getByTestId("save-conflict-dialog")).toHaveAttribute(
    "data-kind",
    "external-change",
  );
  await expect(page.getByTestId("save-conflict-reload")).toBeVisible();
  await page.getByTestId("save-conflict-cancel").click();
  await expect(page.getByTestId("save-conflict-dialog")).toHaveCount(0);
  await expect(page.getByTestId("dirty-marker")).toBeVisible();
  expect(await page.evaluate(() => window.__FBM_FAKE__?.saved.length)).toBe(1);

  // Reload from disk discards local edits and projects the external document.
  await page.getByTestId("toolbar-save").click();
  await page.getByTestId("save-conflict-reload").click();
  await expect(page.getByTestId("status-message")).toContainText(`Opened ${SAMPLE}`);
  await expect(page.getByTestId("save-conflict-dialog")).toHaveCount(0);
  await expect(page.getByTestId("dirty-marker")).toHaveCount(0);
  await expect(page.getByTestId("status-counts")).toContainText("14 nodes");
  await expect(page).toHaveTitle("fbm — bookmarks-2026-12-26.json");
  const afterReload = await page.evaluate(() => ({
    saved: window.__FBM_FAKE__?.saved.length,
    opened: window.__FBM_FAKE__?.openedPaths.length,
  }));
  expect(afterReload.saved).toBe(1);
  expect(afterReload.opened).toBe(2);
});

test("Save As overwrite confirmation backs up existing target and resets backup flag for next Save", async ({
  page,
}) => {
  await openApp(page);
  await expand(page, MENU);
  await page.getByTestId(`tree-row-left-${FOLDER}`).click();
  await editSelectedTitle(page, "Save As Edited");

  const existingPath = "/virtual/existing.json";
  await page.evaluate(
    ({ path, content }) => {
      const debug = window.__FBM_FAKE__!;
      debug.writeExternalContent?.(path, content);
      debug.setNextSavePath?.(path);
    },
    { path: existingPath, content: '{"existing":true}' },
  );

  await page.getByTestId("toolbar-save-as").click();
  await expect(page.getByTestId("save-conflict-dialog")).toHaveAttribute(
    "data-kind",
    "target-exists",
  );
  await expect(page.getByTestId("save-conflict-reload")).toHaveCount(0);
  await page.getByTestId("save-conflict-cancel").click();
  await expect(page.getByTestId("save-conflict-dialog")).toHaveCount(0);
  await expect(page.getByTestId("dirty-marker")).toBeVisible();
  expect(await page.evaluate(() => window.__FBM_FAKE__?.saved.length)).toBe(0);
  expect(await page.evaluate(() => window.__FBM_FAKE__?.backups?.length)).toBe(0);

  await page.getByTestId("toolbar-save-as").click();
  await page.getByTestId("save-conflict-overwrite").click();
  await expect(page.getByTestId("save-conflict-dialog")).toHaveCount(0);
  await expect(page.getByTestId("status-message")).toHaveText(
    `Saved 2-space indented copy to ${existingPath}`,
  );
  await expect(page.getByTestId("dirty-marker")).toHaveCount(0);
  await expect(page).toHaveTitle("fbm — existing.json");
  const afterSaveAs = await page.evaluate(() => {
    const debug = window.__FBM_FAKE__!;
    return { saved: debug.saved, backups: debug.backups ?? [] };
  });
  expect(afterSaveAs.saved).toHaveLength(1);
  expect(afterSaveAs.saved[0].path).toBe(existingPath);
  expect(findNode(JSON.parse(afterSaveAs.saved[0].content), FOLDER)?.title).toBe(
    "Save As Edited",
  );
  expect(afterSaveAs.backups).toHaveLength(1);
  expect(afterSaveAs.backups[0]).toMatchObject({
    sourcePath: existingPath,
    content: '{"existing":true}',
  });

  // Save As reset the backup flag: the next same-path Save creates a backup of
  // the Save As result before overwriting it.
  await editSelectedTitle(page, "Second Edit");
  await page.getByTestId("toolbar-save").click();
  await expect(page.getByTestId("status-message")).toHaveText(`Saved ${existingPath}`);
  await expect(page.getByTestId("dirty-marker")).toHaveCount(0);
  const afterSave = await page.evaluate(() => {
    const debug = window.__FBM_FAKE__!;
    return { saved: debug.saved, backups: debug.backups ?? [] };
  });
  expect(afterSave.saved).toHaveLength(2);
  expect(afterSave.backups).toHaveLength(2);
  expect(afterSave.backups[1].content).toBe(afterSave.saved[0].content);
  expect(findNode(JSON.parse(afterSave.saved[1].content), FOLDER)?.title).toBe(
    "Second Edit",
  );
});

test("dirty Open prompt saves before opening the next file", async ({ page }) => {
  await openApp(page);
  await expand(page, MENU);
  await page.getByTestId(`tree-row-left-${FOLDER}`).click();
  await editSelectedTitle(page, "Dirty Before Open");
  await page.getByTestId("toolbar-open").click();
  await expect(page.getByTestId("unsaved-dialog")).toBeVisible();
  await expect(page.getByTestId("unsaved-message")).toContainText(
    /bookmarks-2026-12-26\.json.*before opening another file/,
  );
  await expect(page.getByTestId("unsaved-save")).toBeFocused();

  await page.getByTestId("unsaved-save").click();
  await expect(page.getByTestId("status-message")).toContainText(`Opened ${SAMPLE}`);
  await expect(page.getByTestId("unsaved-dialog")).toHaveCount(0);
  await expect(page.getByTestId("dirty-marker")).toHaveCount(0);
  const result = await page.evaluate(() => ({
    saved: window.__FBM_FAKE__?.saved ?? [],
    opened: window.__FBM_FAKE__?.openedPaths.length,
  }));
  expect(result.saved).toHaveLength(1);
  expect(findNode(JSON.parse(result.saved[0].content), FOLDER)?.title).toBe(
    "Dirty Before Open",
  );
  expect(result.opened).toBe(2);
});

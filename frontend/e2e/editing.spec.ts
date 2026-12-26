import { expect, test, type Page } from "@playwright/test";
import { createRichPlacesDoc, createValidPlacesDoc, findChild, cloneJson } from "../src/schema/places/fixtures/builders";
import { loadPlacesBackup } from "../src/schema/places/adapter";

const MENU = "menu________";
const AAAA = "aaaaaaaaaaaa";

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

async function expand(page: Page, pane: "left" | "right", rowId: string) {
  await page
    .getByTestId(`tree-row-${pane}-${rowId}`)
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

test("edits title, URI and tags with validation, undo/redo, save payload and dirty tracking", async ({
  page,
}) => {
  await injectFixture(page, createRichPlacesDoc());
  await openApp(page);
  await expand(page, "left", MENU);
  await page.getByTestId(`tree-row-left-${AAAA}`).click();

  const title = page.getByTestId("inspector-title");
  await expect(title).not.toHaveAttribute("readonly", "");
  await title.fill("Draft Title");
  await page.keyboard.press("Escape");
  await expect(title).toHaveValue("Zebra");
  await expect(page.getByTestId("dirty-marker")).toHaveCount(0);

  await title.fill("Zebra Edited");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("status-message")).toHaveText("Updated title");
  await expect(title).toHaveValue("Zebra Edited");
  await expect(page.getByTestId("dirty-marker")).toBeVisible();

  const uri = page.getByTestId("inspector-uri");
  await uri.fill("not a uri");
  await expect(page.getByTestId("inspector-uri-error")).toContainText(/scheme|whitespace/i);
  await expect(page.getByTestId("toolbar-save-as")).toBeDisabled();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("status-message")).toHaveText("Updated title");
  await page.keyboard.press("Escape");
  await expect(uri).toHaveValue("https://example.com/zebra");
  await expect(page.getByTestId("inspector-uri-error")).toHaveCount(0);
  await expect(page.getByTestId("toolbar-save-as")).toBeEnabled();

  await uri.fill("https://example.org/edited");
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("status-message")).toHaveText("Updated uri");
  await expect(uri).toHaveValue("https://example.org/edited");

  const tagsInput = page.getByTestId("inspector-tags");
  await tagsInput.fill("zeta");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("inspector-tags-chip-zeta")).toBeVisible();
  await expect(page.getByTestId("status-message")).toHaveText("Updated tags");
  await tagsInput.fill("beta");
  await page.keyboard.press(",");
  await expect(page.getByTestId("inspector-tags-chip-beta")).toBeVisible();
  await expect(page.getByTestId("inspector-tags-chip-work")).toBeVisible();
  await page.getByRole("button", { name: "Remove tag work" }).click();
  await expect(page.getByTestId("inspector-tags-chip-work")).toHaveCount(0);
  // Removed tag is suggested from the document vocabulary; existing tags are not.
  await expect(page.locator('#inspector-tag-suggestions option[value="work"]')).toHaveCount(1);
  await expect(page.locator('#inspector-tag-suggestions option[value="alpha"]')).toHaveCount(0);
  await tagsInput.click();
  await page.keyboard.press("Backspace");
  await expect(page.getByTestId("inspector-tags-chip-zeta")).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("inspector-tags-chip-alpha")).toBeVisible();
  await expect(page.getByTestId("inspector-tags-chip-beta")).toBeVisible();

  // Undo/redo the last tag edit from the tree (away from text-input focus).
  await page.getByTestId(`tree-row-left-${AAAA}`).click();
  await page.keyboard.press("Control+z");
  await expect(page.getByTestId("status-message")).toHaveText("Undo: Edit tags");
  await expect(page.getByTestId("inspector-tags-chip-zeta")).toBeVisible();
  await page.keyboard.press("Control+Shift+z");
  await expect(page.getByTestId("status-message")).toHaveText("Redo: Edit tags");
  await expect(page.getByTestId("inspector-tags-chip-zeta")).toHaveCount(0);

  await page.getByTestId("toolbar-save-as").click();
  await expect(page.getByTestId("status-message")).toContainText("Saved 2-space indented copy");
  const savedContent = await page.evaluate(
    () => window.__FBM_FAKE__?.saved?.[0]?.content ?? "",
  );
  expect(savedContent.endsWith("\n")).toBe(true);
  const savedDoc = JSON.parse(savedContent) as Record<string, unknown>;
  const savedBookmark = findNode(savedDoc, AAAA)!;
  expect(savedBookmark.title).toBe("Zebra Edited");
  expect(savedBookmark.uri).toBe("https://example.org/edited");
  expect(savedBookmark.tags).toBe("alpha,beta");
  expect(Number(savedBookmark.lastModified)).toBeGreaterThan(Number(savedBookmark.dateAdded));
  const savedMenu = findNode(savedDoc, MENU)!;
  expect(Number(savedMenu.lastModified)).toBeGreaterThan(1000);
  expect(findNode(savedDoc, "cccccccccccc")!.unknownField).toEqual({ nested: [1, 2, 3] });
  expect(savedDoc.children).toHaveLength(4);
});

test("repairs a damaged backup through raw occurrences, targeted fields, explicit offers and projection", async ({
  page,
}) => {
  const doc = cloneJson(createValidPlacesDoc()) as Record<string, unknown>;
  const menu = findChild(doc, "menu________")!;
  const bookmark = (menu.children as Record<string, unknown>[])[0];
  delete bookmark.guid;
  delete bookmark.id;
  bookmark.uri = "not a uri";
  bookmark.tags = "a,,b";
  await injectFixture(page, doc);

  await page.goto("/");
  await page.getByTestId("toolbar-open").click();
  await expect(page.getByTestId("status-message")).toContainText(/repair mode/i);
  await expect(page.getByTestId("repair-panel")).toBeVisible();
  await expect(page.getByTestId("repair-heading")).toContainText(/Repair mode — 4 errors/);
  const issues = page.getByTestId("repair-issues");
  await expect(issues).toContainText("missing-guid");
  await expect(issues).toContainText("missing-id");
  await expect(issues).toContainText("invalid-uri");
  await expect(issues).toContainText("invalid-tags");
  await expect(page.getByTestId("toolbar-save-as")).toBeDisabled();
  await expect(page.getByTestId("repair-occurrence-occ-0")).toBeVisible();

  // Targeted raw field edit fixes the invalid URI.
  const repairUri = page.getByTestId("repair-uri");
  await expect(repairUri).toHaveValue("not a uri");
  await expect(page.getByTestId("repair-uri-error")).toBeVisible();
  await repairUri.fill("https://fixed.example/");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("status-message")).toHaveText("Updated uri");
  await expect(issues).not.toContainText("invalid-uri");

  // Explicit repair offer, plus repair-mode undo/redo.
  await page.getByRole("button", { name: /Apply repair:.*guid/i }).click();
  await expect(issues).not.toContainText("missing-guid");
  await page.keyboard.press("Control+z");
  await expect(page.getByTestId("status-message")).toContainText(/^Undo:/);
  await expect(issues).toContainText("missing-guid");
  await page.keyboard.press("Control+Shift+z");
  await expect(page.getByTestId("status-message")).toContainText(/^Redo:/);
  await expect(issues).not.toContainText("missing-guid");

  await page.getByRole("button", { name: /Apply repair: Canonicalize tags/i }).click();
  await expect(issues).not.toContainText("invalid-tags");
  await page.getByRole("button", { name: /Apply repair:.*id/i }).click();

  await expect(page.getByTestId("repair-panel")).toHaveCount(0);
  await expect(page.getByTestId("pane-left")).toBeVisible();
  await expect(page.getByTestId("status-message")).toContainText("Repair complete");
  await expect(page.getByTestId("status-counts")).toContainText("9 nodes");
  await expect(page.getByTestId("repair-status")).toHaveCount(0);
  await expect(page.getByTestId("toolbar-save-as")).toBeEnabled();

  await expand(page, "left", MENU);
  await page.getByTestId("pane-left").getByText("Menu bookmark").click();
  await expect(page.getByTestId("inspector-uri")).toHaveValue("https://fixed.example/");
  await expect(page.getByTestId("inspector-tags-chip-a")).toBeVisible();
  await expect(page.getByTestId("inspector-tags-chip-b")).toBeVisible();

  await page.getByTestId("toolbar-save-as").click();
  await expect(page.getByTestId("status-message")).toContainText("Saved 2-space indented copy");
  const savedContent = await page.evaluate(
    () => window.__FBM_FAKE__?.saved?.[0]?.content ?? "",
  );
  const reloaded = loadPlacesBackup(savedContent);
  expect(reloaded.status).toBe("ok");
  if (reloaded.status !== "ok") return;
  expect(reloaded.validation.errors).toEqual([]);
  const repaired = findNode(JSON.parse(savedContent), Object.keys(reloaded.document.nodes).find(
    (id) =>
      reloaded.document.nodes[id].raw.title === "Menu bookmark",
  )!);
  expect(String(repaired!.guid)).toMatch(/^[A-Za-z0-9_-]{12}$/);
  expect(typeof repaired!.id).toBe("number");
  expect(repaired!.uri).toBe("https://fixed.example/");
  expect(repaired!.tags).toBe("a,b");
});

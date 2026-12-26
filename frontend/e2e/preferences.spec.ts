import { expect, test, type Page } from "@playwright/test";
import { MINIMAL_PLACES_BACKUP } from "../src/schema/places/fixtures/minimal";

async function openApp(page: Page) {
  await page.goto("/");
  await expect(page.getByTestId("app-shell")).toBeVisible();
  await page.getByTestId("toolbar-open").click();
  await expect(page.getByTestId("status-message")).toContainText("Opened");
}

async function cssVariable(page: Page, name: string): Promise<string> {
  return page.evaluate(
    (variable) => getComputedStyle(document.documentElement).getPropertyValue(variable).trim(),
    name,
  );
}

async function rowHeight(page: Page, rowId: string): Promise<number> {
  const box = await page.getByTestId(`tree-row-left-${rowId}`).boundingBox();
  if (!box) throw new Error(`row ${rowId} has no bounding box`);
  return box.height;
}

test("Preferences dialog scales the UI live and applies linearized Save As", async ({
  page,
}) => {
  await openApp(page);
  expect(await cssVariable(page, "--font-size-ui")).toBe("14px");
  expect(await rowHeight(page, "menu________")).toBeCloseTo(26, 0);

  // Open from File menu, with shortcut hint and classic group boxes.
  await page.getByTestId("menu-trigger-file").click();
  const item = page.getByTestId("menu-item-preferences.open");
  await expect(item).toContainText("Preferences…");
  await expect(item).toContainText("Ctrl+,");
  await item.click();
  const dialog = page.getByTestId("preferences-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("role", "dialog");
  await expect(dialog).toHaveAttribute("aria-modal", "true");
  await expect(page.getByRole("group", { name: "Appearance" })).toBeVisible();
  await expect(page.getByRole("group", { name: "File saving" })).toBeVisible();
  await expect(page.getByTestId("preferences-font-size")).toBeFocused();
  await expect(page.getByTestId("preferences-preview")).toContainText(
    "Preview: Bookmarks Menu · 5,190 nodes",
  );
  await expect(page.getByTestId("preferences-save-format-indented")).toBeChecked();
  await expect(page.getByTestId("preferences-save-format-linearized")).not.toBeChecked();

  // Change font size live; both CSS metrics and rendered row height scale.
  await page.getByTestId("preferences-font-size").selectOption("18");
  await expect.poll(() => cssVariable(page, "--font-size-ui")).toBe("18px");
  expect(await cssVariable(page, "--row-height")).toBe("33px");
  expect(await rowHeight(page, "menu________")).toBeCloseTo(33, 0);
  const dialogBox = await dialog.boundingBox();
  if (!dialogBox) throw new Error("preferences dialog missing");
  expect(dialogBox.y).toBeGreaterThanOrEqual(0);
  expect(dialogBox.y + dialogBox.height).toBeLessThanOrEqual(900);
  expect(
    await page.evaluate(() => JSON.parse(window.__FBM_FAKE__!.readPreferences()!).appearance.fontSize),
  ).toBe(18);

  // Escape closes and restores focus to the menu trigger opener.
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.getAttribute("data-testid")))
    .toBe("menu-trigger-file");

  // Shortcut opens from the tree; the Theme control is available in Appearance.
  await page.getByTestId("pane-left").getByRole("tree").focus();
  await page.keyboard.press("Control+,");
  await expect(dialog).toBeVisible();
  await expect(page.getByTestId("preferences-theme")).toHaveValue("system");
  // Focus trap stays inside the dialog.
  await page.keyboard.press("Shift+Tab");
  await expect
    .poll(() =>
      page.evaluate(() => Boolean(document.activeElement?.closest('[data-testid="preferences-dialog"]'))),
    )
    .toBe(true);
  await page.keyboard.press("Tab");
  await expect
    .poll(() =>
      page.evaluate(() => Boolean(document.activeElement?.closest('[data-testid="preferences-dialog"]'))),
    )
    .toBe(true);

  // Switching format persists immediately without dirtying/rewriting the doc.
  await page.getByTestId("preferences-save-format-linearized").check();
  await expect
    .poll(() =>
      page.evaluate(() => JSON.parse(window.__FBM_FAKE__!.readPreferences()!).save.format),
    )
    .toBe("linearized");
  expect(
    await page.evaluate(() => window.__FBM_FAKE__!.saved.length),
  ).toBe(0);
  await expect(page.getByTestId("dirty-marker")).toHaveCount(0);
  await page.getByTestId("preferences-close").click();
  await expect(dialog).toHaveCount(0);

  // Edit and Save As: linearized content is single-line with trailing newline.
  await page.getByTestId("tree-row-left-menu________").getByRole("button").click();
  await page.getByTestId("tree-row-left-KqtHyRpn9LM4").click();
  const title = page.getByTestId("inspector-title");
  await title.fill("Linearized E2E");
  await title.press("Enter");
  await expect(page.getByTestId("dirty-marker")).toBeVisible();
  await page.getByTestId("toolbar-save-as").click();
  await expect(page.getByTestId("status-message")).toContainText("Saved linearized copy");
  const saved = await page.evaluate(() => window.__FBM_FAKE__!.saved);
  expect(saved).toHaveLength(1);
  expect(saved[0].content.endsWith("\n")).toBe(true);
  expect(saved[0].content.slice(0, -1)).not.toContain("\n");
  expect(saved[0].content).toContain('"title":"Linearized E2E"');
  expect(await rowHeight(page, "menu________")).toBeCloseTo(33, 0);
});

test("default indented Save As remains 2-space formatted", async ({ page }) => {
  await openApp(page);
  await page.getByTestId("toolbar-save-as").click();
  await expect(page.getByTestId("status-message")).toContainText(
    "Saved 2-space indented copy",
  );
  const saved = await page.evaluate(() => window.__FBM_FAKE__!.saved);
  expect(saved).toHaveLength(1);
  expect(saved[0].content).toBe(`${JSON.stringify(MINIMAL_PLACES_BACKUP, null, 2)}\n`);
});

test("loads seeded preferences at bootstrap and warns on malformed preferences", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.__FBM_FAKE_PREFERENCES__ = JSON.stringify({
      version: 1,
      appearance: { fontSize: 18, theme: "dark" },
      save: { format: "linearized" },
    });
  });
  await page.goto("/");
  await expect(page.getByTestId("app-shell")).toBeVisible();
  expect(await cssVariable(page, "--font-size-ui")).toBe("18px");
  expect(await cssVariable(page, "--row-height")).toBe("33px");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

  await page.getByTestId("toolbar-open").focus();
  await page.keyboard.press("Control+,");
  await expect(page.getByTestId("preferences-font-size")).toHaveValue("18");
  await expect(page.getByTestId("preferences-save-format-linearized")).toBeChecked();
  await page.keyboard.press("Escape");
  // The reserved theme value is preserved when persisting another change.
  await page.getByTestId("toolbar-open").focus();
  await page.keyboard.press("Control+,");
  await page.getByTestId("preferences-font-size").selectOption("12");
  await expect
    .poll(() =>
      page.evaluate(() => JSON.parse(window.__FBM_FAKE__!.readPreferences()!).appearance.theme),
    )
    .toBe("dark");
});

test("malformed preferences fall back to defaults with a warning", async ({ page }) => {
  await page.addInitScript(() => {
    window.__FBM_FAKE_PREFERENCES__ = "{not json";
  });
  await page.goto("/");
  await expect(page.getByTestId("app-shell")).toBeVisible();
  await expect(page.getByTestId("status-message")).toContainText(
    "Preferences could not be read; using defaults.",
  );
  expect(await cssVariable(page, "--font-size-ui")).toBe("14px");
  expect(await cssVariable(page, "--row-height")).toBe("26px");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});

test("Theme preference switches live between system, light and dark and persists", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await openApp(page);
  // Default "system" resolves to the emulated OS dark scheme.
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

  await page.getByTestId("toolbar-open").focus();
  await page.keyboard.press("Control+,");
  const theme = page.getByTestId("preferences-theme");
  await expect(theme).toHaveValue("system");

  // Explicit light overrides the dark OS preference.
  await theme.selectOption("light");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect
    .poll(() =>
      page.evaluate(() => JSON.parse(window.__FBM_FAKE__!.readPreferences()!).appearance.theme),
    )
    .toBe("light");
  await expect(page.getByTestId("preferences-preview")).toBeVisible();

  // Explicit dark.
  await theme.selectOption("dark");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect
    .poll(() =>
      page.evaluate(() => JSON.parse(window.__FBM_FAKE__!.readPreferences()!).appearance.theme),
    )
    .toBe("dark");

  // Back to system: follows the OS preference live when it changes.
  await theme.selectOption("system");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect
    .poll(() =>
      page.evaluate(() => JSON.parse(window.__FBM_FAKE__!.readPreferences()!).appearance.theme),
    )
    .toBe("system");
});

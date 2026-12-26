import { expect, test } from "@playwright/test";
import { MINIMAL_PLACES_BACKUP } from "../src/schema/places/fixtures/minimal";

test("Milestone 3 shell: open, tree selection, keyboard, inspector, Save As, About and menus", async ({
  page,
}) => {
  const requestedUrls: string[] = [];
  page.on("request", (request) => requestedUrls.push(request.url()));

  await page.goto("/");
  await expect(page.getByTestId("menubar")).toBeVisible();
  await expect(page.getByTestId("toolbar")).toBeVisible();
  await expect(page.getByTestId("status-message")).toHaveText("Ready");
  await expect(page.getByTestId("toolbar-save")).toBeDisabled();
  await expect(page.getByTestId("toolbar-save-as")).toBeDisabled();
  await expect(page.getByTestId("pane-left")).toBeVisible();
  await expect(page.getByTestId("pane-right")).toBeVisible();
  await expect(page.getByTestId("inspector")).toBeVisible();
  await expect(page.getByTestId("inspector-empty")).toContainText("Select a single item to edit");

  await page.getByTestId("toolbar-open").click();
  await expect(page.getByTestId("status-message")).toContainText("Opened /virtual/bookmarks-2026-12-26.json");
  await expect(page).toHaveTitle("fbm — bookmarks-2026-12-26.json");
  await expect(page.getByTestId("status-counts")).toContainText(
    "9 nodes · 6 folders · 2 bookmarks · 1 separator",
  );
  await expect(page.getByTestId("status-file")).toContainText("bookmarks-2026-12-26.json");
  await expect(page.getByTestId("status-selection")).toContainText("Left: none");
  await expect(page.getByTestId("toolbar-save")).toBeDisabled();
  await expect(page.getByTestId("toolbar-save-as")).toBeEnabled();

  const leftPane = page.getByTestId("pane-left");
  const rightPane = page.getByTestId("pane-right");
  await expect(leftPane.getByRole("treeitem")).toHaveCount(4);
  await expect(rightPane.getByRole("treeitem")).toHaveCount(4);
  await expect(leftPane.getByRole("treeitem", { name: "Bookmarks Menu" })).toBeVisible();
  await expect(leftPane.getByRole("treeitem", { name: "Bookmarks Toolbar" })).toBeVisible();
  await expect(leftPane.getByRole("treeitem", { name: "Other Bookmarks" })).toBeVisible();
  await expect(leftPane.getByRole("treeitem", { name: "Mobile Bookmarks" })).toBeVisible();

  // Expand the menu in the left pane only through its chevron.
  await page.getByTestId("tree-row-left-menu________").getByRole("button").click();
  await expect(leftPane.getByRole("treeitem")).toHaveCount(6);
  await expect(rightPane.getByRole("treeitem")).toHaveCount(4);
  await expect(leftPane.getByText("Mozilla Firefox")).toBeVisible();
  await expect(leftPane.getByText("Separator")).toBeVisible();
  // Chevron click did not select the row.
  await expect(page.getByTestId("tree-row-left-menu________")).not.toHaveAttribute(
    "data-selected",
    "true",
  );
  await expect(page.getByTestId("status-selection")).toContainText("Left: none");

  // Select a row and check the inspector and status.
  await page.getByTestId("tree-row-left-KqtHyRpn9LM4").click();
  await expect(page.getByTestId("tree-row-left-KqtHyRpn9LM4")).toHaveAttribute(
    "data-selected",
    "true",
  );
  await expect(page.getByTestId("status-selection")).toContainText("Left: 1 selected");
  await expect(page.getByTestId("inspector-title")).toHaveValue("Mozilla Firefox");
  await expect(page.getByTestId("inspector-title")).not.toHaveAttribute("readonly", "");

  // Shift-click extends a range over visible rows.
  await page.getByTestId("tree-row-left-sep_________").click({ modifiers: ["Shift"] });
  await expect(page.getByTestId("status-selection")).toContainText("Left: 2 selected");
  await expect(page.getByTestId("inspector-multi")).toContainText("2 items selected");

  // Keyboard: double-click folder expands; Escape clears selection.
  await page.getByTestId("tree-row-left-KqtHyRpn9LM4").dblclick();
  await expect(page.getByTestId("tree-row-left-KqtHyRpn9LM4")).toHaveAttribute(
    "data-expanded",
    "true",
  );
  await expect(leftPane.getByText("Firefox Help & Tips")).toBeVisible();

  // Select single and F2 focuses the inspector title field.
  await page.getByTestId("tree-row-left-KqtHyRpn9LM4").click();
  await page.keyboard.press("F2");
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.getAttribute("data-testid")))
    .toBe("inspector-title");

  // Escape in tree clears selection (move focus to tree first).
  await page.getByTestId("tree-row-left-KqtHyRpn9LM4").click();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("status-selection")).toContainText("Left: none");
  await expect(page.getByTestId("inspector-empty")).toBeVisible();

  // Tab switches active pane and focus.
  await page.getByTestId("tree-row-left-menu________").click();
  await page.keyboard.press("Tab");
  await expect(rightPane).toHaveAttribute("data-active", "true");
  await expect(leftPane).not.toHaveAttribute("data-active", "true");
  await expect(page.getByTestId("status-selection")).toContainText("Right: none");
  await expect
    .poll(() => page.evaluate(() => Boolean(document.activeElement?.closest('[data-pane-tree="right"]'))))
    .toBe(true);
  await page.keyboard.press("Tab");
  await expect(leftPane).toHaveAttribute("data-active", "true");

  // Save As writes 2-space indented serialized output to the fake provider.
  await page.getByTestId("toolbar-save-as").click();
  await expect(page.getByTestId("status-message")).toContainText("Saved 2-space indented copy");
  const saved = await page.evaluate(() => window.__FBM_FAKE__?.saved ?? []);
  expect(saved).toHaveLength(1);
  expect(saved[0].path).toBe("/virtual/bookmarks-copy.json");
  expect(saved[0].content).toBe(JSON.stringify(MINIMAL_PLACES_BACKUP, null, 2) + "\n");

  // Menu disabled-state sync and Help/About dialog.
  await page.getByTestId("menu-trigger-file").click();
  await expect(page.getByTestId("menu-file")).toBeVisible();
  await expect(page.getByTestId("menu-item-file.save")).toBeDisabled();
  await expect(page.getByTestId("menu-item-file.saveAs")).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("menu-file")).toHaveCount(0);
  await page.getByTestId("menu-trigger-help").click();
  await page.getByTestId("menu-item-help.about").click();
  await expect(page.getByTestId("about-dialog")).toBeVisible();
  await expect(page.getByTestId("about-ok")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("about-dialog")).toHaveCount(0);

  // Splitter drag and double-click reset.
  const splitter = page.getByTestId("splitter");
  const box = await splitter.boundingBox();
  if (!box) throw new Error("splitter missing");
  await expect(splitter).toHaveAttribute("aria-valuenow", "50");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  const dragged = await splitter.getAttribute("aria-valuenow");
  expect(Number(dragged)).toBeGreaterThan(50);
  await splitter.dblclick();
  await expect(splitter).toHaveAttribute("aria-valuenow", "50");

  for (const url of requestedUrls) {
    expect(url.startsWith("http://127.0.0.1:4173/")).toBe(true);
  }
});

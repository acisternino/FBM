import { expect, test, type Page } from "@playwright/test";

const MENU = "menu________";
const FOLDER = "KqtHyRpn9LM4";
const NESTED = "h0AbCdEfGh12";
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

async function center(page: Page, pane: "left" | "right", rowId: string) {
  const box = await page.getByTestId(`tree-row-${pane}-${rowId}`).boundingBox();
  if (!box) throw new Error(`row ${pane}/${rowId} has no box`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, box };
}

async function drag(
  page: Page,
  opts: {
    pane: "left" | "right";
    rowId: string;
    targetPane: "left" | "right";
    targetId: string;
    zone: "before" | "into" | "after";
    holdMs?: number;
    beforeDrop?: () => Promise<void>;
  },
) {
  const source = await center(page, opts.pane, opts.rowId);
  const target = await center(page, opts.targetPane, opts.targetId);
  const targetY =
    opts.zone === "before"
      ? target.box.y + target.box.height * 0.15
      : opts.zone === "after"
        ? target.box.y + target.box.height * 0.85
        : target.box.y + target.box.height * 0.5;
  await page.mouse.move(source.x, source.y);
  await page.mouse.down();
  await page.mouse.move(target.x, targetY, { steps: 8 });
  if (opts.holdMs) await page.waitForTimeout(opts.holdMs);
  if (opts.beforeDrop) await opts.beforeDrop();
  const preview = page.getByTestId("dnd-drag-preview");
  const previewCount = await preview.count();
  const previewMode = previewCount ? await preview.getAttribute("data-mode") : null;
  const previewItems = previewCount
    ? Number(await preview.getAttribute("data-count"))
    : null;
  await page.mouse.up();
  return { previewCount, previewMode, previewItems };
}

test("pointer DnD reorders rows before a folder, with undo and redo", async ({ page }) => {
  await openApp(page);
  await expand(page, "left", MENU);
  expect(await rowIds(page, "left")).toEqual([
    MENU,
    FOLDER,
    SEP,
    TOOLBAR,
    UNFILED,
    MOBILE,
  ]);

  const result = await drag(page, {
    pane: "left",
    rowId: SEP,
    targetPane: "left",
    targetId: FOLDER,
    zone: "before",
    beforeDrop: async () => {
      await expect(
        page.getByTestId(`tree-row-left-${FOLDER}`),
      ).toHaveAttribute("data-drop-zone", "before");
      await expect(page.getByTestId("dnd-drag-preview")).toHaveAttribute(
        "data-mode",
        "move",
      );
    },
  });
  expect(result).toMatchObject({ previewCount: 1, previewMode: "move", previewItems: 1 });
  expect(await rowIds(page, "left")).toEqual([
    MENU,
    SEP,
    FOLDER,
    TOOLBAR,
    UNFILED,
    MOBILE,
  ]);
  await expect(page.getByTestId("status-message")).toHaveText("Moved 1 item");
  await expect(page.getByTestId("dirty-marker")).toBeVisible();
  await expect(page.getByTestId("dnd-drag-preview")).toHaveCount(0);

  await page.keyboard.press("Control+z");
  await expect(page.getByTestId("status-message")).toHaveText("Undo: Move");
  expect(await rowIds(page, "left")).toEqual([
    MENU,
    FOLDER,
    SEP,
    TOOLBAR,
    UNFILED,
    MOBILE,
  ]);
  await page.keyboard.press("Control+Shift+z");
  await expect(page.getByTestId("status-message")).toHaveText("Redo: Move");
  expect(await rowIds(page, "left")).toEqual([
    MENU,
    SEP,
    FOLDER,
    TOOLBAR,
    UNFILED,
    MOBILE,
  ]);
});

test("hover-to-expand reveals children and cross-pane move selects in the destination", async ({
  page,
}) => {
  await openApp(page);
  await expand(page, "left", MENU);
  await expand(page, "right", MENU);
  expect(await rowIds(page, "right")).toEqual([
    MENU,
    FOLDER,
    SEP,
    TOOLBAR,
    UNFILED,
    MOBILE,
  ]);

  // Hover-to-expand cancels when leaving the into zone or cancelling the drag.
  const sepCenter = await center(page, "left", SEP);
  const folderCenter = await center(page, "right", FOLDER);
  const toolbarCenter = await center(page, "right", TOOLBAR);
  await page.mouse.move(sepCenter.x, sepCenter.y);
  await page.mouse.down();
  await page.mouse.move(folderCenter.x, folderCenter.y, { steps: 6 });
  await page.waitForTimeout(150);
  await page.mouse.move(toolbarCenter.x, toolbarCenter.y, { steps: 6 });
  await page.waitForTimeout(450);
  await expect(page.getByTestId(`tree-row-right-${FOLDER}`)).toHaveAttribute(
    "data-expanded",
    "false",
  );
  await page.mouse.move(folderCenter.x, folderCenter.y, { steps: 6 });
  await page.waitForTimeout(150);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await page.waitForTimeout(450);
  await expect(page.getByTestId(`tree-row-right-${FOLDER}`)).toHaveAttribute(
    "data-expanded",
    "false",
  );
  await expect(page.getByTestId(`tree-row-right-${NESTED}`)).toHaveCount(0);
  await expect(page.getByTestId("dirty-marker")).toHaveCount(0);

  await drag(page, {
    pane: "left",
    rowId: SEP,
    targetPane: "right",
    targetId: FOLDER,
    zone: "into",
    holdMs: 650,
    beforeDrop: async () => {
      // Hover-expand is view-only and reveals the collapsed folder's child.
      await expect(page.getByTestId(`tree-row-right-${FOLDER}`)).toHaveAttribute(
        "data-expanded",
        "true",
      );
      await expect(page.getByTestId(`tree-row-right-${NESTED}`)).toBeVisible();
      await expect(page.getByTestId(`tree-row-right-${FOLDER}`)).toHaveClass(
        /drop-into/,
      );
    },
  });

  await expect(page.getByTestId("status-message")).toHaveText("Moved 1 item");
  expect(await rowIds(page, "right")).toEqual([
    MENU,
    FOLDER,
    NESTED,
    SEP,
    TOOLBAR,
    UNFILED,
    MOBILE,
  ]);
  expect(await rowIds(page, "left")).toEqual([MENU, FOLDER, TOOLBAR, UNFILED, MOBILE]);
  await expect(page.getByTestId("pane-right")).toHaveAttribute("data-active", "true");
  await expect(page.getByTestId(`tree-row-right-${SEP}`)).toHaveAttribute(
    "data-selected",
    "true",
  );
  await expect(page.getByTestId("status-selection")).toContainText("Right: 1 selected");
});

test("multi-selection copy drag prunes payload and honors Ctrl copy modifier", async ({
  page,
}) => {
  await openApp(page);
  await expand(page, "left", MENU);
  await expand(page, "right", MENU);
  await page.getByTestId(`tree-row-left-${FOLDER}`).click();
  await page
    .getByTestId(`tree-row-left-${SEP}`)
    .click({ modifiers: ["Control"] });
  await expect(page.getByTestId("status-selection")).toContainText("Left: 2 selected");

  await page.keyboard.down("Control");
  try {
    const result = await drag(page, {
      pane: "left",
      rowId: FOLDER,
      targetPane: "right",
      targetId: MENU,
      zone: "into",
      beforeDrop: async () => {
        await expect(page.getByTestId("dnd-drag-preview")).toHaveAttribute(
          "data-mode",
          "copy",
        );
        await expect(page.getByTestId("dnd-drag-preview")).toHaveAttribute(
          "data-count",
          "2",
        );
        await expect(page.getByTestId("dnd-drag-preview")).toContainText("2 items");
        await expect(
          page.getByTestId(`tree-row-right-${MENU}`),
        ).toHaveAttribute("data-drop-zone", "into");
      },
    });
    expect(result).toMatchObject({ previewCount: 1, previewMode: "copy", previewItems: 2 });
  } finally {
    await page.keyboard.up("Control");
  }

  await expect(page.getByTestId("status-message")).toHaveText("Copied 2 items");
  await expect(page.getByTestId("pane-right")).toHaveAttribute("data-active", "true");
  // Original source rows remain; the copied folder/separator are fresh ids
  // appended to the shared menu folder and visible in both panes.
  const leftIds = await rowIds(page, "left");
  expect(leftIds.slice(0, 3)).toEqual([MENU, FOLDER, SEP]);
  expect(leftIds.slice(-3)).toEqual([TOOLBAR, UNFILED, MOBILE]);
  expect(leftIds[3]).not.toBe(FOLDER);
  expect(leftIds[4]).not.toBe(SEP);
  const rightIds = await rowIds(page, "right");
  expect(rightIds).toHaveLength(8);
  expect(rightIds.slice(0, 3)).toEqual([MENU, FOLDER, SEP]);
  expect(rightIds[3]).not.toBe(FOLDER);
  expect(rightIds[4]).not.toBe(SEP);
  expect(rightIds.slice(-3)).toEqual([TOOLBAR, UNFILED, MOBILE]);
  await expect(page.getByTestId("status-counts")).toContainText("12 nodes");
  await expect(page.getByTestId("status-selection")).toContainText("Right: 2 selected");
  // Ctrl-click on a selected row still toggles selection when no drag occurs.
  await page
    .getByTestId(`tree-row-left-${SEP}`)
    .click({ modifiers: ["Control"] });
  await expect(page.getByTestId("status-selection")).toContainText("Left: 1 selected");
});

test("D14 rejects a move with visible reason, built-ins cannot drag, Esc cancels, auto-scroll scrolls", async ({
  page,
}) => {
  await openApp(page);
  await expand(page, "left", MENU);
  await expand(page, "left", UNFILED);

  // Dragging the last child out of Other Bookmarks is rejected (D14).
  const blocked = await drag(page, {
    pane: "left",
    rowId: UNFILED_BOOKMARK,
    targetPane: "right",
    targetId: TOOLBAR,
    zone: "into",
    beforeDrop: async () => {
      await expect(page.getByTestId("dnd-drag-preview").locator(".dnd-reason")).toContainText(
        "Other Bookmarks",
      );
      await expect(
        page.getByTestId(`tree-row-right-${TOOLBAR}`),
      ).not.toHaveAttribute("data-drop-zone", /.*/);
    },
  });
  expect(blocked.previewCount).toBe(1);
  await expect(page.getByTestId("status-message")).toContainText(
    "Drop rejected: Cannot empty the built-in root \"Other Bookmarks\".",
  );
  await expect(page.getByTestId("dirty-marker")).toHaveCount(0);
  expect(await rowIds(page, "left")).toEqual([
    MENU,
    FOLDER,
    SEP,
    TOOLBAR,
    UNFILED,
    UNFILED_BOOKMARK,
    MOBILE,
  ]);

  // Pressing and dragging a built-in root never starts a drag.
  const menuBox = await center(page, "left", MENU);
  const mobileBox = await center(page, "right", MOBILE);
  await page.mouse.move(menuBox.x, menuBox.y);
  await page.mouse.down();
  await page.mouse.move(mobileBox.x, mobileBox.y, { steps: 6 });
  await expect(page.getByTestId("dnd-drag-preview")).toHaveCount(0);
  await page.mouse.up();
  await expect(page.getByTestId("status-message")).not.toContainText("Moved");

  // Esc cancels an active drag without mutating the document.
  const source = await center(page, "left", SEP);
  const target = await center(page, "right", MOBILE);
  await page.mouse.move(source.x, source.y);
  await page.mouse.down();
  await page.mouse.move(target.x, target.y, { steps: 6 });
  await expect(page.getByTestId("dnd-drag-preview")).toBeVisible();
  await expect(page.getByTestId(`tree-row-right-${MOBILE}`)).toHaveClass(/drop-into/);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("dnd-drag-preview")).toHaveCount(0);
  await expect(page.getByTestId("status-message")).toHaveText("Drag cancelled");
  await page.mouse.up();
  await expect(page.getByTestId("dirty-marker")).toHaveCount(0);

  // Auto-scroll near the pane edge while dragging in a short viewport.
  await page.setViewportSize({ width: 1000, height: 230 });
  await expand(page, "left", FOLDER);
  const scroll = page.getByTestId("pane-scroll-left");
  const scrollBox = await scroll.boundingBox();
  if (!scrollBox) throw new Error("left scroll area missing");
  const start = await center(page, "left", SEP);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(
    scrollBox.x + scrollBox.width / 2,
    scrollBox.y + scrollBox.height - 4,
    { steps: 6 },
  );
  await expect(page.getByTestId("dnd-drag-preview")).toBeVisible();
  await expect
    .poll(async () => scroll.evaluate((el) => el.scrollTop), { timeout: 2000 })
    .toBeGreaterThan(0);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(page.getByTestId("dnd-drag-preview")).toHaveCount(0);
});

test("Alt+Up/Down reorders the selection from the keyboard", async ({ page }) => {
  await openApp(page);
  await expand(page, "left", MENU);
  await page.getByTestId(`tree-row-left-${SEP}`).click();
  await page.keyboard.press("Alt+ArrowUp");
  await expect(page.getByTestId("status-message")).toHaveText("Moved 1 item up");
  expect(await rowIds(page, "left")).toEqual([
    MENU,
    SEP,
    FOLDER,
    TOOLBAR,
    UNFILED,
    MOBILE,
  ]);
  await expect(page.getByTestId(`tree-row-left-${SEP}`)).toHaveAttribute(
    "data-selected",
    "true",
  );
  await page.keyboard.press("Alt+ArrowDown");
  await expect(page.getByTestId("status-message")).toHaveText("Moved 1 item down");
  expect(await rowIds(page, "left")).toEqual([
    MENU,
    FOLDER,
    SEP,
    TOOLBAR,
    UNFILED,
    MOBILE,
  ]);
  await page.keyboard.press("Alt+ArrowDown");
  await expect(page.getByTestId("status-message")).toHaveText(
    "Already at the bottom of the folder.",
  );
});

test("pressing/releasing Ctrl mid-drag updates the effective copy mode", async ({ page }) => {
  await openApp(page);
  await expand(page, "left", MENU);
  await page.getByTestId(`tree-row-left-${SEP}`).click();
  const source = await center(page, "left", SEP);
  const target = await center(page, "right", MOBILE);

  await page.mouse.move(source.x, source.y);
  await page.mouse.down();
  await page.mouse.move(target.x, target.y, { steps: 6 });
  const preview = page.getByTestId("dnd-drag-preview");
  await expect(preview).toHaveAttribute("data-mode", "move");
  await page.keyboard.down("Control");
  await expect(preview).toHaveAttribute("data-mode", "copy");
  await expect(page.getByTestId(`tree-row-right-${MOBILE}`)).toHaveClass(/drop-into/);
  await page.keyboard.up("Control");
  await expect(preview).toHaveAttribute("data-mode", "move");
  await page.keyboard.down("Control");
  await expect(preview).toHaveAttribute("data-mode", "copy");
  await page.mouse.up();
  await page.keyboard.up("Control");

  await expect(page.getByTestId("status-message")).toHaveText("Copied 1 item");
  await expect(page.getByTestId("status-counts")).toContainText("10 nodes");
  await expect(page.getByTestId("pane-right")).toHaveAttribute("data-active", "true");
  // Source separator stays in the menu; copied items are fresh and selected.
  const leftIds = await rowIds(page, "left");
  expect(leftIds.slice(0, 4)).toEqual([MENU, FOLDER, SEP, TOOLBAR]);
  await expect(page.getByTestId("status-selection")).toContainText("Right: 1 selected");
});

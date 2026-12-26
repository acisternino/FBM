import { expect, test, type Locator, type Page } from "@playwright/test";

async function openSpike(page: Page) {
  await page.goto("/");
  await page.getByTestId("toggle-spike-button").click();
  await expect(page.getByTestId("dnd-spike")).toBeVisible();
  await expect(page.getByTestId("pane-left")).toBeVisible();
  await page.getByTestId("dnd-spike").scrollIntoViewIfNeeded();
}

function row(page: Page, pane: "left" | "right", id: string): Locator {
  return page.locator(`[data-spike-row="${id}"][data-pane="${pane}"]`);
}

async function rowBox(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("row is not visible");
  return box;
}

async function dragSteps(
  page: Page,
  source: Locator,
  targetX: number,
  targetY: number,
  opts?: { holdMs?: number, steps?: number },
) {
  const sb = await rowBox(source);
  const grabX = sb.x + Math.min(sb.width - 30, 160);
  await page.mouse.move(grabX, sb.y + sb.height / 2);
  await page.mouse.down();
  await page.mouse.move(grabX + 15, sb.y + sb.height / 2, { steps: 3 });
  await page.mouse.move(targetX, targetY, { steps: opts?.steps ?? 6 });
  if (opts?.holdMs) await page.waitForTimeout(opts.holdMs);
}

async function visibleRowIds(page: Page, pane: "left" | "right"): Promise<string[]> {
  return page
    .locator(`[data-pane="${pane}"][data-spike-row]`)
    .evaluateAll((els) => els.map((el) => el.getAttribute("data-spike-row") ?? ""));
}

test("custom pointer layer: reorder within a pane and cross-pane move", async ({ page }) => {
  await openSpike(page);

  // Reorder bm02 before bm01 in the left pane.
  const target = await rowBox(row(page, "left", "bm01"));
  await dragSteps(page, row(page, "left", "bm02"), target.x + 40, target.y + 2);
  await expect(row(page, "left", "bm01")).toHaveAttribute("data-drop-zone", "before");
  await expect(page.getByTestId("dnd-preview")).toHaveAttribute("data-mode", "move");
  await page.mouse.up();
  await expect(page.getByTestId("spike-status")).toContainText("Moved 1 item");

  let order = await visibleRowIds(page, "left");
  expect(order.indexOf("bm02")).toBeLessThan(order.indexOf("bm01"));

  // Cross-pane move into a collapsed folder on the right pane.
  const folderA = await rowBox(row(page, "right", "folderA"));
  await dragSteps(page, row(page, "left", "bm03"), folderA.x + 60, folderA.y + folderA.height / 2);
  await expect(row(page, "right", "folderA")).toHaveAttribute("data-drop-zone", "into");
  await expect(row(page, "right", "folderA")).toHaveAttribute("data-drop-valid", "true");
  await page.mouse.up();

  await expect(row(page, "right", "bm03")).toBeVisible();
  await expect(row(page, "right", "bm03")).toHaveAttribute("data-selected", "true");
  const rightOrder = await visibleRowIds(page, "right");
  expect(rightOrder).toContain("bA");
  expect(rightOrder).toContain("bm03");
  expect(await visibleRowIds(page, "left")).not.toContain("bm03");
});

test("custom pointer layer: 500 ms hover-to-expand then drop into revealed child", async ({ page }) => {
  await openSpike(page);
  const folderA = await rowBox(row(page, "right", "folderA"));
  await dragSteps(page, row(page, "left", "bm04"), folderA.x + 60, folderA.y + folderA.height / 2);
  await expect(row(page, "right", "folderA")).toHaveAttribute("data-drop-zone", "into");
  await expect(page.getByTestId("spike-hover")).toContainText("Hover-expand pending");

  // Wait for the 500 ms timer to expand the collapsed folder.
  await expect(row(page, "right", "bA")).toBeVisible({ timeout: 2000 });
  await expect(page.getByTestId("spike-log")).toContainText(/Hover-expanded "Mozilla Firefox" after \d+ ms/);
  const logText = await page.getByTestId("spike-log").innerText();
  const match = logText.match(/Hover-expanded "Mozilla Firefox" after (\d+) ms/);
  expect(match).not.toBeNull();
  const elapsed = Number(match?.[1]);
  expect(elapsed).toBeGreaterThanOrEqual(480);
  expect(elapsed).toBeLessThan(1500);

  // Now drop after the revealed bookmark bA.
  const bA = await rowBox(row(page, "right", "bA"));
  await page.mouse.move(bA.x + 50, bA.y + bA.height - 3, { steps: 4 });
  await expect(row(page, "right", "bA")).toHaveAttribute("data-drop-zone", "after");
  await page.mouse.up();
  const rightOrder = await visibleRowIds(page, "right");
  expect(rightOrder.indexOf("bm04")).toBeGreaterThan(rightOrder.indexOf("bA"));
  expect(rightOrder.indexOf("bm04")).toBeLessThan(rightOrder.indexOf("bB"));
});

test("custom pointer layer: auto-scroll near pane edge and Esc cancel", async ({ page }) => {
  await openSpike(page);
  const pane = page.getByTestId("pane-left");
  const pb = await pane.boundingBox();
  if (!pb) throw new Error("left pane missing");

  await dragSteps(page, row(page, "left", "bm01"), pb.x + pb.width / 2, pb.y + pb.height - 8);
  await expect(page.getByTestId("auto-scroll-indicator")).toContainText("Auto-scroll down");
  await page.waitForTimeout(500);
  const scrollTop = await pane.evaluate((el) => el.scrollTop);
  expect(scrollTop).toBeGreaterThan(40);

  await page.keyboard.press("Escape");
  await expect(page.getByTestId("spike-status")).toContainText("Drag cancelled (Esc)");
  await expect(page.getByTestId("dnd-preview")).toHaveCount(0);
  await page.mouse.up();
});

test("custom pointer layer: modifier switches to copy and D14/self drops are rejected", async ({ page }) => {
  await openSpike(page);

  // Hold Ctrl while dropping bm05 into folderA on the right: copy, not move.
  const folderA = await rowBox(row(page, "right", "folderA"));
  await dragSteps(page, row(page, "left", "bm05"), folderA.x + 60, folderA.y + folderA.height / 2);
  await page.keyboard.down("Control");
  const fm = await rowBox(row(page, "right", "folderA"));
  await page.mouse.move(fm.x + 65, fm.y + fm.height / 2, { steps: 2 });
  await expect(page.getByTestId("dnd-preview")).toHaveAttribute("data-mode", "copy");
  await expect(page.getByTestId("spike-drop-state")).toContainText("valid: into");
  await page.mouse.up();
  await page.keyboard.up("Control");

  await expect(page.getByTestId("spike-status")).toContainText("Copied 1 item");
  await expect(row(page, "right", "bm05-copy-1")).toBeVisible();
  // Original remains in the left pane's menu.
  expect(await visibleRowIds(page, "left")).toContain("bm05");

  // Collapse the expanded menu in both panes so unfiled/toolbar rows are visible.
  await row(page, "left", "menu").locator(".spike-chevron").click();
  await row(page, "right", "menu").locator(".spike-chevron").click();
  await row(page, "left", "unfiled").locator(".spike-chevron").click();
  await expect(row(page, "left", "u1")).toBeVisible();

  // D14: moving u1 (last child of built-in root unfiled) into toolbar is rejected.
  const toolbar = await rowBox(row(page, "right", "toolbar"));
  await dragSteps(page, row(page, "left", "u1"), toolbar.x + 60, toolbar.y + toolbar.height / 2);
  await expect(row(page, "right", "toolbar")).toHaveAttribute("data-drop-valid", "false");
  await expect(page.getByTestId("spike-drop-state")).toContainText("Cannot empty a built-in root");
  await page.mouse.up();
  await expect(page.getByTestId("spike-log")).toContainText("Drop rejected: Cannot empty a built-in root");

  // Built-in rows reject before/after drops.
  const toolbarEdge = await rowBox(row(page, "right", "toolbar"));
  await dragSteps(page, row(page, "left", "u1"), toolbarEdge.x + 60, toolbarEdge.y + 1);
  await expect(row(page, "right", "toolbar")).toHaveAttribute("data-drop-valid", "false");
  await expect(page.getByTestId("spike-drop-state")).toContainText("Built-in roots cannot be reordered");
  await page.mouse.up();
});

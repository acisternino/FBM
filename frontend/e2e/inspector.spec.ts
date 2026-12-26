import { expect, test } from "@playwright/test";

test("inspector resizer drags, caps at 520px, supports keyboard reset and collapse", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");

  const resizer = page.getByTestId("inspector-resizer");
  const inspector = page.getByTestId("inspector");
  await expect(resizer).toBeVisible();
  await expect(resizer).toHaveAttribute("aria-valuemin", "260");
  await expect(resizer).toHaveAttribute("aria-valuemax", "520");
  await expect(resizer).toHaveAttribute("aria-valuenow", "300");
  expect(Math.round((await inspector.boundingBox())!.width)).toBe(300);

  // Drag left to widen; capped at the hard 520px maximum.
  const firstBox = await resizer.boundingBox();
  if (!firstBox) throw new Error("inspector resizer missing");
  const midY = firstBox.y + firstBox.height / 2;
  await page.mouse.move(firstBox.x + firstBox.width / 2, midY);
  await page.mouse.down();
  await page.mouse.move(10, midY, { steps: 8 });
  await page.mouse.up();
  await expect(resizer).toHaveAttribute("aria-valuenow", "520");
  expect(Math.round((await inspector.boundingBox())!.width)).toBe(520);

  const leftPane = await page.getByTestId("pane-left").boundingBox();
  const rightPane = await page.getByTestId("pane-right").boundingBox();
  expect(leftPane!.width).toBeGreaterThanOrEqual(280);
  expect(rightPane!.width).toBeGreaterThanOrEqual(280);

  // Drag right to narrow; clamped at the 260px minimum.
  const secondBox = await resizer.boundingBox();
  if (!secondBox) throw new Error("inspector resizer missing");
  await page.mouse.move(secondBox.x + secondBox.width / 2, midY);
  await page.mouse.down();
  await page.mouse.move(1270, midY, { steps: 8 });
  await page.mouse.up();
  await expect(resizer).toHaveAttribute("aria-valuenow", "260");
  expect(Math.round((await inspector.boundingBox())!.width)).toBe(260);

  // Double-click resets to the 300px default.
  await resizer.dblclick();
  await expect(resizer).toHaveAttribute("aria-valuenow", "300");

  // Keyboard: ArrowLeft widens by 16px, Shift+ArrowRight narrows by 32px, Home resets.
  await resizer.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(resizer).toHaveAttribute("aria-valuenow", "316");
  expect(Math.round((await inspector.boundingBox())!.width)).toBe(316);
  await page.keyboard.press("Shift+ArrowRight");
  await expect(resizer).toHaveAttribute("aria-valuenow", "284");
  await page.keyboard.press("Home");
  await expect(resizer).toHaveAttribute("aria-valuenow", "300");

  // Collapsing hides the handle; expanding restores the stored width.
  await page.getByTestId("inspector-toggle").click();
  await expect(page.getByTestId("inspector-resizer")).toHaveCount(0);
  await expect(inspector).toHaveAttribute("data-open", "false");
  expect(Math.round((await inspector.boundingBox())!.width)).toBe(30);
  await page.getByTestId("inspector-toggle").click();
  await expect(resizer).toBeVisible();
  await expect(resizer).toHaveAttribute("aria-valuenow", "300");
  expect(Math.round((await inspector.boundingBox())!.width)).toBe(300);
});

test("inspector maximum width adapts in a narrow window to protect both tree panes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 700 });
  await page.goto("/");

  const resizer = page.getByTestId("inspector-resizer");
  await expect(resizer).toBeVisible();
  await expect(resizer).toHaveAttribute("aria-valuemax", "328");
  await expect(resizer).toHaveAttribute("aria-valuenow", "300");

  const box = await resizer.boundingBox();
  if (!box) throw new Error("inspector resizer missing");
  const midY = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width / 2, midY);
  await page.mouse.down();
  await page.mouse.move(0, midY, { steps: 8 });
  await page.mouse.up();

  // 900 - (2*280 panes + 6 splitter + 6 resizer) = 328px maximum.
  await expect(resizer).toHaveAttribute("aria-valuenow", "328");
  expect(Math.round((await page.getByTestId("inspector").boundingBox())!.width)).toBe(328);
  const leftPane = await page.getByTestId("pane-left").boundingBox();
  const rightPane = await page.getByTestId("pane-right").boundingBox();
  expect(leftPane!.width).toBeGreaterThanOrEqual(280);
  expect(rightPane!.width).toBeGreaterThanOrEqual(280);
});

import { test, expect } from "@playwright/test";

test("document change bars open a peek and revert the edit", async ({ page }) => {
  await page.goto("/");
  const prose = page.locator(".ProseMirror");
  await expect(prose).toBeVisible({ timeout: 20_000 });

  await prose.click();
  await page.keyboard.type("Changed heading");
  const bar = page.getByTestId("change-bars-document").getByTestId("change-bar").first();
  await expect(bar).toBeVisible({ timeout: 10_000 });

  const placement = await page.evaluate(() => {
    const scroll = document.querySelector("[data-testid='page-scroll']")!.getBoundingClientRect();
    const pageBox = document.querySelector("[data-testid='page-canvas']")!.getBoundingClientRect();
    const mark = document.querySelector("[data-testid='change-bar']")!.getBoundingClientRect();
    return {
      insideScroll: mark.top >= scroll.top - 1 && mark.bottom <= scroll.bottom + 1 && mark.right <= scroll.right + 1,
      clearOfPage: mark.left >= pageBox.right + 4,
      clearOfMarks: mark.right <= scroll.right - 12
    };
  });
  expect(placement).toEqual({ insideScroll: true, clearOfPage: true, clearOfMarks: true });

  await bar.click();
  const peek = page.getByTestId("change-peek");
  await expect(peek).toBeVisible();
  await expect(peek).toContainText("Changed heading");
  expect((await peek.boundingBox())!.width).toBeGreaterThan(420);

  await peek.getByTestId("change-revert").click();
  await expect(page.getByTestId("change-bars-document")).toHaveCount(0);
  await expect(prose).not.toContainText("Changed heading");
});

test("source change bars follow the edited line and can be hidden", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".ProseMirror")).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("ribbon-tab-view").click();
  await page.getByRole("button", { name: "Source", exact: true }).click();
  const source = page.locator(".cm-content");
  await expect(source).toBeVisible();
  await page.locator(".cm-line").first().click();
  await page.keyboard.press("Home");
  await page.keyboard.type("source edit");
  await expect(page.getByTestId("change-bars-source").getByTestId("change-bar").first()).toBeVisible({
    timeout: 10_000
  });
  const sourcePlacement = await page.evaluate(() => {
    const scroller = document.querySelector(".cm-scroller")!;
    const scroll = scroller.getBoundingClientRect();
    const mark = document.querySelector("[data-testid='change-bars-source'] [data-testid='change-bar']")!.getBoundingClientRect();
    const gutter = document.querySelector(".cm-gutters")?.getBoundingClientRect();
    return (
      mark.top >= scroll.top - 1 &&
      mark.bottom <= scroll.bottom + 1 &&
      mark.left >= scroll.left - 1 &&
      (gutter ? mark.left >= gutter.right - 1 && mark.right <= gutter.right + 22 : mark.right <= scroll.right + 1)
    );
  });
  expect(sourcePlacement).toBe(true);
  const aligned = await page.evaluate(() => {
    const line = document.querySelector(".cm-line")!.getBoundingClientRect();
    const mark = document.querySelector("[data-testid='change-bars-source'] [data-testid='change-bar']")!.getBoundingClientRect();
    return mark.top < line.bottom && mark.bottom > line.top;
  });
  expect(aligned).toBe(true);
  const outline = await page.locator(".cm-content").evaluate((node) => getComputedStyle(node).outlineStyle);
  expect(outline).toBe("none");

  await page.getByTestId("show-changes").click();
  await expect(page.getByTestId("change-bars-source")).toHaveCount(0);
});

test("a long change peek near the bottom keeps its actions inside the overlay", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 640 });
  await page.goto("/");
  await expect(page.locator(".ProseMirror")).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("ribbon-tab-view").click();
  await page.getByRole("button", { name: "Source", exact: true }).click();
  const source = page.locator(".cm-content");
  await expect(source).toBeVisible();

  await source.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.press("Enter");
  const lines = Array.from({ length: 16 }, (_, i) => `Bottom change line ${i + 1} with extra text to grow the peek.`).join("\n");
  await page.keyboard.insertText(lines);

  const bar = page.getByTestId("change-bars-source").getByTestId("change-bar").last();
  await expect(bar).toBeVisible({ timeout: 10_000 });
  await bar.click();

  const peek = page.getByTestId("change-peek");
  await expect(peek).toBeVisible();
  const revert = peek.getByTestId("change-revert");
  await expect(revert).toBeVisible();

  const bounds = await page.evaluate(() => {
    const overlay = document.querySelector("[data-testid='change-bars-source']")!.getBoundingClientRect();
    const dialog = document.querySelector("[data-testid='change-peek']")!.getBoundingClientRect();
    const button = document.querySelector("[data-testid='change-revert']")!.getBoundingClientRect();
    return {
      dialogInside: dialog.top >= overlay.top - 1 && dialog.bottom <= overlay.bottom + 1,
      revertInside: button.top >= overlay.top - 1 && button.bottom <= overlay.bottom + 1
    };
  });
  expect(bounds).toEqual({ dialogInside: true, revertInside: true });

  await revert.click();
  await expect(page.getByTestId("change-peek")).toHaveCount(0);
});

test("an added paragraph keeps its bar after blank lines and scrolling", async ({ page }) => {
  await page.goto("/");
  const prose = page.locator(".ProseMirror");
  await expect(prose).toBeVisible({ timeout: 20_000 });
  await prose.click();
  await page.keyboard.type("Changed heading");
  for (let i = 0; i < 16; i++) await page.keyboard.press("Enter");
  await page.keyboard.type("Added paragraph at the end");
  const added = page.getByTestId("change-bars-document").locator("[data-change-kind='add']").first();
  await expect(added).toBeVisible({ timeout: 10_000 });

  const aligned = async () =>
    page.evaluate(() => {
      const text = [...document.querySelectorAll(".ProseMirror p")].find((node) =>
        node.textContent?.includes("Added paragraph at the end")
      );
      const bar = document.querySelector("[data-change-kind='add']");
      if (!text || !bar) return false;
      const line = text.getBoundingClientRect();
      const mark = bar.getBoundingClientRect();
      const scroll = document.querySelector("[data-testid='page-scroll']")!.getBoundingClientRect();
      return mark.top < line.bottom && mark.bottom > line.top && mark.top >= scroll.top - 1 && mark.bottom <= scroll.bottom + 1;
    });

  await expect.poll(aligned).toBe(true);
  await page.locator("[data-testid='page-scroll']").evaluate((node) => {
    node.scrollTop = node.scrollHeight;
  });
  await expect.poll(aligned).toBe(true);
});

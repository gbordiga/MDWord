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
      clearOfPage: mark.left >= pageBox.right - 1
    };
  });
  expect(placement).toEqual({ insideScroll: true, clearOfPage: true });

  await bar.click();
  const peek = page.getByTestId("change-peek");
  await expect(peek).toBeVisible();
  await expect(peek).toContainText("Changed heading");
  expect((await peek.boundingBox())!.width).toBeGreaterThan(360);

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
  await source.click();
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
      (gutter ? mark.right <= gutter.right + 8 : mark.right <= scroll.right + 1)
    );
  });
  expect(sourcePlacement).toBe(true);

  await page.getByTestId("show-changes").click();
  await expect(page.getByTestId("change-bars-source")).toHaveCount(0);
});

import { test, expect } from "@playwright/test";

test("keeps the desktop chrome and ribbon overflow reachable when the window is narrowed", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".ProseMirror")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("desktop-top-bar")).toBeVisible();
  await expect(page.getByTestId("ribbon-style")).toBeVisible();

  await page.setViewportSize({ width: 500, height: 700 });

  await expect(page.locator("html")).toHaveAttribute("data-chrome", "desktop");
  await expect(page.getByTestId("desktop-top-bar")).toBeVisible();
  await expect(page.getByTestId("ribbon-style")).toBeVisible();
  await expect(page.getByTestId("mobile-tab-bar")).toBeHidden();
  await expect(page.getByTestId("mobile-top-bar")).toBeHidden();

  await page.setViewportSize({ width: 320, height: 700 });
  const toolsRight = page.getByTestId("ribbon-tools").getByRole("button", { name: "Scroll ribbon right" });
  await expect(toolsRight).toBeVisible();
  const layout = await page.evaluate(() => {
    const inner = window.innerWidth;
    const buttons = [...document.querySelectorAll("[aria-label='Scroll ribbon right'], [aria-label='Scroll ribbon left']")];
    return {
      inner,
      ribbonWidth: document.querySelector("[data-testid='desktop-ribbon']")?.getBoundingClientRect().width ?? 0,
      buttons: buttons.map((button) => {
        const box = button.getBoundingClientRect();
        return { left: box.left, right: box.right, width: box.width };
      })
    };
  });
  expect(layout.ribbonWidth).toBeLessThanOrEqual(layout.inner + 1);
  expect(layout.buttons.length).toBeGreaterThan(0);
  for (const button of layout.buttons) {
    expect(button.width).toBeGreaterThan(0);
    expect(button.left).toBeGreaterThanOrEqual(-1);
    expect(button.right).toBeLessThanOrEqual(layout.inner + 1);
  }
});

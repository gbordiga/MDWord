import { test, expect } from "@playwright/test";

test.describe("keyboard shortcut sheet", () => {
  test.skip(({ isMobile }) => isMobile, "the shortcut sheet is for desktop");

  test("F1 opens the shortcut sheet and Escape closes it", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator(".ProseMirror")).toBeVisible({ timeout: 20_000 });
    await page.keyboard.press("F1");
    const sheet = page.getByTestId("shortcut-sheet");
    await expect(sheet).toBeVisible();
    await expect(sheet).toContainText("Keyboard shortcuts");
    await expect(sheet).toContainText("Bold");
    await expect(sheet).toContainText("Ctrl+B");
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
  });

  test("Ctrl+/ opens the same sheet", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator(".ProseMirror")).toBeVisible({ timeout: 20_000 });
    await page.keyboard.press("Control+/");
    await expect(page.getByTestId("shortcut-sheet")).toBeVisible();
  });
});

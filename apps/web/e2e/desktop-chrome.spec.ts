import { test, expect } from "@playwright/test";

test("opens the command palette from the desktop top bar", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".ProseMirror")).toBeVisible({ timeout: 20_000 });

  const bar = page.getByTestId("desktop-top-bar");
  const paletteButton = bar.getByTestId("topbar-palette");
  const sidebarButton = bar.getByTestId("topbar-sidebar");
  const assistantButton = bar.getByTestId("topbar-assistant");

  await expect(paletteButton).toBeVisible();
  await expect(paletteButton).toHaveAccessibleName("Command palette");
  await expect(sidebarButton).toBeVisible();
  await expect(assistantButton).toBeVisible();

  const order = await bar.evaluate((root) =>
    ["topbar-palette", "topbar-sidebar", "topbar-assistant"].map((id) => {
      const el = root.querySelector(`[data-testid="${id}"]`);
      return el ? el.getBoundingClientRect().left : Number.NaN;
    })
  );
  expect(order[0]).toBeLessThan(order[1]!);
  expect(order[1]).toBeLessThan(order[2]!);

  await paletteButton.hover();
  const tooltip = page.getByTestId("tooltip");
  await expect(tooltip).toContainText("Command palette", { timeout: 2_000 });
  await expect(tooltip.locator("kbd")).toHaveText(["Ctrl", "Shift", "P"]);

  await paletteButton.click();
  await expect(page.getByTestId("command-palette")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("command-palette")).toBeHidden();

  await page.keyboard.press("ControlOrMeta+Shift+P");
  await expect(page.getByTestId("command-palette")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("command-palette")).toBeHidden();

  await expect(sidebarButton).toHaveAttribute("aria-pressed", "true");
  await sidebarButton.click();
  await expect(sidebarButton).toHaveAttribute("aria-pressed", "false");
  await sidebarButton.click();
  await expect(sidebarButton).toHaveAttribute("aria-pressed", "true");

  await expect(page.getByTestId("assistant-panel")).toBeVisible();
  await assistantButton.click();
  await expect(page.getByTestId("assistant-panel")).toBeHidden();
  await assistantButton.click();
  await expect(page.getByTestId("assistant-panel")).toBeVisible();

  for (const width of [500, 320]) {
    await page.setViewportSize({ width, height: 700 });
    await expect(paletteButton).toBeVisible();
    await expect(sidebarButton).toBeVisible();
    await expect(assistantButton).toBeVisible();
    await expect(bar.getByRole("button", { name: "Untitled", exact: true })).toBeVisible();
    const inView = await bar.evaluate((root) => {
      const inner = window.innerWidth;
      return ["topbar-palette", "topbar-sidebar", "topbar-assistant"].map((id) => {
        const box = root.querySelector(`[data-testid="${id}"]`)?.getBoundingClientRect();
        return { left: box?.left ?? -1, right: box?.right ?? inner + 1 };
      }).every((box) => box.left >= -1 && box.right <= inner + 1);
    });
    expect(inView).toBe(true);
  }
});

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

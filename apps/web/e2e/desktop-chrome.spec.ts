import { test, expect } from "@playwright/test";

test("keeps the desktop chrome when the window is narrowed", async ({ page }) => {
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
  await expect(page.getByTestId("page-rulers")).toBeVisible();
  const scrollClearance = await page.evaluate(() => {
    const scroll = document.querySelector("[data-testid='page-scroll']")?.getBoundingClientRect();
    const topRuler = document.querySelector("[data-testid='ruler-horizontal']")?.getBoundingClientRect();
    const leftRuler = document.querySelector("[data-testid='ruler-vertical']")?.getBoundingClientRect();
    if (!scroll || !topRuler || !leftRuler) return null;
    return {
      belowTop: scroll.top - (topRuler.top + topRuler.height),
      besideLeft: scroll.left - (leftRuler.left + leftRuler.width)
    };
  });
  expect(scrollClearance).not.toBeNull();
  expect(scrollClearance!.belowTop).toBeGreaterThanOrEqual(-1);
  expect(scrollClearance!.besideLeft).toBeGreaterThanOrEqual(-1);
  await expect(page.getByTestId("topbar-sidebar")).toBeVisible();
  await expect(page.getByTestId("topbar-assistant")).toBeVisible();
  const titlebar = await page.evaluate(() => {
    const bar = document.querySelector("[data-testid='desktop-top-bar']");
    const assistant = bar?.querySelector("[data-testid='topbar-assistant']")?.getBoundingClientRect();
    const tabs = bar?.querySelector("[data-testid='document-tab-bar']")?.getBoundingClientRect();
    return {
      assistantRight: assistant?.right ?? 0,
      tabWidth: tabs?.width ?? 0,
      inner: window.innerWidth
    };
  });
  expect(titlebar.assistantRight).toBeLessThanOrEqual(titlebar.inner);
  expect(titlebar.tabWidth).toBeGreaterThan(40);

  const layout = await page.evaluate(() => {
    const inner = document.querySelector(".page-inner") as HTMLElement | null;
    return {
      transform: inner ? getComputedStyle(inner).transform : "missing",
      width: inner?.style.width ?? ""
    };
  });
  expect(layout.transform).not.toBe("none");
  expect(layout.width.endsWith("px")).toBe(true);
  expect(Number.parseFloat(layout.width)).toBeGreaterThan(500);
});

test("keeps ribbon overflow buttons visible and themed when the window shrinks further", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".ProseMirror")).toBeVisible({ timeout: 20_000 });

  await page.setViewportSize({ width: 320, height: 700 });
  const toolsRight = page.getByTestId("ribbon-tools").getByRole("button", { name: "Scroll ribbon right" });
  const tabsRight = page.getByTestId("ribbon-tabs").getByRole("button", { name: "Scroll ribbon right" });
  await expect(toolsRight).toBeVisible();
  await expect(tabsRight).toBeVisible();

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

  await page.evaluate(() => {
    const root = document.documentElement;
    root.dataset.omarchyTheme = "dark";
    root.style.setProperty("--md-chrome", "#1a1b26");
    root.style.setProperty("--md-ink", "#a9b1d6");
  });
  const theme = await toolsRight.evaluate((button) => {
    const style = getComputedStyle(button);
    return { color: style.color, backgroundImage: style.backgroundImage };
  });
  expect(theme.color).toBe("rgb(169, 177, 214)");
  expect(theme.backgroundImage).toContain("rgb(26, 27, 38)");
  expect(theme.backgroundImage).not.toContain("rgb(246, 246, 246)");
});

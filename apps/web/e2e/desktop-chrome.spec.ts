import { test, expect, type Page } from "@playwright/test";

const WINDOWS_CAPTION_WIDTH = 138;
const MACOS_TRAFFIC_LIGHT_INSET = 78;
const DESKTOP_MIN_WIDTH = 320;

async function setWindowControlInsets(
  page: Page,
  insets: { captionWidth?: number; titlebarLeft?: number }
) {
  const captionWidth = insets.captionWidth ?? 0;
  const titlebarLeft = insets.titlebarLeft ?? 0;
  await page.evaluate(
    ({ captionWidth, titlebarLeft }) => {
      const root = document.documentElement;
      if (captionWidth > 0) {
        root.classList.add("mdword-electron");
        root.setAttribute("data-window-controls", "overlay");
      } else {
        root.classList.remove("mdword-electron");
        root.setAttribute("data-window-controls", "none");
      }
      root.style.setProperty("--titlebar-caption-width", `${captionWidth}px`);
      root.style.setProperty("--titlebar-area-left", `${titlebarLeft}px`);
    },
    { captionWidth, titlebarLeft }
  );
}

async function titleBarWidths(page: Page) {
  return page.getByTestId("desktop-top-bar").evaluate((root) => {
    const drag = root.querySelector(".md-titlebar-drag");
    if (!(drag instanceof HTMLElement)) {
      return { titlebar: root.getBoundingClientRect().width, usable: 0 };
    }
    const style = getComputedStyle(drag);
    const padding = Number.parseFloat(style.paddingLeft) + Number.parseFloat(style.paddingRight);
    return {
      titlebar: root.getBoundingClientRect().width,
      usable: drag.clientWidth - padding
    };
  });
}

async function expectTopBarActionsUsable(page: Page) {
  const bar = page.getByTestId("desktop-top-bar");
  const paletteButton = bar.getByTestId("topbar-palette");
  const sidebarButton = bar.getByTestId("topbar-sidebar");
  const assistantButton = bar.getByTestId("topbar-assistant");

  await paletteButton.click();
  await expect(page.getByTestId("command-palette")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("command-palette")).toBeHidden();

  const sidebarPressed = (await sidebarButton.getAttribute("aria-pressed")) === "true";
  await sidebarButton.click();
  await expect(sidebarButton).toHaveAttribute("aria-pressed", sidebarPressed ? "false" : "true");
  await sidebarButton.click();
  await expect(sidebarButton).toHaveAttribute("aria-pressed", sidebarPressed ? "true" : "false");

  const assistantOpen = await page.getByTestId("assistant-panel").isVisible();
  await assistantButton.click();
  if (assistantOpen) await expect(page.getByTestId("assistant-panel")).toBeHidden();
  else await expect(page.getByTestId("assistant-panel")).toBeVisible();
  await assistantButton.click();
  if (assistantOpen) await expect(page.getByTestId("assistant-panel")).toBeVisible();
  else await expect(page.getByTestId("assistant-panel")).toBeHidden();
}

async function expectTopBarActionsReachable(page: Page) {
  const bar = page.getByTestId("desktop-top-bar");
  const paletteButton = bar.getByTestId("topbar-palette");
  const sidebarButton = bar.getByTestId("topbar-sidebar");
  const assistantButton = bar.getByTestId("topbar-assistant");

  await expect(paletteButton).toBeVisible();
  await expect(sidebarButton).toBeVisible();
  await expect(assistantButton).toBeVisible();
  await expect(bar.getByRole("button", { name: "Untitled", exact: true })).toBeVisible();

  const inView = await bar.evaluate((root) => {
    const inner = window.innerWidth;
    const caption = root.querySelector(".md-titlebar-caption")?.getBoundingClientRect();
    const rightLimit = caption && caption.width > 1 ? caption.left : inner;
    return ["topbar-palette", "topbar-sidebar", "topbar-assistant"]
      .map((id) => {
        const box = root.querySelector(`[data-testid="${id}"]`)?.getBoundingClientRect();
        return { left: box?.left ?? -1, right: box?.right ?? inner + 1 };
      })
      .every((box) => box.left >= -1 && box.right <= rightLimit + 1);
  });
  expect(inView).toBe(true);
}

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

  for (const width of [1280, 500, 320]) {
    await page.setViewportSize({ width, height: 700 });
    if (width === 1280) {
      await expect(bar.locator(".md-titlebar-brand")).toBeVisible();
      await expect(bar.getByTestId("topbar-undo")).toBeVisible();
    }
    await expectTopBarActionsReachable(page);
    await expectTopBarActionsUsable(page);
  }

  await expect(bar.locator(".md-titlebar-brand")).toBeHidden();
  await expect(bar.getByTestId("topbar-undo")).toBeHidden();
});

test("hides title-bar chrome from the usable width beside caption buttons and traffic lights", async ({
  page
}) => {
  await page.goto("/");
  await expect(page.locator(".ProseMirror")).toBeVisible({ timeout: 20_000 });
  const bar = page.getByTestId("desktop-top-bar");

  await page.setViewportSize({ width: 500, height: 700 });
  await setWindowControlInsets(page, { captionWidth: WINDOWS_CAPTION_WIDTH });
  const windowsMid = await titleBarWidths(page);
  expect(windowsMid.titlebar).toBeGreaterThan(27 * 16);
  expect(windowsMid.usable).toBeLessThan(22 * 16);
  await expect(bar.locator(".md-titlebar-brand")).toBeHidden();
  await expect(bar.getByTestId("topbar-undo")).toBeHidden();
  await expectTopBarActionsReachable(page);

  await page.setViewportSize({ width: DESKTOP_MIN_WIDTH + WINDOWS_CAPTION_WIDTH, height: 700 });
  const windowsMin = await titleBarWidths(page);
  expect(windowsMin.titlebar).toBeGreaterThan(27 * 16);
  expect(windowsMin.usable).toBeLessThanOrEqual(DESKTOP_MIN_WIDTH);
  await expect(bar.locator(".md-titlebar-brand")).toBeHidden();
  await expect(bar.getByTestId("topbar-undo")).toBeHidden();
  await expectTopBarActionsReachable(page);
  await expectTopBarActionsUsable(page);

  await setWindowControlInsets(page, { titlebarLeft: MACOS_TRAFFIC_LIGHT_INSET });
  await page.setViewportSize({ width: 500, height: 700 });
  const macosMid = await titleBarWidths(page);
  expect(macosMid.titlebar).toBeGreaterThan(27 * 16);
  expect(macosMid.usable).toBeLessThan(27 * 16);
  await expect(bar.locator(".md-titlebar-brand")).toBeHidden();
  await expectTopBarActionsReachable(page);

  await page.setViewportSize({ width: DESKTOP_MIN_WIDTH + MACOS_TRAFFIC_LIGHT_INSET, height: 700 });
  const macosMin = await titleBarWidths(page);
  expect(macosMin.titlebar).toBeGreaterThan(22 * 16);
  expect(macosMin.usable).toBeLessThanOrEqual(DESKTOP_MIN_WIDTH);
  await expect(bar.locator(".md-titlebar-brand")).toBeHidden();
  await expect(bar.getByTestId("topbar-undo")).toBeHidden();
  await expectTopBarActionsReachable(page);

  await expectTopBarActionsUsable(page);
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

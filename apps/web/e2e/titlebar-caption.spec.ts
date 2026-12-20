import { test, expect, type Page } from "@playwright/test";

async function openEditor(page: Page) {
  await page.goto("/");
  await expect(page.locator(".ProseMirror")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("desktop-top-bar")).toBeVisible();
}

async function applyElectronTitlebar(
  page: Page,
  overlay: { visible: boolean; titlebarX: number; titlebarWidth: number }
) {
  await page.evaluate((next) => {
    const rect = {
      x: next.titlebarX,
      y: 0,
      width: next.titlebarWidth,
      height: 40,
      top: 0,
      left: next.titlebarX,
      right: next.titlebarX + next.titlebarWidth,
      bottom: 40,
      toJSON() {
        return this;
      }
    };
    Object.defineProperty(window, "mdword", { configurable: true, value: {} });
    Object.defineProperty(navigator, "windowControlsOverlay", {
      configurable: true,
      value: {
        visible: next.visible,
        getTitlebarAreaRect: () => rect,
        addEventListener() {},
        removeEventListener() {}
      }
    });
    if (!window.__MDWORD_APPLY_WINDOW_CONTROLS__) throw new Error("Window controls hook is not available");
    window.__MDWORD_APPLY_WINDOW_CONTROLS__();
  }, overlay);
}

async function titlebarGaps(page: Page) {
  return page.evaluate(() => {
    const assistant = document.querySelector("[data-testid='topbar-assistant']") as HTMLElement | null;
    const caption = document.querySelector(".md-titlebar-caption") as HTMLElement | null;
    if (!assistant) throw new Error("Assistant button is missing");
    const assistantBox = assistant.getBoundingClientRect();
    const captionBox = caption?.getBoundingClientRect();
    return {
      assistantRightGap: Math.round(window.innerWidth - assistantBox.right),
      captionWidth: captionBox ? Math.round(captionBox.width) : 0,
      controls: document.documentElement.dataset.windowControls ?? ""
    };
  });
}

test("moves Sidebar and Assistant to the right when overlay window buttons are absent", async ({ page }) => {
  await openEditor(page);
  await applyElectronTitlebar(page, { visible: false, titlebarX: 0, titlebarWidth: 1280 });

  await expect(page.locator("html")).toHaveAttribute("data-window-controls", "none");
  const hidden = await titlebarGaps(page);
  expect(hidden.captionWidth).toBe(0);
  expect(hidden.assistantRightGap).toBeLessThan(24);

  await applyElectronTitlebar(page, { visible: true, titlebarX: 0, titlebarWidth: 1134 });
  await expect(page.locator("html")).toHaveAttribute("data-window-controls", "overlay");
  const shown = await titlebarGaps(page);
  expect(shown.captionWidth).toBeGreaterThan(120);
  expect(shown.assistantRightGap).toBeGreaterThan(hidden.assistantRightGap + 100);
});

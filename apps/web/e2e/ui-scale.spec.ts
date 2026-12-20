import { test, expect, type Page } from "@playwright/test";

async function openEditor(page: Page) {
  await page.addInitScript(() => localStorage.removeItem("mdword-ui-scale"));
  await page.goto("/");
  await expect(page.locator(".ProseMirror")).toBeVisible({ timeout: 20_000 });
}

async function chromeMetrics(page: Page) {
  return page.evaluate(() => {
    const ribbon = document.querySelector("[data-testid='desktop-ribbon']") as HTMLElement | null;
    const icon = document.querySelector("[data-testid='topbar-undo'] svg") as SVGElement | null;
    const documentText = document.querySelector(".ProseMirror h1, .ProseMirror p") as HTMLElement | null;
    const assistant = document.querySelector("[data-testid='topbar-assistant']") as HTMLElement | null;
    const properties = document.querySelector("[data-testid='frontmatter-inline']") as HTMLElement | null;
    const propertiesLabel = properties?.querySelector("span") as HTMLElement | null;
    if (!ribbon || !icon || !documentText || !assistant || !properties || !propertiesLabel) {
      throw new Error("Missing chrome or document nodes");
    }
    return {
      ribbonHeight: ribbon.getBoundingClientRect().height,
      iconWidth: icon.getBoundingClientRect().width,
      paragraphFont: Number.parseFloat(getComputedStyle(documentText).fontSize),
      assistantHeight: assistant.getBoundingClientRect().height,
      propertiesHeight: properties.getBoundingClientRect().height,
      propertiesLabelHeight: propertiesLabel.getBoundingClientRect().height,
      uiScale: document.documentElement.dataset.uiScale ?? "",
      zoom: window.__MDWORD_APP__?.getState().zoom ?? 0
    };
  });
}

test("Ctrl+ and Ctrl- scale interface fonts and icons without changing document text", async ({ page }) => {
  await openEditor(page);
  const before = await chromeMetrics(page);
  expect(before.uiScale === "" || before.uiScale === "1").toBe(true);

  await page.keyboard.press("Control+Equal");
  await expect.poll(async () => (await chromeMetrics(page)).uiScale).toBe("1.1");
  const larger = await chromeMetrics(page);
  expect(larger.iconWidth).toBeGreaterThan(before.iconWidth);
  expect(larger.assistantHeight).toBeGreaterThan(before.assistantHeight);
  expect(larger.ribbonHeight).toBeGreaterThan(before.ribbonHeight);
  expect(larger.propertiesHeight).toBeGreaterThan(before.propertiesHeight);
  expect(larger.propertiesLabelHeight).toBeGreaterThan(before.propertiesLabelHeight);
  expect(larger.paragraphFont).toBeCloseTo(before.paragraphFont, 1);
  expect(larger.zoom).toBe(1);

  await page.keyboard.press("Control+Minus");
  await page.keyboard.press("Control+Minus");
  await page.keyboard.press("Control+Minus");
  await page.keyboard.press("Control+Minus");
  await expect.poll(async () => (await chromeMetrics(page)).uiScale).toBe("0.7");
  const smaller = await chromeMetrics(page);
  expect(smaller.iconWidth).toBeLessThan(before.iconWidth);
  expect(smaller.assistantHeight).toBeLessThan(before.assistantHeight);
  expect(smaller.propertiesHeight).toBeLessThan(before.propertiesHeight);
  expect(smaller.propertiesLabelHeight).toBeLessThan(before.propertiesLabelHeight);
  expect(smaller.paragraphFont).toBeCloseTo(before.paragraphFont, 1);

  await page.keyboard.press("Control+Digit0");
  await expect.poll(async () => (await chromeMetrics(page)).uiScale).toBe("1");
});

test("Ctrl+wheel still zooms the document text", async ({ page }) => {
  await openEditor(page);
  const before = await chromeMetrics(page);
  await page.getByRole("button", { name: "View" }).click();
  await expect(page.getByTestId("zoom-level")).toHaveText("100%");

  await page.evaluate(() => {
    window.dispatchEvent(
      new WheelEvent("wheel", {
        deltaY: -120,
        ctrlKey: true,
        bubbles: true,
        cancelable: true
      })
    );
  });

  await expect(page.getByTestId("zoom-level")).not.toHaveText("100%");
  const after = await chromeMetrics(page);
  expect(after.zoom).toBeGreaterThan(1);
  expect(after.uiScale === "" || after.uiScale === "1").toBe(true);
  expect(after.iconWidth).toBeCloseTo(before.iconWidth, 0);
  expect(after.assistantHeight).toBeCloseTo(before.assistantHeight, 0);
});

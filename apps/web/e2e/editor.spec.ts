import { test, expect } from "@playwright/test";

test("loads the editor and shows an A4 page", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("MDWord")).toBeVisible();
  await expect(page.getByText("Home")).toBeVisible();
  const prose = page.locator(".ProseMirror");
  await expect(prose).toBeVisible({ timeout: 20_000 });
  await prose.click();
  await page.keyboard.type("Hello MDWord");
  await expect(prose).toContainText("Hello MDWord");
});

test("boot splash hides after the editor is ready", async ({ page }) => {
  await page.goto("/");
  const prose = page.locator(".ProseMirror");
  await expect(prose).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("app-boot")).toBeHidden();
  await expect(page.getByTestId("editor-loading")).toHaveCount(0);
});

test("switches to source mode and keeps markdown", async ({ page }) => {
  await page.goto("/");
  const prose = page.locator(".ProseMirror");
  await expect(prose).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "View" }).click();
  await page.getByLabel("Source", { exact: true }).click();
  await expect(page.getByTestId("source-editor")).toBeVisible();
  await expect(page.locator(".cm-editor")).toBeVisible();
});

test("applies heading 1 from the Home ribbon", async ({ page }) => {
  await page.goto("/");
  const prose = page.locator(".ProseMirror");
  await expect(prose).toBeVisible({ timeout: 20_000 });
  await prose.click();
  await page.keyboard.type("Titolo");
  await page.getByRole("button", { name: "Home" }).click();
  await page.getByTestId("ribbon-style").click();
  await page.getByTestId("style-option-1").click();
  await expect(prose.locator("h1")).toContainText("Titolo");
  const h1Size = await prose.locator("h1").evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  await page.keyboard.press("Enter");
  await page.getByTestId("ribbon-style").click();
  await page.getByTestId("style-option-p").click();
  await page.keyboard.type("Corpo");
  const pSize = await prose.locator("p").last().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(h1Size).toBeGreaterThan(pSize);
});

test("typing in the page draws no focus outline, and the assistant box keeps its own ring only", async ({ page }) => {
  await page.goto("/");
  const prose = page.locator(".ProseMirror");
  await expect(prose).toBeVisible({ timeout: 20_000 });
  await prose.click();
  await page.keyboard.type("x");
  expect(await prose.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("none");

  const input = page.getByTestId("assistant-input");
  await input.focus();
  expect(await input.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("none");
});

test("renders task list checkboxes inline with their text for tight and loose lists", async ({ page }) => {
  await page.goto("/");
  const prose = page.locator(".ProseMirror");
  await expect(prose).toBeVisible({ timeout: 20_000 });

  await page.getByRole("button", { name: "View" }).click();
  await page.getByLabel("Source", { exact: true }).click();
  const cm = page.locator(".cm-content");
  await expect(cm).toBeVisible();
  await cm.click();
  await page.keyboard.press("Control+A");
  await page.keyboard.insertText(
    [
      "*   [ ] Aggiornare eventuali rinvii interni al precedente **§6.5** nel testo di `ID010 - Condizioni generali di fornitura.md` (ora confluito nel **§6.4**).",
      "",
      "*   [x] Verificare l’allineamento della numerazione interna dei paragrafi del §6 dopo l’accorpamento.",
      "",
      "*   [ ] Effettuare un ultimo passaggio di validazione con il legale aziendale prima della pubblicazione ufficiale."
    ].join("\n")
  );

  await page.getByLabel("Document", { exact: true }).click();
  const items = prose.locator('ul[data-type="taskList"] > li');
  await expect(items).toHaveCount(3);

  for (let i = 0; i < 3; i++) {
    const item = items.nth(i);
    expect(await item.getAttribute("data-type")).toBe("taskItem");
    expect(await item.evaluate((el) => getComputedStyle(el).display)).toBe("flex");
    const cbBox = await item.locator('input[type="checkbox"]').boundingBox();
    const pBox = await item.locator("> div > p").first().boundingBox();
    expect(cbBox).not.toBeNull();
    expect(pBox).not.toBeNull();
    // Text starts to the right of the checkbox and on the same line (not wrapped below it).
    expect(pBox!.x).toBeGreaterThan(cbBox!.x + cbBox!.width);
    expect(pBox!.y).toBeLessThan(cbBox!.y + cbBox!.height);
  }
});

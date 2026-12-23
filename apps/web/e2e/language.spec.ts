import { test, expect } from "@playwright/test";

async function exportHtml(page: import("@playwright/test").Page): Promise<string> {
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByRole("menuitem", { name: "Export PDF", exact: true }).click();
  await page.waitForFunction(
    () => Boolean((window as Window & { __MDWORD_LAST_EXPORT_HTML__?: string }).__MDWORD_LAST_EXPORT_HTML__)
  );
  return page.evaluate(
    () => (window as Window & { __MDWORD_LAST_EXPORT_HTML__?: string }).__MDWORD_LAST_EXPORT_HTML__ ?? ""
  );
}

test("a new document omits language until the user sets it", async ({ page }) => {
  await page.goto("/");
  const prose = page.locator(".ProseMirror");
  await expect(prose).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("prop-language")).toHaveValue("");

  await page.getByRole("button", { name: "View" }).click();
  await page.getByLabel("Source", { exact: true }).click();
  await expect(page.getByTestId("source-editor")).toBeVisible();
  await expect(page.locator(".cm-content")).not.toContainText("language:");
});

test("print infers Italian from the body without writing language", async ({ page }) => {
  await page.goto("/");
  const prose = page.locator(".ProseMirror");
  await expect(prose).toBeVisible({ timeout: 20_000 });
  await prose.click();
  await page.keyboard.type(
    "La procedura descrive come il responsabile della qualità verifica i documenti e registra le non conformità. Questo controllo si applica a tutti i processi del sistema."
  );

  const html = await exportHtml(page);
  expect(html).toContain('<html lang="it">');

  await page.getByRole("button", { name: "View" }).click();
  await page.getByLabel("Source", { exact: true }).click();
  await expect(page.getByTestId("source-editor")).toBeVisible();
  await expect(page.locator(".cm-content")).not.toContainText("language:");
});

test("an explicit language wins over the body", async ({ page }) => {
  await page.goto("/");
  const prose = page.locator(".ProseMirror");
  await expect(prose).toBeVisible({ timeout: 20_000 });
  await prose.click();
  await page.keyboard.type(
    "La procedura descrive come il responsabile della qualità verifica i documenti e registra le non conformità. Questo controllo si applica a tutti i processi del sistema."
  );
  await page.getByTestId("prop-language").fill("en");
  await expect(page.getByTestId("prop-language")).toHaveValue("en");

  const html = await exportHtml(page);
  expect(html).toContain('<html lang="en">');
});

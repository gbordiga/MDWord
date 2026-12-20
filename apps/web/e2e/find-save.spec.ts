import { test, expect } from "@playwright/test";

test("Ctrl+F from the document starts live find without leaving the field", async ({ page }) => {
  await page.goto("/");
  const prose = page.locator(".ProseMirror");
  await expect(prose).toBeVisible({ timeout: 20_000 });
  await prose.click();
  await page.keyboard.type("Alpha unique token and more Alpha");
  await page.keyboard.press("ControlOrMeta+F");
  await expect(page.getByTestId("find-bar")).toBeVisible();
  const findInput = page.getByTestId("find-input");
  await expect(findInput).toBeFocused();
  await findInput.fill("Alpha");
  await expect(page.getByTestId("find-status")).toContainText("1 of 2");
  await expect(findInput).toBeFocused();
  await expect(prose.locator('[data-testid="find-match"]')).toHaveCount(2);
  await expect(prose.locator('[data-testid="find-match"][data-current="true"]')).toHaveCount(1);
});

test("PDF export writes title and date into the print document", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".ProseMirror")).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("prop-title").fill("Audit report");
  const dateField = page.getByTestId("prop-date");
  await dateField.fill("2026-03-15");
  await expect(dateField).toHaveValue("2026-03-15");
  await page.getByTestId("prop-show-title").check();
  await page.getByTestId("prop-show-date").check();
  await expect(page.getByTestId("doc-title")).toContainText("Audit report");
  await expect(page.getByTestId("doc-date")).toContainText("2026-03-15");
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByRole("menuitem", { name: "Export PDF", exact: true }).click();
  await page.waitForFunction(
    () => Boolean((window as Window & { __MDWORD_LAST_EXPORT_HTML__?: string }).__MDWORD_LAST_EXPORT_HTML__)
  );
  const html = await page.evaluate(
    () => (window as Window & { __MDWORD_LAST_EXPORT_HTML__?: string }).__MDWORD_LAST_EXPORT_HTML__ ?? ""
  );
  expect(html).toContain("<title>Audit report</title>");
  expect(html).toContain('class="doc-title"');
  expect(html).toContain("Audit report");
  expect(html).toContain('class="doc-date"');
  expect(html).toContain("2026-03-15");
  expect(html).not.toContain("print-running-header");
  expect(html).not.toContain("print-root");
  expect(html).toMatch(/@top-left/);
  expect(html).toMatch(/@top-right/);
  expect(html).toMatch(/@bottom-right/);
  expect(html).toMatch(/counter\(page\)/);
  expect(html).not.toContain("print-page");
  expect(html).not.toMatch(/position:\s*fixed/);
  expect(html).toContain("paged.polyfill.min.js");
});

test("DOCX export generates a valid .docx archive from the document", async ({ page }) => {
  await page.goto("/");
  const prose = page.locator(".ProseMirror");
  await expect(prose).toBeVisible({ timeout: 20_000 });
  await prose.click();
  await page.keyboard.type("Hello from DOCX export");
  await page.getByTestId("prop-title").fill("Quarterly report");
  await page.getByTestId("prop-show-title").check();
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByRole("menuitem", { name: "Export DOCX", exact: true }).click();
  await page.waitForFunction(
    () =>
      Boolean(
        (window as Window & { __MDWORD_LAST_EXPORT_DOCX__?: { name: string; bytes: Uint8Array } })
          .__MDWORD_LAST_EXPORT_DOCX__
      )
  );
  const exported = await page.evaluate(() => {
    const data = (window as Window & { __MDWORD_LAST_EXPORT_DOCX__?: { name: string; bytes: Uint8Array } })
      .__MDWORD_LAST_EXPORT_DOCX__;
    return data
      ? { name: data.name, length: data.bytes.length, magic: [data.bytes[0], data.bytes[1]] }
      : null;
  });
  expect(exported).not.toBeNull();
  expect(exported?.name).toBe("Quarterly report.docx");
  expect(exported?.length).toBeGreaterThan(1000);
  expect(exported?.magic).toEqual([0x50, 0x4b]);
});

test("typing a draft stays unsaved until a manual save", async ({ page }) => {
  await page.goto("/");
  const prose = page.locator(".ProseMirror");
  await expect(prose).toBeVisible({ timeout: 20_000 });
  await prose.click();
  await page.keyboard.type("Manual save draft token");
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-save-state", "unsaved");
  await expect(page.getByTestId("save-status")).toContainText("Unsaved");
  await page.waitForTimeout(2000);
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-save-state", "unsaved");
  await expect(prose).toContainText("Manual save draft token");
});

test("new document asks to discard unsaved changes", async ({ page }) => {
  await page.goto("/");
  const prose = page.locator(".ProseMirror");
  await expect(prose).toBeVisible({ timeout: 20_000 });
  await prose.click();
  await page.keyboard.type("Unsaved draft text");
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.locator("button[aria-label='New']:not([data-testid='topbar-new'])").click();
  await expect(page.getByTestId("confirm-dialog")).toBeVisible();
  await page.getByTestId("confirm-discard").click();
  await expect(page.getByTestId("confirm-dialog")).toBeHidden();
  await expect(prose).not.toContainText("Unsaved draft text");
});

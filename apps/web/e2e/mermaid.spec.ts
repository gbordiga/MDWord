import { test, expect } from "@playwright/test";

test("inserts a Mermaid diagram and keeps the fence in source", async ({ page }) => {
  await page.goto("/");
  const prose = page.locator(".ProseMirror");
  await expect(prose).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Insert" }).click();
  await page.getByTestId("insert-mermaid").click();
  const diagram = prose.getByTestId("doc-mermaid");
  await expect(diagram).toBeVisible();
  await expect(diagram.locator("svg")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "View" }).click();
  await page.getByLabel("Source", { exact: true }).click();
  await expect(page.getByTestId("source-editor")).toBeVisible();
  await expect(page.locator(".cm-content")).toContainText("```mermaid");
  await expect(page.locator(".cm-content")).toContainText("flowchart TB");
});

test("PDF export inlines a rendered Mermaid SVG", async ({ page }) => {
  await page.goto("/");
  const prose = page.locator(".ProseMirror");
  await expect(prose).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Insert" }).click();
  await page.getByTestId("insert-mermaid").click();
  await expect(prose.getByTestId("doc-mermaid").locator("svg")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByRole("menuitem", { name: "Export PDF", exact: true }).click();
  await page.waitForFunction(
    () => Boolean((window as Window & { __MDWORD_LAST_EXPORT_HTML__?: string }).__MDWORD_LAST_EXPORT_HTML__),
    null,
    { timeout: 20_000 }
  );
  const html = await page.evaluate(
    () => (window as Window & { __MDWORD_LAST_EXPORT_HTML__?: string }).__MDWORD_LAST_EXPORT_HTML__ ?? ""
  );
  expect(html).toContain("md-mermaid");
  expect(html).toContain("<svg");
});

test("Mermaid diagram font size follows the document font size setting", async ({ page }) => {
  await page.goto("/");
  const prose = page.locator(".ProseMirror");
  await expect(prose).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Insert" }).click();
  await page.getByTestId("insert-mermaid").click();
  const svg = prose.getByTestId("doc-mermaid").locator("svg");
  await expect(svg).toBeVisible({ timeout: 15_000 });

  // Default body font size is 11pt (14.67px).
  await expect(svg.locator("style")).toContainText("font-size:14.67px");

  // Switch to Extra large (16pt -> 21.33px) and verify the diagram re-renders with the new size.
  await page.getByRole("button", { name: "Layout", exact: true }).click();
  await page.getByTestId("ribbon-font-scale").selectOption("extra-large");
  await expect(svg.locator("style")).toContainText("font-size:21.33px", { timeout: 15_000 });

  // Switch to Extra small (9pt -> 12px) and verify both visual editor and PDF export use it.
  await page.getByTestId("ribbon-font-scale").selectOption("extra-small");
  await expect(svg.locator("style")).toContainText("font-size:12px", { timeout: 15_000 });

  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByRole("menuitem", { name: "Export PDF", exact: true }).click();
  await page.waitForFunction(
    () => Boolean((window as Window & { __MDWORD_LAST_EXPORT_HTML__?: string }).__MDWORD_LAST_EXPORT_HTML__),
    null,
    { timeout: 20_000 }
  );
  const html = await page.evaluate(
    () => (window as Window & { __MDWORD_LAST_EXPORT_HTML__?: string }).__MDWORD_LAST_EXPORT_HTML__ ?? ""
  );
  expect(html).toContain("font-size:12px");
});

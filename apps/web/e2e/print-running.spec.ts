import { test, expect } from "@playwright/test";

test("Paged.js print preview starts on page 1 with repeating header and footer", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".ProseMirror")).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("prop-title").fill("Audit report");
  await page.locator(".ProseMirror").click();
  await page.keyboard.insertText(
    Array.from({ length: 28 }, (_, i) => `Paragraph ${i + 1}. ${"Lorem ipsum dolor sit amet. ".repeat(6)}`).join(
      "\n\n"
    )
  );
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByRole("menuitem", { name: "Export PDF", exact: true }).click();
  await page.waitForFunction(
    () => Boolean((window as Window & { __MDWORD_LAST_EXPORT_HTML__?: string }).__MDWORD_LAST_EXPORT_HTML__)
  );
  const html = await page.evaluate(
    () => (window as Window & { __MDWORD_LAST_EXPORT_HTML__?: string }).__MDWORD_LAST_EXPORT_HTML__ ?? ""
  );
  expect(html).not.toContain("<thead>");
  await page.setContent(html, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.documentElement.dataset.pagedReady === "1", null, {
    timeout: 15_000
  });
  const pages = page.locator(".pagedjs_page");
  expect(await pages.count()).toBeGreaterThan(1);
  const first = (await pages.nth(0).innerText()).replace(/\s+/g, " ");
  const second = (await pages.nth(1).innerText()).replace(/\s+/g, " ");
  expect(first).toMatch(/Paragraph 1/);
  expect(second).not.toMatch(/Paragraph 1\./);
  expect(second).toMatch(/Paragraph \d+/);
  expect(html).toContain("@top-left");
  expect(html).toContain("header-left:Audit report");
  const headers = page.locator(".pagedjs_margin-top-left.hasContent");
  expect(await headers.count()).toBeGreaterThan(1);
  // The text must really be drawn: an invalid content value leaves the box empty in the PDF.
  const drawn = await page.evaluate(() => {
    const box = document.querySelector(".pagedjs_margin-top-left .pagedjs_margin-content");
    return box ? getComputedStyle(box, "::after").content : "";
  });
  expect(drawn).toContain("Audit report");
});

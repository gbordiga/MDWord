import { test, expect, devices, type Page, type Route } from "@playwright/test";

const KEY = "sk-or-v1-test0123456789abcdef0123456789";

function sse(chunks: unknown[]): string {
  return chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join("") + "data: [DONE]\n\n";
}

const base = { id: "gen-1", object: "chat.completion.chunk", created: 1, model: "qwen/qwen3.8-flash" };

function toolCall(name: string, args: unknown, id = "call_1"): string {
  return sse([
    {
      ...base,
      choices: [
        {
          index: 0,
          delta: {
            role: "assistant",
            content: null,
            tool_calls: [{ index: 0, id, type: "function", function: { name, arguments: JSON.stringify(args) } }]
          },
          finish_reason: null
        }
      ]
    },
    { ...base, choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] },
    { ...base, choices: [], usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120, cost: 0.0005 } }
  ]);
}

function text(content: string): string {
  return sse([
    { ...base, choices: [{ index: 0, delta: { role: "assistant", content }, finish_reason: null }] },
    { ...base, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] },
    { ...base, choices: [], usage: { prompt_tokens: 150, completion_tokens: 10, total_tokens: 160, cost: 0.0004 } }
  ]);
}

const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS"
};

async function mockOpenRouter(page: Page, replies: string[]) {
  const requests: { headers: Record<string, string>; body: Record<string, unknown> }[] = [];
  await page.route("https://openrouter.ai/**", async (route: Route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    if (req.url().includes("/api/v1/models")) {
      return route.fulfill({ status: 200, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify({ data: [] }) });
    }
    if (req.url().includes("/chat/completions")) {
      requests.push({ headers: req.headers(), body: JSON.parse(req.postData() ?? "{}") });
      const body = replies[Math.min(requests.length - 1, replies.length - 1)]!;
      return route.fulfill({ status: 200, headers: { ...cors, "content-type": "text/event-stream" }, body });
    }
    return route.fulfill({ status: 404, headers: cors, body: "{}" });
  });
  return requests;
}

async function withKey(page: Page, accepted = true) {
  await page.addInitScript(
    ([key, ok]) => {
      localStorage.setItem("mdword.assistant.openrouterKey", key as string);
      localStorage.setItem(
        "mdword.assistant.settings",
        JSON.stringify({
          modelId: "qwen/qwen3.8-flash",
          spendCapUsd: 3,
          privacyOnly: true,
          zdrOnly: true,
          noticeAccepted: ok
        })
      );
    },
    [KEY, accepted]
  );
}

async function openAssistant(page: Page) {
  await page.goto("/");
  const prose = page.locator(".ProseMirror");
  await expect(prose).toBeVisible({ timeout: 20_000 });
  // The assistant sidebar is open from the start.
  await expect(page.getByTestId("assistant-panel")).toBeVisible();
  return prose;
}

test("without a key the input is disabled and settings are offered", async ({ page }) => {
  await mockOpenRouter(page, [text("unused")]);
  await openAssistant(page);
  await expect(page.getByTestId("assistant-input")).toBeDisabled();
  await expect(page.getByTestId("assistant-nokey")).toBeVisible();
  await page.getByTestId("assistant-nokey-open").click();
  await expect(page.getByTestId("assistant-settings")).toBeVisible();
  await expect(page.getByTestId("assistant-sign-in")).toBeVisible();
  await page.getByTestId("assistant-key-input").fill("not a key");
  await page.getByTestId("assistant-key-save").click();
  await expect(page.getByTestId("assistant-settings").getByRole("alert")).toBeVisible();
  await page.getByTestId("assistant-key-input").fill(KEY);
  await page.getByTestId("assistant-key-save").click();
  await expect(page.getByTestId("assistant-key-masked")).toContainText("sk-or-");
  await expect(page.getByTestId("assistant-key-masked")).not.toContainText("0123456789abcdef0123");
});

test("a proposed edit changes nothing until Apply, and Apply is one undo step", async ({ page }) => {
  await withKey(page);
  const requests = await mockOpenRouter(page, [
    toolCall("editFile", { path: "Untitled-1.md", edits: [{ oldText: "Hello world", newText: "Hello there" }] }),
    text("I changed the greeting.")
  ]);
  const prose = await openAssistant(page);
  await prose.click();
  await page.keyboard.type("Hello world");
  await expect(prose).toContainText("Hello world");

  await page.getByTestId("assistant-input").fill("Make the greeting friendlier");
  await page.getByTestId("assistant-send").click();

  const card = page.getByTestId("assistant-edit-card");
  await expect(card).toBeVisible({ timeout: 15_000 });
  await expect(card).toContainText("Hello there");
  await expect(prose).toContainText("Hello world");
  await expect(prose).not.toContainText("Hello there");

  await page.getByTestId("assistant-apply").click();
  await expect(prose).toContainText("Hello there");
  await expect(card).toHaveCount(0);
  await expect(page.getByTestId("assistant-work").last()).toContainText("Applied the edit");
  await expect(page.getByTestId("assistant-message")).toContainText("I changed the greeting.", { timeout: 15_000 });
  await expect(page.getByTestId("assistant-cost")).toContainText("$0.0009");

  await prose.click();
  await page.keyboard.press("ControlOrMeta+Z");
  await expect(prose).toContainText("Hello world");
  await expect(prose).not.toContainText("Hello there");

  expect(requests[0]!.headers.authorization).toBe(`Bearer ${KEY}`);
  const provider = requests[0]!.body.provider as { data_collection?: string; zdr?: boolean } | undefined;
  expect(provider?.data_collection).toBe("deny");
  expect(provider?.zdr).toBe(true);
  const tools = (requests[0]!.body.tools as { function?: { name: string } }[])
    .map((t) => t.function?.name)
    .filter((name): name is string => Boolean(name))
    .sort();
  expect(tools).toEqual([
    "deleteFile",
    "editFile",
    "generateImage",
    "listDocuments",
    "listFiles",
    "readDocument",
    "readFile",
    "search",
    "writeFile"
  ]);
  expect(JSON.stringify(requests[0]!.body.messages)).toContain("Make the greeting friendlier");
});

test("without an open folder a new file is refused before any card is shown", async ({ page }) => {
  await withKey(page);
  const requests = await mockOpenRouter(page, [
    toolCall("writeFile", { path: "notes.md", content: "# Notes\n" }),
    text("I need a folder first.")
  ]);
  await openAssistant(page);
  await page.getByTestId("assistant-input").fill("Create a notes file");
  await page.getByTestId("assistant-input").press("Enter");
  await expect(page.getByTestId("assistant-message")).toContainText("I need a folder first.", { timeout: 15_000 });
  await expect(page.getByTestId("assistant-edit-card")).toHaveCount(0);
  expect(JSON.stringify(requests[1]!.body.messages)).toContain("No folder is open");
});

test("Discard leaves the document alone and tells the model", async ({ page }) => {
  await withKey(page);
  const requests = await mockOpenRouter(page, [
    toolCall("editFile", { path: "Untitled-1.md", edits: [{ oldText: "Hello world", newText: "Goodbye" }] }),
    text("Understood.")
  ]);
  const prose = await openAssistant(page);
  await prose.click();
  await page.keyboard.type("Hello world");
  await page.getByTestId("assistant-input").fill("Change it");
  await page.getByTestId("assistant-input").press("Enter");
  await expect(page.getByTestId("assistant-edit-card")).toBeVisible({ timeout: 15_000 });
  await page.getByTestId("assistant-discard").click();
  await expect(page.getByTestId("assistant-edit-card")).toHaveAttribute("data-status", "discarded");
  await expect(prose).toContainText("Hello world");
  await expect(page.getByTestId("assistant-message")).toContainText("Understood.", { timeout: 15_000 });
  expect(JSON.stringify(requests[1]!.body.messages)).toContain("declined");
});

test("an edit that no longer applies is refused and nothing is written", async ({ page }) => {
  await withKey(page);
  await mockOpenRouter(page, [
    toolCall("editFile", { path: "Untitled-1.md", edits: [{ oldText: "Hello world", newText: "Hi" }] }),
    text("Done.")
  ]);
  const prose = await openAssistant(page);
  await prose.click();
  await page.keyboard.type("Hello world");
  await page.getByTestId("assistant-input").fill("Shorten it");
  await page.getByTestId("assistant-input").press("Enter");
  await expect(page.getByTestId("assistant-edit-card")).toBeVisible({ timeout: 15_000 });
  // The user keeps typing while the card is open.
  await prose.click();
  await page.keyboard.press("Control+A");
  await page.keyboard.type("Something else entirely");
  await page.getByTestId("assistant-apply").click();
  await expect(page.getByTestId("assistant-edit-card")).toHaveAttribute("data-status", "stale");
  await expect(prose).toContainText("Something else entirely");
});

test("Stop ends a turn that is waiting on an edit", async ({ page }) => {
  await withKey(page);
  await mockOpenRouter(page, [
    toolCall("editFile", { path: "Untitled-1.md", edits: [{ oldText: "Hello world", newText: "Hi" }] })
  ]);
  const prose = await openAssistant(page);
  await prose.click();
  await page.keyboard.type("Hello world");
  await page.getByTestId("assistant-input").fill("Shorten it");
  await page.getByTestId("assistant-input").press("Enter");
  await expect(page.getByTestId("assistant-edit-card")).toBeVisible({ timeout: 15_000 });
  await page.getByTestId("assistant-stop").click();
  await expect(page.getByTestId("assistant-edit-card")).toHaveAttribute("data-status", "discarded");
  await expect(page.getByTestId("assistant-send")).toBeVisible();
  await expect(prose).toContainText("Hello world");
});

test("requests to other origins are not made by the assistant", async ({ page }) => {
  await withKey(page);
  const seen: string[] = [];
  page.on("request", (r) => {
    if (!r.url().startsWith("http://127.0.0.1") && !r.url().startsWith("data:") && !r.url().startsWith("blob:")) {
      seen.push(new URL(r.url()).origin);
    }
  });
  await mockOpenRouter(page, [text("Hi")]);
  await openAssistant(page);
  await page.getByTestId("assistant-input").fill("Hello");
  await page.getByTestId("assistant-input").press("Enter");
  await expect(page.getByTestId("assistant-message")).toBeVisible({ timeout: 15_000 });
  expect(new Set(seen)).toEqual(new Set(["https://openrouter.ai"]));
});

test("past conversations can be listed, reopened, searched and deleted", async ({ page }) => {
  await withKey(page);
  await mockOpenRouter(page, [text("First answer."), text("Second answer.")]);
  await openAssistant(page);
  const input = page.getByTestId("assistant-input");

  await input.fill("Tell me about alpha");
  await page.getByTestId("assistant-send").click();
  await expect(page.getByTestId("assistant-message")).toContainText("First answer.", { timeout: 15_000 });
  await page.getByTestId("assistant-new-chat").click();
  await expect(page.getByTestId("assistant-user")).toHaveCount(0);

  await input.fill("Explain beta");
  await page.getByTestId("assistant-send").click();
  await expect(page.getByTestId("assistant-message")).toContainText("Second answer.", { timeout: 15_000 });

  await page.getByTestId("assistant-open-history").click();
  const items = page.getByTestId("assistant-history-item");
  await expect(items).toHaveCount(2);
  await expect(items.first()).toContainText("Explain beta");
  await expect(items.first()).toHaveAttribute("data-active", "true");

  await page.getByTestId("assistant-history-search").fill("alpha");
  await expect(items).toHaveCount(1);
  await items.first().getByRole("button").first().click();
  await expect(page.getByTestId("assistant-user")).toContainText("Tell me about alpha");
  await expect(page.getByTestId("assistant-message")).toContainText("First answer.");

  await page.getByTestId("assistant-open-history").click();
  const alpha = items.filter({ hasText: "Tell me about alpha" });
  await alpha.hover();
  await alpha.getByTestId("assistant-history-delete").click();
  await page.getByTestId("assistant-history-delete-confirm").click();
  await expect(items).toHaveCount(1);
  await expect(items.first()).toContainText("Explain beta");
  await page.getByTestId("assistant-history-back").click();
  await expect(page.getByTestId("assistant-user")).toHaveCount(0);
});

test("suggestions fill the composer and deleting all conversations asks first", async ({ page }) => {
  await withKey(page);
  await mockOpenRouter(page, [text("Hi.")]);
  await openAssistant(page);
  await page.getByTestId("assistant-suggestions").getByRole("button").first().click();
  await expect(page.getByTestId("assistant-input")).not.toHaveValue("");
  await expect(page.getByTestId("assistant-input")).toBeFocused();

  await page.getByTestId("assistant-open-settings").click();
  await page.getByTestId("assistant-clear-history").click();
  await expect(page.getByTestId("assistant-clear-history-confirm")).toBeVisible();
  await page.getByTestId("assistant-clear-history-confirm").click();
  await expect(page.getByTestId("assistant-clear-history")).toBeVisible();
});

test("web search is on by default, can be turned off from the composer, and adds the server tool", async ({ page }) => {
  await withKey(page);
  const requests = await mockOpenRouter(page, [text("One."), text("Two.")]);
  await openAssistant(page);
  const toggle = page.getByTestId("assistant-web-toggle");
  await expect(toggle).toHaveAttribute("aria-pressed", "true");

  await page.getByTestId("assistant-input").fill("first");
  await page.getByTestId("assistant-send").click();
  await expect(page.getByTestId("assistant-message").first()).toContainText("One.", { timeout: 15_000 });
  const firstTools = requests[0]!.body.tools as { type: string; parameters?: { max_uses?: number } }[];
  expect(firstTools.some((t) => t.type === "openrouter:web_search" && t.parameters?.max_uses === 3)).toBe(true);

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await page.getByTestId("assistant-input").fill("second");
  await page.getByTestId("assistant-send").click();
  await expect(page.getByTestId("assistant-message").last()).toContainText("Two.", { timeout: 15_000 });
  expect(JSON.stringify(requests[1]!.body.tools ?? [])).not.toContain("openrouter:web_search");

  await page.getByTestId("assistant-open-settings").click();
  await expect(page.getByTestId("assistant-web-search")).not.toBeChecked();
});

test("the model can edit frontmatter and mdoc, and invalid layout is refused", async ({ page }) => {
  await withKey(page);
  const requests = await mockOpenRouter(page, [
    toolCall("editFile", { path: "Untitled-1.md", edits: [{ oldText: "top: 20mm", newText: "top: 20" }] }),
    toolCall("editFile", { path: "Untitled-1.md", edits: [{ oldText: "orientation: portrait", newText: "orientation: landscape" }] }),
    text("Done.")
  ]);
  await openAssistant(page);
  await page.getByTestId("assistant-input").fill("Make it landscape");
  await page.getByTestId("assistant-send").click();
  const card = page.getByTestId("assistant-edit-card");
  await expect(card).toBeVisible({ timeout: 20_000 });
  await expect(card).toContainText("landscape");
  // the first, invalid attempt (margin without unit) was sent back to the model as an error
  const second = JSON.stringify(requests[1]!.body.messages);
  expect(second).toContain("mdoc.margins.top");
  await page.getByTestId("assistant-apply").click();
  await expect(card).toHaveCount(0);
  await expect(page.getByTestId("assistant-work").last()).toContainText("Applied the edit");
});

test("on a narrow screen the assistant opens full height from the tab bar and edits work", async ({ browser }) => {
  const context = await browser.newContext({ ...devices["iPhone 13"] });
  const page = await context.newPage();
  await withKey(page);
  await mockOpenRouter(page, [
    toolCall("editFile", { path: "Untitled-1.md", edits: [{ oldText: "orientation: portrait", newText: "orientation: landscape" }] }),
    text("Done.")
  ]);
  try {
    await page.goto("/");
    await expect(page.locator(".ProseMirror")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("topbar-assistant")).toBeHidden();
    await page.getByTestId("mobile-tab-bar").getByRole("button", { name: "Assistant" }).click();
    const sheet = page.getByTestId("sheet-assistant");
    await expect(sheet).toBeVisible();
    await expect(page.getByTestId("assistant-panel")).toBeVisible();

    await page.getByTestId("assistant-input").fill("Make it landscape");
    await page.getByTestId("assistant-send").click();
    const card = page.getByTestId("assistant-edit-card");
    await expect(card).toBeVisible({ timeout: 20_000 });
    const overflow = await page.evaluate(() => {
      const el = document.querySelector("[data-testid=assistant-panel]") as HTMLElement;
      return { panel: el.scrollWidth > el.clientWidth + 1, doc: document.documentElement.scrollWidth > window.innerWidth + 1 };
    });
    expect(overflow).toEqual({ panel: false, doc: false });
    await page.getByTestId("assistant-apply").click();
    await expect(card).toHaveCount(0);
    await expect(page.getByTestId("assistant-work").last()).toContainText("Applied the edit");
    await expect(page.getByTestId("assistant-message").last()).toContainText("Done.", { timeout: 15_000 });

    await page.getByTestId("assistant-close").click();
    await expect(sheet).toBeHidden();
    await expect(page.locator(".ProseMirror")).toBeVisible();
  } finally {
    await context.close();
  }
});

test("a web search shows as a step with the sites it used", async ({ page }) => {
  await withKey(page);
  const cited = sse([
    {
      ...base,
      choices: [
        {
          index: 0,
          delta: {
            role: "assistant",
            content: "It is 3.",
            annotations: [
              { type: "url_citation", url_citation: { url: "https://www.example.com/a", title: "Example", content: "", start_index: 0, end_index: 1 } },
              { type: "url_citation", url_citation: { url: "https://docs.other.org/b", title: "Other", content: "", start_index: 0, end_index: 1 } }
            ]
          },
          finish_reason: null
        }
      ]
    },
    { ...base, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] },
    { ...base, choices: [], usage: { prompt_tokens: 150, completion_tokens: 10, total_tokens: 160, cost: 0.002 } }
  ]);
  await mockOpenRouter(page, [cited]);
  await openAssistant(page);
  await page.getByTestId("assistant-web-toggle").click();
  await page.getByTestId("assistant-input").fill("What is the current value?");
  await page.getByTestId("assistant-send").click();
  await expect(page.getByTestId("assistant-message").last()).toContainText("It is 3.", { timeout: 15_000 });
  await page.getByTestId("assistant-work").click();
  await expect(page.getByTestId("assistant-work")).toContainText("example.com");
  await expect(page.getByTestId("assistant-work")).toContainText("docs.other.org");
});

test("steps accordion shows last three steps, keeps spinner on last step, and keeps thinking collapsed", async ({ page }) => {
  await withKey(page);
  const thoughtAndTool = sse([
    {
      ...base,
      choices: [
        {
          index: 0,
          delta: {
            role: "assistant",
            reasoning: "First line of reasoning\nSecond hidden detail"
          },
          finish_reason: null
        }
      ]
    },
    {
      ...base,
      choices: [
        {
          index: 0,
          delta: {
            tool_calls: [{ index: 0, id: "call_1", type: "function", function: { name: "listFiles", arguments: "{}" } }]
          },
          finish_reason: null
        }
      ]
    },
    { ...base, choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] },
    { ...base, choices: [], usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120, cost: 0.0005 } }
  ]);

  let releaseFinal!: () => void;
  const finalGate = new Promise<void>((resolve) => {
    releaseFinal = resolve;
  });
  const replies = [
    thoughtAndTool,
    toolCall("search", { query: "alpha" }, "call_2"),
    toolCall("search", { query: "beta" }, "call_3"),
    text("All done.")
  ];
  let callCount = 0;
  await page.route("https://openrouter.ai/**", async (route: Route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    if (req.url().includes("/api/v1/models")) {
      return route.fulfill({ status: 200, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify({ data: [] }) });
    }
    if (req.url().includes("/chat/completions")) {
      const idx = callCount++;
      if (idx === 3) await finalGate;
      const body = replies[Math.min(idx, replies.length - 1)]!;
      return route.fulfill({ status: 200, headers: { ...cors, "content-type": "text/event-stream" }, body });
    }
    return route.fulfill({ status: 404, headers: cors, body: "{}" });
  });

  await openAssistant(page);
  await page.getByTestId("assistant-input").fill("Inspect the workspace");
  await page.getByTestId("assistant-send").click();

  const work = page.getByTestId("assistant-work");
  const toggle = work.locator("button", { hasText: "4 steps" });
  await expect(toggle).toBeVisible({ timeout: 15_000 });
  // While the 4th API call is in flight, no standalone Thinking line appears below,
  // and the last step keeps the spinner.
  await expect(page.getByTestId("assistant-thinking")).toHaveCount(0);
  await expect(work).toHaveAttribute("data-status", "running");
  await expect(work.getByTestId("assistant-tool")).toHaveCount(3);
  await expect(work.getByTestId("assistant-tool").last().locator(".animate-spin")).toHaveCount(1);
  await expect(work.getByTestId("assistant-thought")).toHaveCount(0);

  // Expanding reveals the 4th (earliest) step: the thought, collapsed like the other steps.
  await toggle.click();
  const thought = work.getByTestId("assistant-thought");
  await expect(thought).toBeVisible();
  const thoughtToggle = thought.locator("button");
  await expect(thoughtToggle).toHaveAttribute("aria-expanded", "false");
  await thoughtToggle.click();
  await expect(thoughtToggle).toHaveAttribute("aria-expanded", "true");
  await expect(thought).toContainText("Second hidden detail");

  // Releasing the final answer finishes the work group.
  releaseFinal();
  await expect(page.getByTestId("assistant-message").last()).toContainText("All done.", { timeout: 15_000 });
  await expect(work).toHaveAttribute("data-status", "done");
  await expect(work.locator(".animate-spin")).toHaveCount(0);
});

import { describe, expect, it } from "vitest";
import type { ModelInfo } from "@mdword/agent";
import { assistantTextModels } from "./modelPickerList";

function model(id: string, name: string, extra: Partial<ModelInfo> = {}): ModelInfo {
  return {
    id,
    name,
    contextLength: 0,
    promptPrice: 0,
    completionPrice: 0,
    supportsTools: true,
    expired: false,
    intelligence: null,
    intelligenceEstimated: false,
    codingIndex: null,
    agenticIndex: null,
    created: 0,
    outputModalities: ["text"],
    imageTokenPrice: 0,
    ...extra
  };
}

describe("assistantTextModels", () => {
  it("keeps every tool model and sorts by display name", () => {
    const list = assistantTextModels(
      [
        model("openai/gpt-6-luna", "OpenAI: GPT-6 Luna"),
        model("anthropic/claude-haiku-5.5", "Anthropic: Claude Haiku 5.5"),
        model("openai/gpt-6-luna:batch", "OpenAI: GPT-6 Luna Batch"),
        model("~openai/gpt-6-luna-latest", "OpenAI: GPT-6 Luna Latest"),
        model("acme/no-tools", "Acme: No tools", { supportsTools: false }),
        model("old/expired", "Old: Expired", { expired: true })
      ],
      "anthropic/claude-haiku-5.5"
    );
    expect(list.map((item) => item.id)).toEqual(["anthropic/claude-haiku-5.5", "openai/gpt-6-luna"]);
  });

  it("keeps the current model when it is missing from the live list", () => {
    const list = assistantTextModels([model("openai/gpt-6-luna", "OpenAI: GPT-6 Luna")], "qwen/qwen3.8-flash");
    expect(list.map((item) => item.id)).toEqual(["openai/gpt-6-luna", "qwen/qwen3.8-flash"]);
  });
});

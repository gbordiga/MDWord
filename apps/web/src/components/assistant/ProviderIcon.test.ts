import { describe, expect, it } from "vitest";
import { providerMarkKey, providerSlug } from "./providerMarks";

describe("provider marks", () => {
  it("maps OpenRouter provider prefixes to vendor marks", () => {
    expect(providerSlug("openai/gpt-6-luna")).toBe("openai");
    expect(providerSlug("~anthropic/claude-sonnet-latest")).toBe("anthropic");
    expect(providerSlug("meta-llama/llama-4")).toBe("meta");
    expect(providerSlug("x-ai/grok-4")).toBe("xai");
    expect(providerSlug("z-ai/glm-5.3-flash")).toBe("zai");
    expect(providerMarkKey("deepseek/deepseek-v4.1-flash-1017")).toBe("deepseek");
    expect(providerMarkKey("anthropic/claude-haiku-5.5")).toBe("anthropic");
    expect(providerMarkKey("google/gemini-4-argon")).toBe("gemini");
    expect(providerMarkKey("tencent/hy4")).toBe("tencent");
    expect(providerMarkKey("meta/muse-spark-1.3")).toBe("meta");
    expect(providerMarkKey("moonshotai/kimi-k2")).toBe("kimi");
    expect(providerMarkKey("qwen/qwen3.8-flash")).toBe("qwen");
    expect(providerMarkKey("acme/writer")).toBeNull();
  });
});

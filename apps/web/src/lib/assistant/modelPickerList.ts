import { modelDisplayName, type ModelInfo } from "@mdword/agent";

/**
 * Text models the assistant can run: tool calling, not expired, every live id.
 * The current model stays in the list even when it no longer qualifies.
 */
export function assistantTextModels(models: ModelInfo[] | null, current: string): ModelInfo[] {
  const live = models ?? [];
  const usable = live.filter(
    (model) => model.supportsTools && !model.expired && !model.id.endsWith(":batch") && !model.id.startsWith("~")
  );
  if (current && !usable.some((model) => model.id === current)) {
    const found = live.find((model) => model.id === current);
    usable.push(
      found ?? {
        id: current,
        name: current,
        contextLength: 0,
        promptPrice: 0,
        completionPrice: 0,
        supportsTools: false,
        expired: false,
        intelligence: null,
        intelligenceEstimated: false,
        codingIndex: null,
        agenticIndex: null,
        created: 0,
        outputModalities: ["text"],
        imageTokenPrice: 0
      }
    );
  }
  return usable.sort((a, b) =>
    modelDisplayName(a.name, a.id).localeCompare(modelDisplayName(b.name, b.id), "en", { sensitivity: "base" })
  );
}

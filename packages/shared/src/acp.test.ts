import { describe, expect, it } from "vitest";
import { ACP_PRESETS, ACP_PRESET_SPECS } from "./acp";

describe("ACP preset definitions", () => {
  it("covers claude, gemini, codex, and custom presets", () => {
    expect(ACP_PRESETS).toEqual(["claude", "gemini", "codex", "custom"]);
    expect(ACP_PRESET_SPECS.map((spec) => spec.preset)).toEqual(["claude", "gemini", "codex"]);
  });

  it("defines non-empty binaries and npx fallbacks for every built-in preset", () => {
    for (const spec of ACP_PRESET_SPECS) {
      expect(spec.label.length).toBeGreaterThan(0);
      expect(spec.binary.length).toBeGreaterThan(0);
      expect(spec.npxPackage.length).toBeGreaterThan(0);
    }
  });
});

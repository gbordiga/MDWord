import { describe, expect, it } from "vitest";
import { ACP_PRESETS, ACP_PRESET_SPECS, ALL_AGENT_IDS } from "./acp";

describe("ACP preset definitions", () => {
  it("covers agy, claude, codex, cursor, grok, and opencode", () => {
    expect(ACP_PRESETS).toEqual(["agy", "claude", "codex", "cursor", "grok", "opencode"]);
    expect(ACP_PRESET_SPECS.map((spec) => spec.preset)).toEqual(["agy", "claude", "codex", "cursor", "grok", "opencode"]);
    expect(ALL_AGENT_IDS).toEqual(["agy", "claude", "codex", "cursor", "grok", "opencode", "openrouter"]);
  });

  it("defines non-empty registry ids and binaries for every built-in preset", () => {
    for (const spec of ACP_PRESET_SPECS) {
      expect(spec.label.length).toBeGreaterThan(0);
      expect(spec.registryId.length).toBeGreaterThan(0);
      expect(spec.binary.length).toBeGreaterThan(0);
      if (spec.npxPackage !== undefined) {
        expect(spec.npxPackage.length).toBeGreaterThan(0);
      }
      if (spec.installHint !== undefined) {
        expect(spec.installHint.length).toBeGreaterThan(0);
      }
    }
  });
});

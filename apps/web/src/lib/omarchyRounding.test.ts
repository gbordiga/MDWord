import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { OMARCHY_ROUNDING_BOOT_SCRIPT } from "./omarchyRoundingBoot";
import { parseHyprlandRounding } from "./omarchyRounding";

describe("Hyprland rounding boot", () => {
  it("accepts only a bounded integer radius", () => {
    expect(parseHyprlandRounding(0)).toBe(0);
    expect(parseHyprlandRounding(8)).toBe(8);
    expect(parseHyprlandRounding(-1)).toBeNull();
    expect(parseHyprlandRounding(1.5)).toBeNull();
    expect(parseHyprlandRounding("8")).toBeNull();
    expect(OMARCHY_ROUNDING_BOOT_SCRIPT).toContain("data-hyprland-rounding");
    expect(OMARCHY_ROUNDING_BOOT_SCRIPT).toContain("--md-radius");
  });

  it("rounds window chrome and leaves the writing page alone", () => {
    const css = readFileSync(path.resolve(__dirname, "../app/globals.css"), "utf8");
    expect(css).toContain("html[data-hyprland-rounding] .md-ui-scale:is(");
    expect(css).toContain("html[data-hyprland-rounding] .md-ui-scale ");
    expect(css).toContain("html[data-hyprland-rounding] .md-ui-scale.rounded-t-2xl");
    expect(css).toContain("html[data-hyprland-rounding] .md-ui-scale.sm\\:rounded-xl");
    expect(css).toContain('html[data-hyprland-rounding][data-chrome="desktop"] .md-ui-scale.chrome-desktop\\:rounded-xl');
    expect(css).toContain("--md-radius-small");
    expect(css).toContain("html[data-hyprland-rounding] .page-inner");
    expect(css).toContain('[data-testid="frontmatter-inline"]');
  });
});

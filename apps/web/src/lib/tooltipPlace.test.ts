import { describe, expect, it } from "vitest";
import { placeTooltip } from "./tooltipPlace";

describe("placeTooltip", () => {
  it("centers the tooltip under the trigger", () => {
    const box = placeTooltip({ centerX: 200, bottom: 40 }, 100, 1280);
    expect(box.left).toBe(150);
    expect(box.top).toBe(48);
  });

  it("keeps a right-edge tooltip inside the window", () => {
    const box = placeTooltip({ centerX: 1258, bottom: 36 }, 174, 1280);
    expect(box.left + 174).toBeLessThanOrEqual(1280 - 8);
    expect(box.left).toBeGreaterThanOrEqual(8);
    expect(box.left).toBeLessThan(1258 - 174 / 2);
  });

  it("accounts for interface zoom when converting viewport pixels to CSS offsets", () => {
    const box = placeTooltip({ centerX: 400, bottom: 32 }, 107, 1280, 0.8);
    const painted = 107 * 0.8;
    expect(box.left * 0.8 + painted / 2).toBeCloseTo(400, 5);
    expect(box.top * 0.8).toBeCloseTo(40, 5);

    const zoomed = placeTooltip({ centerX: 400, bottom: 40 }, 110, 1280, 1.2);
    expect(zoomed.left * 1.2 + (110 * 1.2) / 2).toBeCloseTo(400, 5);
    expect(zoomed.top * 1.2).toBeCloseTo(48, 5);
  });

  it("keeps a zoomed right-edge tooltip inside the window", () => {
    const box = placeTooltip({ centerX: 1262, bottom: 27 }, 174, 1280, 0.8);
    const painted = 174 * 0.8;
    const visualLeft = box.left * 0.8;
    expect(visualLeft).toBeGreaterThanOrEqual(8);
    expect(visualLeft + painted).toBeLessThanOrEqual(1280 - 8);
    expect(visualLeft + painted / 2).toBeLessThan(1262);
  });
});

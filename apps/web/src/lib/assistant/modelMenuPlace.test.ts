import { describe, expect, it } from "vitest";
import { MODEL_MENU_WIDTH, placeModelMenu } from "./modelMenuPlace";

describe("placeModelMenu", () => {
  it("keeps a chip near the right edge inside the window", () => {
    const box = placeModelMenu({ left: 1127, top: 725 }, { width: 1280, height: 800 });
    expect(box.width).toBe(MODEL_MENU_WIDTH);
    expect(box.left + box.width).toBeLessThanOrEqual(1280 - 8);
    expect(box.left).toBeGreaterThanOrEqual(8);
    expect(box.left).toBeLessThan(1127);
    expect(box.bottom).toBe(800 - 725 + 4);
  });

  it("aligns with the chip when the menu fits to the right", () => {
    const box = placeModelMenu({ left: 40, top: 600 }, { width: 1280, height: 800 });
    expect(box.left).toBe(40);
    expect(box.left + box.width).toBeLessThanOrEqual(1280 - 8);
  });

  it("shrinks on a narrow window and accounts for interface zoom", () => {
    const narrow = placeModelMenu({ left: 200, top: 500 }, { width: 280, height: 640 });
    expect(narrow.width).toBe(280 - 16);
    expect(narrow.left).toBe(8);

    const zoomed = placeModelMenu({ left: 900, top: 700 }, { width: 1280, height: 800 }, 1.5);
    expect(zoomed.width).toBe(MODEL_MENU_WIDTH);
    expect(zoomed.left * 1.5 + zoomed.width * 1.5).toBeLessThanOrEqual(1280 - 8);
    expect(zoomed.bottom * 1.5).toBe(800 - 700 + 4);
  });
});

/** Preferred menu width in CSS pixels at 100% interface scale. */
export const MODEL_MENU_WIDTH = 19 * 16;
const MARGIN = 8;
const GAP = 4;

export type ModelMenuBox = {
  left: number;
  bottom: number;
  width: number;
  maxHeight: number;
};

/**
 * Place the model menu in the viewport, opening upward from the chip.
 * `anchor` and `viewport` are viewport pixels. Returned `left`, `bottom`,
 * `width`, and `maxHeight` are CSS pixels for a menu painted with `zoom: scale`,
 * because that zoom also scales fixed offsets.
 */
export function placeModelMenu(
  anchor: { left: number; top: number },
  viewport: { width: number; height: number },
  scale = 1
): ModelMenuBox {
  const zoom = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const width = Math.min(MODEL_MENU_WIDTH, Math.max(0, (viewport.width - MARGIN * 2) / zoom));
  const painted = width * zoom;
  let left = anchor.left;
  if (left + painted > viewport.width - MARGIN) left = viewport.width - MARGIN - painted;
  if (left < MARGIN) left = MARGIN;
  const maxHeight = Math.max(160, (anchor.top - GAP - MARGIN) / zoom);
  return {
    left: left / zoom,
    bottom: (viewport.height - anchor.top + GAP) / zoom,
    width,
    maxHeight
  };
}

const MARGIN = 8;
const GAP = 8;

/**
 * Place a tooltip under its trigger. `anchor` and `viewportWidth` are viewport
 * pixels. `tipWidth` is the tooltip's CSS width before `zoom: scale`. Returned
 * `left` and `top` are CSS pixels for that zoomed tooltip, because zoom also
 * scales fixed offsets.
 */
export function placeTooltip(
  anchor: { centerX: number; bottom: number },
  tipWidth: number,
  viewportWidth: number,
  scale = 1
): { left: number; top: number } {
  const zoom = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const painted = Math.max(0, tipWidth) * zoom;
  let visualLeft = anchor.centerX - painted / 2;
  if (visualLeft + painted > viewportWidth - MARGIN) visualLeft = viewportWidth - MARGIN - painted;
  if (visualLeft < MARGIN) visualLeft = MARGIN;
  return {
    left: visualLeft / zoom,
    top: (anchor.bottom + GAP) / zoom
  };
}

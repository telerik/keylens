/**
 * Whether an element contributes any visible pixels where it sits.
 *
 * - `visible`: hiding the element changed the rendering, so users can see it.
 * - `hidden`: the element paints content of its own but hiding it changed
 *   nothing, so something covers it or it is otherwise not rendered.
 * - `indeterminate`: pixels cannot decide (nothing of its own to paint, a
 *   failed or mismatched capture), so callers must fall back to style checks.
 */
export type VisualPresence = "visible" | "hidden" | "indeterminate";

/** Noise floor for differing pixels (anti-aliasing / font hinting). */
const MIN_DIFFERING_PIXELS = 12;

/** Tiny targets cannot reach the absolute floor, so scale it with the area. */
const MIN_DIFF_AREA_FRACTION = 0.01;

export interface VisualPresenceInput {
  /** Differing pixels between the element shown and hidden; undefined if not comparable. */
  diffPixels: number | undefined;
  /** Pixel area of the captured region. */
  area: number;
  /** Whether the element (or a descendant) has any own paint (text, background, border, outline, replaced content). */
  ownPaint: boolean;
}

export function classifyVisualPresence({
  diffPixels,
  area,
  ownPaint,
}: VisualPresenceInput): VisualPresence {
  if (diffPixels === undefined || area <= 0) return "indeterminate";
  const threshold = Math.min(
    MIN_DIFFERING_PIXELS,
    Math.max(1, Math.floor(area * MIN_DIFF_AREA_FRACTION)),
  );
  if (diffPixels >= threshold) return "visible";
  return ownPaint ? "hidden" : "indeterminate";
}

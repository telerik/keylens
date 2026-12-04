import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";

/** Per-pixel color-difference sensitivity (0-1, smaller = more sensitive). */
const PIXEL_DIFF_THRESHOLD = 0.15;

/** Ignore diffs below this many pixels — noise floor for anti-aliasing/font hinting. */
const MIN_DIFFERING_PIXELS = 12;

/**
 * Returns true when two same-sized focused/unfocused PNG screenshots show a
 * real visual difference. Used as a screenshot-based second opinion when
 * computed-style diffing (self/pseudo-elements/ancestors/descendants) finds
 * no change — catches indicators that diffing can't see at all, e.g. a focus
 * ring drawn inside a `<canvas>` bitmap by page JS, or styling applied via a
 * DOM relationship (sibling/portaled element) computed-style diffing doesn't
 * check.
 */
export function hasVisiblePixelDiff(
  focused: Buffer,
  unfocused: Buffer,
): boolean {
  const a = PNG.sync.read(focused);
  const b = PNG.sync.read(unfocused);
  if (a.width !== b.width || a.height !== b.height) {
    // Different capture dimensions (e.g. a layout shift between captures) —
    // can't compare reliably. Assume a difference so we never silently clear
    // a violation based on uncertain data.
    return true;
  }
  const diffPixels = pixelmatch(a.data, b.data, undefined, a.width, a.height, {
    threshold: PIXEL_DIFF_THRESHOLD,
  });
  return diffPixels >= MIN_DIFFERING_PIXELS;
}

/**
 * Number of visibly differing pixels between two same-sized PNG screenshots,
 * or `undefined` when their dimensions differ (not comparable).
 */
export function countDifferingPixels(
  a: Buffer,
  b: Buffer,
  threshold = PIXEL_DIFF_THRESHOLD,
): number | undefined {
  const first = PNG.sync.read(a);
  const second = PNG.sync.read(b);
  if (first.width !== second.width || first.height !== second.height) {
    return undefined;
  }
  return pixelmatch(
    first.data,
    second.data,
    undefined,
    first.width,
    first.height,
    {
      threshold,
    },
  );
}

/**
 * Strict threshold used only as a second look when the normal comparison saw
 * nothing: finds rings drawn at very low contrast (e.g. 2px at 8% opacity).
 * Measured to stay at zero on plain, text-only, gradient, fractional-size and
 * dark-theme elements, so a hit means a real drawn change, not noise.
 */
const LOW_CONTRAST_THRESHOLD = 0.05;

export function hasLowContrastPixelDiff(
  focused: Buffer,
  unfocused: Buffer,
): boolean {
  const differing = countDifferingPixels(
    focused,
    unfocused,
    LOW_CONTRAST_THRESHOLD,
  );
  return differing !== undefined && differing >= MIN_DIFFERING_PIXELS;
}

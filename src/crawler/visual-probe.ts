import type { Page } from "playwright";
import { countDifferingPixels } from "../utils/pixel-diff.js";
import {
  classifyVisualPresence,
  type VisualPresence,
} from "../utils/visual-presence.js";

/** Padding (px) around an element so outlines and shadows are captured. */
export const PROBE_PADDING = 6;

/**
 * Fast-forwards every CSS animation and transition to its end state before a
 * confirmation screenshot. A focus-triggered ring is then fully drawn, while
 * an ambient animation settles on the same frame in both shots (no false
 * diff). Web Animations API animations are finished too.
 */
export const SETTLE_MOTION_SCRIPT = `(() => {
  if (!document.getElementById("__keylens_settle_motion")) {
    const style = document.createElement("style");
    style.id = "__keylens_settle_motion";
    style.textContent =
      "*, *::before, *::after { animation-duration: 1ms !important; animation-delay: 0s !important; animation-iteration-count: 1 !important; animation-fill-mode: forwards !important; transition-duration: 0s !important; transition-delay: 0s !important; }";
    document.documentElement.appendChild(style);
  }
  for (const a of document.getAnimations()) {
    try { a.finish(); } catch {}
  }
})()`;

const PROBE_ATTRIBUTE = "data-keylens-probe";
const HIDE_STYLE_ID = "__keylens_probe_hide";

/**
 * Tags the focused element and measures its viewport clip (padded and clamped
 * to the viewport) plus whether it paints anything of its own. Returns null
 * when there is no usable focused element or it is entirely off-screen.
 */
const PREPARE_PROBE_SCRIPT = `(() => {
  const el = document.activeElement;
  if (!el || el === document.body || el === document.documentElement) return null;
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return null;
  const PAD = ${PROBE_PADDING};
  const x = Math.max(0, r.left - PAD);
  const y = Math.max(0, r.top - PAD);
  const width = Math.min(window.innerWidth, r.right + PAD) - x;
  const height = Math.min(window.innerHeight, r.bottom + PAD) - y;
  if (width <= 0 || height <= 0) return null;

  const alpha = (c) => {
    const m = /rgba?\\(([^)]+)\\)/.exec(c);
    if (!m) return c && c !== "transparent" ? 1 : 0;
    const parts = m[1].split(/[ ,/]+/).filter(Boolean);
    return parts.length > 3 ? parseFloat(parts[3]) : 1;
  };
  const REPLACED = ["IMG", "SVG", "CANVAS", "VIDEO", "INPUT", "SELECT", "TEXTAREA", "PICTURE", "IFRAME", "OBJECT", "EMBED"];
  const paints = (node) => {
    const cs = getComputedStyle(node);
    if (cs.visibility === "hidden" || cs.display === "none") return false;
    if (alpha(cs.backgroundColor) > 0.1 || cs.backgroundImage !== "none") return true;
    if (cs.boxShadow !== "none") return true;
    if (parseFloat(cs.outlineWidth) > 0 && cs.outlineStyle !== "none") return true;
    for (const side of ["Top", "Right", "Bottom", "Left"]) {
      if (parseFloat(cs["border" + side + "Width"]) > 0 && cs["border" + side + "Style"] !== "none" && alpha(cs["border" + side + "Color"]) > 0.1) return true;
    }
    if (REPLACED.includes(node.tagName.toUpperCase())) return true;
    if (alpha(cs.color) > 0.1) {
      for (const child of node.childNodes) {
        if (child.nodeType === 3 && child.textContent.trim()) return true;
      }
    }
    return false;
  };
  const ownPaint = [el, ...el.querySelectorAll("*")].some(paints);

  document.querySelectorAll("[${PROBE_ATTRIBUTE}]").forEach((n) => n.removeAttribute("${PROBE_ATTRIBUTE}"));
  el.setAttribute("${PROBE_ATTRIBUTE}", "");
  return { clip: { x, y, width, height }, ownPaint };
})()`;

const HIDE_PROBED_SCRIPT = `(() => {
  const style = document.createElement("style");
  style.id = "${HIDE_STYLE_ID}";
  style.textContent = "[${PROBE_ATTRIBUTE}] { visibility: hidden !important; }";
  document.documentElement.appendChild(style);
})()`;

const CLEANUP_PROBE_SCRIPT = `(() => {
  const style = document.getElementById("${HIDE_STYLE_ID}");
  if (style) style.remove();
  document.querySelectorAll("[${PROBE_ATTRIBUTE}]").forEach((n) => n.removeAttribute("${PROBE_ATTRIBUTE}"));
})()`;

interface ProbePrepared {
  clip: { x: number; y: number; width: number; height: number };
  ownPaint: boolean;
}

/**
 * Decides whether the currently focused element contributes any visible
 * pixels, independent of *why* it might not (covered by an overlay, painted
 * over by a same-colour pseudo-element, filtered away, ...): screenshots its
 * padded region as-is and again with the element set to `visibility:hidden`.
 * Identical renderings mean the element is not visible.
 *
 * Never throws: any failure yields `indeterminate`, so callers fall back to
 * their style-based answer rather than flipping a verdict on uncertain data.
 */
export async function probeFocusedElementPresence(
  page: Page,
  options: { settleMotion?: boolean } = {},
): Promise<VisualPresence> {
  try {
    if (options.settleMotion) {
      await page.evaluate(SETTLE_MOTION_SCRIPT);
    }
    const prepared = (await page.evaluate(
      PREPARE_PROBE_SCRIPT,
    )) as ProbePrepared | null;
    if (!prepared) return "indeterminate";

    try {
      const shown = await page.screenshot({ clip: prepared.clip, type: "png" });
      await page.evaluate(HIDE_PROBED_SCRIPT);
      const hidden = await page.screenshot({
        clip: prepared.clip,
        type: "png",
      });
      return classifyVisualPresence({
        diffPixels: countDifferingPixels(shown, hidden),
        area: prepared.clip.width * prepared.clip.height,
        ownPaint: prepared.ownPaint,
      });
    } finally {
      await page.evaluate(CLEANUP_PROBE_SCRIPT).catch(() => undefined);
    }
  } catch {
    return "indeterminate";
  }
}

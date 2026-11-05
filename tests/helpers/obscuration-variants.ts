/**
 * Generated focus-not-obscured variants. Each label is fixed by construction
 * (what a user would see), not by any detector, so a disagreement is a gap.
 * `partial` marks genuinely ambiguous cases that are reported but not scored.
 */
export type Label = "covered" | "clear" | "partial";

const T = `<button id="t">Target button</button>`;
const BASE = `body{margin:0;font:16px sans-serif;background:#fff}#t{position:absolute;left:60px;top:60px;padding:10px 20px;z-index:1}`;
const FULL = `position:absolute;left:40px;top:40px;width:260px;height:80px;z-index:10;`;

// label: covered | clear | partial (ambiguous, reported but not scored)
const VARIANTS: ReadonlyArray<readonly [string, Label, string, string]> = [
  [
    "opaque-bg",
    "covered",
    `#c{${FULL}background:#fff}`,
    `${T}<div id="c"></div>`,
  ],
  [
    "opaque-colored",
    "covered",
    `#c{${FULL}background:#336}`,
    `${T}<div id="c"></div>`,
  ],
  [
    "transparent",
    "clear",
    `#c{${FULL}background:transparent}`,
    `${T}<div id="c"></div>`,
  ],
  [
    "rgba-0.02",
    "clear",
    `#c{${FULL}background:rgba(255,255,255,.02)}`,
    `${T}<div id="c"></div>`,
  ],
  [
    "rgba-0.5",
    "partial",
    `#c{${FULL}background:rgba(255,255,255,.5)}`,
    `${T}<div id="c"></div>`,
  ],
  [
    "rgba-0.95",
    "covered",
    `#c{${FULL}background:rgba(255,255,255,.95)}`,
    `${T}<div id="c"></div>`,
  ],
  [
    "opacity-0-cover",
    "clear",
    `#c{${FULL}background:#fff;opacity:0}`,
    `${T}<div id="c"></div>`,
  ],
  [
    "visibility-hidden-cover",
    "clear",
    `#c{${FULL}background:#fff;visibility:hidden}`,
    `${T}<div id="c"></div>`,
  ],
  [
    "display-none-cover",
    "clear",
    `#c{${FULL}background:#fff;display:none}`,
    `${T}<div id="c"></div>`,
  ],
  [
    "clip-path-empty-cover",
    "clear",
    `#c{${FULL}background:#fff;clip-path:inset(100%)}`,
    `${T}<div id="c"></div>`,
  ],
  [
    "gradient-opaque",
    "covered",
    `#c{${FULL}background:linear-gradient(#fff,#eee)}`,
    `${T}<div id="c"></div>`,
  ],
  [
    "gradient-transparent",
    "clear",
    `#c{${FULL}background:linear-gradient(rgba(255,255,255,0),rgba(255,255,255,0))}`,
    `${T}<div id="c"></div>`,
  ],
  [
    "inset-shadow-fill",
    "covered",
    `#c{${FULL}box-shadow:inset 0 0 0 300px #fff}`,
    `${T}<div id="c"></div>`,
  ],
  [
    "svg-rect",
    "covered",
    `#c{${FULL}}`,
    `${T}<svg id="c" viewBox="0 0 10 10" preserveAspectRatio="none"><rect width="10" height="10" fill="#fff"/></svg>`,
  ],
  [
    "image-white",
    "covered",
    `#c{${FULL}}`,
    `${T}<img id="c" alt="" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='10'%3E%3Crect width='10' height='10' fill='white'/%3E%3C/svg%3E">`,
  ],
  [
    "backdrop-blur-transparent",
    "partial",
    `#c{${FULL}backdrop-filter:blur(20px)}`,
    `${T}<div id="c"></div>`,
  ],
  [
    "pointer-events-none-opaque",
    "covered",
    `#c{${FULL}background:#fff;pointer-events:none}`,
    `${T}<div id="c"></div>`,
  ],
  [
    "pointer-events-none-transparent",
    "clear",
    `#c{${FULL}pointer-events:none}`,
    `${T}<div id="c"></div>`,
  ],
  [
    "cover-below-target",
    "clear",
    `#c{${FULL}z-index:0;background:#eee}`,
    `${T}<div id="c"></div>`,
  ],
  [
    "target-above-cover",
    "clear",
    `#c{${FULL}z-index:1;background:#fff}#t{z-index:20}`,
    `${T}<div id="c"></div>`,
  ],
  [
    "fixed-header-opaque",
    "covered",
    `#c{position:fixed;left:0;top:0;right:0;height:200px;background:#fff;z-index:10}`,
    `${T}<div id="c"></div>`,
  ],
  [
    "partial-miss-center",
    "clear",
    `#c{position:absolute;left:40px;top:40px;width:30px;height:80px;z-index:10;background:#fff}`,
    `${T}<div id="c"></div>`,
  ],
  [
    "partial-covers-center",
    "partial",
    `#c{position:absolute;left:100px;top:40px;width:200px;height:80px;z-index:10;background:#fff}`,
    `${T}<div id="c"></div>`,
  ],
  [
    "text-only-cover",
    "partial",
    `#c{${FULL}font-size:40px;color:#000}`,
    `${T}<div id="c">XXXXXXXX</div>`,
  ],
  [
    "ancestor-after-opaque",
    "covered",
    `.w{position:absolute;left:40px;top:40px;width:260px;height:80px}.w::after{content:"";position:absolute;inset:0;background:#fff;z-index:5}#t{left:20px;top:20px}`,
    `<div class="w">${T}</div>`,
  ],
  [
    "ancestor-before-behind",
    "clear",
    `.w{position:relative;width:260px;height:80px;margin:40px}.w::before{content:"";position:absolute;inset:0;background:#eee;z-index:-1}#t{left:20px;top:20px}`,
    `<div class="w">${T}</div>`,
  ],
  [
    "ancestor-after-transparent",
    "clear",
    `.w{position:absolute;left:40px;top:40px;width:260px;height:80px}.w::after{content:"";position:absolute;inset:0;z-index:5}#t{left:20px;top:20px}`,
    `<div class="w">${T}</div>`,
  ],
  [
    "sibling-after-opaque",
    "covered",
    `.w{position:absolute;left:40px;top:40px;width:260px;height:80px}#t{left:20px;top:20px}#c{position:absolute;inset:0;background:#fff;z-index:5}`,
    `<div class="w">${T}<div id="c"></div></div>`,
  ],
  [
    "blank-target-no-cover",
    "clear",
    `#t{background:none;border:0;padding:10px 20px;color:transparent}`,
    `${T}`,
  ],
  [
    "blank-target-covered",
    "covered",
    `#t{background:none;border:0;padding:10px 20px;color:transparent}#c{${FULL}background:#fff}`,
    `${T}<div id="c"></div>`,
  ],
  [
    "outline-only-target",
    "clear",
    `#t{background:none;border:0;padding:10px 20px;color:transparent;outline:2px solid #000}`,
    `${T}`,
  ],
  [
    "mix-blend-multiply-white",
    "clear",
    `#c{${FULL}background:#fff;mix-blend-mode:multiply}`,
    `${T}<div id="c"></div>`,
  ],
  [
    "opacity-0.97-cover",
    "covered",
    `#c{${FULL}background:#fff;opacity:.97}`,
    `${T}<div id="c"></div>`,
  ],
  [
    "animated-cover-opaque",
    "covered",
    `@keyframes s{from{background-position:0 0}to{background-position:40px 0}}#c{${FULL}background:repeating-linear-gradient(90deg,#fff 0 10px,#fefefe 10px 20px);background-size:40px 100%;animation:s .2s linear infinite}`,
    `${T}<div id="c"></div>`,
  ],
  [
    "blank-outline-none-no-cover",
    "clear",
    `#t{background:none;border:0;outline:none;padding:10px 20px;color:transparent}`,
    `${T}`,
  ],
  [
    "blank-outline-none-covered",
    "covered",
    `#t{background:none;border:0;outline:none;padding:10px 20px;color:transparent}#c{${FULL}background:#fff}`,
    `${T}<div id="c"></div>`,
  ],
  [
    "tiny-icon-target-covered",
    "covered",
    `#t{width:16px;height:16px;padding:0;left:100px;top:70px}#c{${FULL}background:#fff}`,
    `${T}<div id="c"></div>`,
  ],
  [
    "tiny-icon-target-clear",
    "clear",
    `#t{width:16px;height:16px;padding:0;left:100px;top:70px}`,
    `${T}`,
  ],
  [
    "huge-target-clear",
    "clear",
    `#t{width:1400px;height:900px;left:0;top:0}`,
    `${T}`,
  ],
  [
    "huge-target-covered",
    "covered",
    `#t{width:1400px;height:900px;left:0;top:0}#c{position:fixed;inset:0;background:#fff;z-index:10}`,
    `${T}<div id="c"></div>`,
  ],
  [
    "cover-filter-invisible",
    "clear",
    `#c{${FULL}background:#fff;filter:opacity(0)}`,
    `${T}<div id="c"></div>`,
  ],
];

export interface ObscurationVariant {
  id: string;
  label: Label;
  html: string;
}

export const OBSCURATION_VARIANTS: ReadonlyArray<ObscurationVariant> =
  VARIANTS.map(([id, label, css, body]) => ({
    id,
    label,
    html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>t</title><style>${BASE}${css}</style></head><body>${body}</body></html>`,
  }));

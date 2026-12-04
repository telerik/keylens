---
description: "What Keylens can and can't verify: page states, bounded crawls, and where manual keyboard testing is still needed."
---

# Known limitations

Keylens provides evidence about one automated keyboard path in one browser state. It is
not a WCAG conformance checker and does not replace manual keyboard, screen reader,
zoom, contrast, or static semantic testing.

## Dynamic pages and waiting

Navigation waits for `domcontentloaded`, optionally waits for one CSS selector, then
uses a fixed delay. The selector wait uses `tabTimeout`; navigation uses
`navigationTimeout`.

This does not guarantee that background requests, streamed UI, lazy routes, animation,
virtualized lists, or later state changes are complete. A page can mutate while the Tab
crawl is running, which can change selectors, focus order, and element counts.

Expose an application-ready marker, use a suitable fixed delay, stabilize changing
data, and audit significant routes and states independently.

## One state, overlays, and composite widgets

The main crawl records the state present after initial load and skip-link probing. It
does not systematically open every modal, menu, accordion, tab panel, or disclosure.
Hidden controls can therefore be absent, while controls behind an open overlay can
appear unreachable.

Interaction testing checks post-activation focus for eligible controls; it does not
recrawl every resulting state or verify full widget keyboard patterns. Use
state-specific URLs or fixtures and manual tests for overlays and composite widgets.

The skip-link probe recognizes English text patterns among the first five focus stops
and only activates same-page `#fragment` links. After Enter it checks that focus moves,
or (for a native jump to a non-focusable target) that the next Tab lands inside the
target. When a script moves focus directly, it records the target but does not prove it
matches the link's fragment. A skip link that works in an unusual way can still be
judged incorrectly.

## Iframes and shadow DOM

Discovery and focused-element inspection run against the top-level `document`.
Keylens does not traverse iframe documents or shadow roots, and cannot see what's
focused inside them. Before the tab crawl starts, all `<iframe>` elements are set to
`tabindex="-1"` so keyboard navigation skips over them entirely instead of tabbing
into content Keylens can't inspect or report on — iframes are never recorded in the
focus sequence or interactive element list. Audit iframe documents as separate URLs
and test shadow-root internals with component-specific automation.

A shadow host, and a native control with several inner Tab stops (date and time
inputs, media controls), is recorded as one stop in the focus sequence, however many
presses it takes to pass through. While focus is inside a shadow root the host's focus
indicator is not judged: the indicator belongs to an inner element Keylens cannot see.

## Cookie/consent auto-dismissal

The prepare phase dismisses cookie/consent banners before the crawl using built-in CMP
presets and a generic heuristic fallback. This is best-effort, not exhaustive:

- Unrecognized or heavily customized CMPs may not match any preset or the heuristic's
  text/z-index pattern, leaving the banner in place.
- The heuristic's consent-button matching is English-only. Sites that serve a
  localized/non-English banner (including consent screens served in a different
  language based on the visitor's geolocation, independent of browser locale) may not
  be dismissed unless a dedicated preset is added for that CMP.
- The heuristic only considers a fixed/sticky container that mentions cookie, consent
  or GDPR, has no `<main>`/`<h1>`, and holds under 1500 characters of text. It clicks only
  a button whose whole label is a consent phrase (for example "Accept all", "Reject
  all"), so wording such as "Accept and continue" or "Allow selection" is left alone.
  It can still occasionally click the wrong control on a non-CMP overlay.
- A dismissal is only marked `verified` if the container becomes hidden/detached within
  its timeout; some CMPs animate closed slower than that window, so a real dismissal can
  still be reported as unverified.
- The whole phase has a bounded budget (`prepare.timeout`, default 5s); a stuck or
  slow-loading banner degrades to a warning rather than blocking the audit, and the
  banner may still appear in the focus sequence.
- Presets target the CMP's default markup; heavily customized/white-labeled
  installations of a supported CMP can still fall through to the heuristic or go
  undetected.

Always check `crawl.prepare.dismissals`/`crawl.prepare.warnings` (or the CLI/HTML/
Markdown "Overlays dismissed"/"Prepare warnings" lines) rather than assuming a banner
was handled. Use `--dismiss <selector>` for a known banner the built-ins miss, or
`--keep-overlays` to audit the banner deliberately.

## Focus indicator detection

`missing-focus-indicator` diffs a computed-style snapshot (outline, box-shadow, border,
background, color, `::before`/`::after`, up to four ancestors for `:focus-within`
patterns, and up to twenty descendants) taken while an element was focused against
one taken once focus moved away — always, with no flag required. Only properties
that can paint a visible indicator count; changes that cannot render (a transparent
or zero-width outline, `cursor`, unused custom properties) are ignored.

This is more reliable than a text-based CSS scan (it reflects the real cascade,
including JS/attribute-toggled classes). A targeted pixel comparison is also used for
style-diff candidates that may be painted outside the inspected style relationships.
This is not a contrast measurement or proof of WCAG Focus Appearance conformance.

**Short-lived animated indicators.** Before each confirmation screenshot, CSS
animations and transitions are fast-forwarded to their end state with `fill-mode:
forwards`. An indicator that only exists _during_ a finite animation (for example a
ring that animates in for 0.2s and then disappears because `fill-mode` is `none`) is
therefore reported as present, although a keyboard user would see it vanish. Fixture:
`tests/fixtures/rules/focus-ind-animation-no-fill-mode.html`.

**Faint rings and the confirmation limit.** If the normal pixel comparison sees nothing,
a second comparison at a stricter threshold checks for a ring that is drawn but barely
visible (for example a 2px ring at 8% opacity). A hit is reported as a low-contrast
_warning_, not an error; rings fainter than about 8% are still reported as missing. The
screenshot confirmation covers every element without a style-proven indicator, so its cost
grows with the number of focusable elements (bounded by `maxTabs`; `timeouts.crawl` can stop
it). An element that cannot be checked (focus will not stay on it, or the capture fails) is
listed in a warning as unchecked instead of being reported as an error.
Elements already reported as covered by `focus-not-obscured` are not judged for an
indicator. An indicator that blinks (visible only in part of an infinite animation) can
be missed, because animations are fast-forwarded to their last frame.

## Page screenshots and HTML maps

HTML maps need a page image and page dimensions; without an image, the report degrades
to nonvisual content. Viewport
capture represents only the initial viewport, while focus coordinates can span the
document. Full-page capture can be skipped when dimensions, pixels, or bytes exceed the
configured budget.

Sites that implement scrolling with a nested `overflow: auto` container instead of the
document itself (parallax/smooth-scroll designs) are heuristically detected and
neutralized during the prepare phase (`prepare.expandScrollContainers`, on by default)
so page dimensions and full-page screenshots reflect the true page length. The
heuristic can misfire on unusual layouts — disable it with
`--no-expand-scroll-containers` if a legitimate scrollable region gets expanded
unexpectedly, and check `crawl.prepare.scrollContainerExpanded` in the JSON report to
see what was detected.

## Interaction safety

Interactions are opt-in because activation can mutate data or application state.
Default safeguards reload before each case, block top-level navigation, exclude labels
matching a short English destructive-word pattern, drop every state-changing request (anything other than GET, HEAD and OPTIONS, including beacons) while a case runs, cap cases, and apply per-operation and
phase timeouts.

Safeguards are heuristic. The word list is English-only and cannot recognize every
destructive, financial, privacy-sensitive, or irreversible action. Dropping writes is
language-neutral and protects servers, but a control can still change what the page
shows or stores locally (cookies, local storage); nothing is rolled back.
A dropped `fetch` or XHR write sends the page down its failure path, so a case that
would pass there is reported as skipped (`write-blocked`) and listed in a warning instead: what happens after a
successful save is not tested unless `interactions.writes` is `"allow"`. A focus failure
on that path is still reported. Requests that change state through GET are not
recognised and go through. Navigation-blocked cases are skipped, and reload isolation
can differ from a real user session. Restrict `include` to known-safe controls and use disposable test data.

Detailed results distinguish `passed`, `failed`, `skipped`, and `error`. An interaction
error makes `focus-after-interaction` a rule evaluation error only when no failed focus
case already exists; inspect JSON rather than relying only on the terminal summary.

## Browser and environment differences

Chromium, Firefox, and WebKit can differ in native focus rings, sequential focus rules,
platform preferences, form controls, font metrics, scrolling, and screenshot output.
Headed and headless environments, operating systems, installed fonts, reduced-motion
settings, and device scale can also change results. A pass in one environment does not
establish a pass in another; pin CI and run separate browser jobs where required.

## Focus-order heuristic

The focus-order rule compares each element's position in the observed Tab sequence
against its position in DOM (content) order, captured before tabbing begins. It warns
when an element differs by more than three positions. This is deliberate: WCAG 2.4.3
explicitly allows focus order to differ from visual/pixel layout (e.g. a nav sidebar
fully before a shorter main-content column), so the rule does not compare against
screen position at all. It cannot understand intended reading order, component
semantics, responsive relationships, or legitimate alternate sequences that also
reorder DOM content. Treat findings as review prompts.

## Visibility checks

`focus-not-obscured` and the visibility part of `focus-after-interaction` rely on a
pixel probe that compares the element shown and hidden. It cannot decide when an
element paints nothing of its own (no text, background, border or outline), when a
capture fails, or when page scripts keep moving focus; the style-based result is used
instead. Elements with nothing stacked above them at five sample points are not
probed, so a cover that sits only between those points is caught by the style check
alone. Each probed element is re-focused at the scroll position Tab left the page at, so a
fixed footer or header covers it the way it did for the user. Animations are fast-forwarded before the `focus-not-obscured` probe but not before the post-click probe, so an animated cover there can give a false pass. Shadow DOM, video and canvas content are
untested. A target that is only partly covered passes, following WCAG 2.4.11 (AA), not
the stricter 2.4.12 (AAA).

## Bounded and incomplete audits

`maxTabs`, Tab timeouts, capture budgets, interaction limits, phase deadlines, and
aborts intentionally bound work. An incomplete Tab cycle may indicate
a trap, a large page, unstable focus, or simply an insufficient limit. When the limit
ends a crawl that was still finding new elements, the report sets
`crawl.truncatedByLimit` and unvisited native controls are not called unreachable.
The crawl also ends early after five Tab presses with nothing focusable, or after four
consecutive presses stuck on the same element (a trap, reported once). Presses that
move focus inside one element are not counted, up to 50 in a row; a single shadow root
with more internal Tab stops than that would be misread as a trap. Skipped captures
reduce visual-rule coverage.

A rule evaluator failure is reported separately from a violation, sets
`scoreComplete: false`, and causes CLI exit code `2`. The numeric score still exists
for diagnostics but must not be compared as a complete score.

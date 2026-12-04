---
description: "Check for a skip link and verify it actually moves focus to main content (WCAG 2.4.1 Bypass Blocks)."
---

# Skip Link

| Property | Value                                                                                 |
| -------- | ------------------------------------------------------------------------------------- |
| ID       | `skip-link`                                                                           |
| Severity | Warning / Error                                                                       |
| WCAG     | [2.4.1 Bypass Blocks](https://www.w3.org/WAI/WCAG22/Understanding/bypass-blocks.html) |

## What it checks

Finds a skip-navigation link by what it does, not what it says, and checks that activation
takes keyboard users to the link's target.

## How it works

Keylens uses two detection methods, preferring the functional test when available:

### Functional Test (crawler)

Before the main tab crawl, the crawler:

1. Looks at the first two focusable elements. Skip links sit there; anything later is ordinary
   navigation.
2. Considers only a same-page `<a href="#id">` whose target exists further down the page. There is
   no wording involved, so it works in any language. Router links (`#/route`), links to other pages,
   script-driven `href="#"` links and buttons are never pressed, because they could act on the page
   under test.
3. Presses **Enter** on each candidate. If a handler navigates away, the crawler returns to the
   audited page, and the URL hash is restored afterwards.
4. Records where focus went. When focus stays on the link (or resets to the body), as it does for a
   native jump to a non-focusable target, the crawler presses **Tab** once and looks at where focus
   lands. Focus must end up **in the target or after it** in document order. Landing before it (a
   header search box, say) or nowhere (a prevented jump) fails.
5. A candidate counts as a skip link when its target is the main landmark (or a wrapper of it), the
   first `<h1>`, or an anchor placed right before the content, or when pressing it really bypasses
   at least three focusable elements.

**Results:**

- Skip link found and focus reaches the target or beyond → **Pass**
- Skip link found but focus does not reach it → **Error**
- No skip link found → **Warning**, but only when at least three focusable elements come
  before the main content (or first `<h1>`); a page with nothing to skip needs no skip link

### Heuristic Fallback

When the functional test is not available, the rule scans the first 5 elements in the focus sequence for skip link patterns in their accessible name or HTML.

A link that lands on something after the target passes even if it is not the content you
intended; confirm the recorded target manually.

### Skip Link Patterns

The following regex patterns are matched against element text and HTML:

- `skip.*(?:nav|content|main)`
- `jump.*(?:nav|content|main)`
- `go.*to.*(?:content|main)`
- `skip.*to`

## Examples

### Pass

```html
<a href="#main-content" class="skip-link">Skip to main content</a>
<!-- ... navigation ... -->
<main id="main-content" tabindex="-1">
  <!-- main content -->
</main>
```

### Fail (missing)

```html
<!-- No skip link at all -->
<nav>
  <a href="/home">Home</a>
  <a href="/about">About</a>
  <!-- 20 more nav links... -->
</nav>
```

### Potentially broken

```html
<!-- Skip link points to non-existent target -->
<a href="#content" class="skip-link">Skip to content</a>
<main id="main-content"><!-- wrong ID --></main>
```

The functional check can still pass this example if a script moves focus to some other
element. Confirm the recorded target manually.

## How to fix

- Add a skip link as the first focusable element on the page
- Point it to the main content area via an `href` fragment (`#main-content`)
- Ensure the target element has `tabindex="-1"` so it can receive focus programmatically
- The skip link can be visually hidden until focused using CSS

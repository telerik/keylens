---
description: "Find interactive elements that keyboard users can't reach with Tab (WCAG 2.1.1), with selectors and fixes."
---

# Unreachable Elements

| Property | Value                                                                       |
| -------- | --------------------------------------------------------------------------- |
| ID       | `unreachable-elements`                                                      |
| Severity | Error                                                                       |
| WCAG     | [2.1.1 Keyboard](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html) |
| Config   | `unreachableElements`                                                       |

## What it checks

Detects visible elements matched by Keylens's interactive selector set that never
receive focus during the bounded Tab crawl.

## How it works

1. The crawler discovers all interactive elements on the page using DOM queries (buttons, links, inputs, selects, textareas, elements with interactive ARIA roles).
2. After the tab crawl completes, each discovered element is cross-referenced against the focus sequence.
3. Elements that were never reached via Tab are flagged.

Elements that are not real keyboard requirements are skipped: disabled or `inert`
controls, `contenteditable="false"`, `aria-disabled` controls without a tabindex,
column/row headers outside a grid, controls outside an open modal `<dialog>`, native
radios whose group was reached, roving-tabindex members whose widget was reached,
listbox options driven by a reached combobox's `aria-activedescendant`, and
`tabindex="-1"` helper buttons beside a reached spinbutton or slider.

When the Tab limit (`maxTabs`) stops the crawl while it is still finding new elements,
natively tabbable elements it never got to are treated as unvisited, not unreachable
(`crawl.truncatedByLimit` in the report).

## Examples

### Fail

```html
<!-- Discovered by role, but not in the Tab sequence -->
<div role="button" onclick="doSomething()" class="card">Click me</div>
```

### Pass

```html
<!-- Button is natively focusable -->
<button onclick="doSomething()" class="card">Click me</button>
```

## How to fix

- Use native interactive elements (`<button>`, `<a href>`, `<input>`) instead of `<div>` or `<span>` with click handlers
- If you must use a non-interactive element, add `tabindex="0"` and appropriate `role`
- Ensure elements with `display: none` or `visibility: hidden` are not discoverable as interactive

Keylens does not infer arbitrary JavaScript click handlers, traverse iframes, or
traverse shadow roots. An incomplete Tab cycle or changing DOM can also produce false
unreachable results.

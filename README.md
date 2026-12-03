<div align="center">

# Keylens

**Tab through your page in a real browser and find where keyboard navigation breaks.**

[![npm version](https://img.shields.io/npm/v/@progress/keylens.svg)](https://www.npmjs.com/package/@progress/keylens)
[![CI](https://github.com/telerik/keylens/actions/workflows/publish.yml/badge.svg?branch=master)](https://github.com/telerik/keylens/actions/workflows/publish.yml?query=branch%3Amaster)
[![License: Apache 2.0](https://img.shields.io/badge/license-Apache%202.0-blue.svg)](LICENSE)

[Documentation](https://telerik.github.io/keylens/) ·
[Rules](https://telerik.github.io/keylens/rules/) ·
[API](https://telerik.github.io/keylens/api/) ·
[Contributing](https://github.com/telerik/keylens/blob/develop/CONTRIBUTING.md)

</div>

Keylens checks whether your keyboard actually works. It opens the page in Playwright,
presses Tab until the cycle ends, and reports keyboard traps, unreachable elements,
missing focus indicators, and other problems with the real focus sequence, mapped to
WCAG 2.2 criteria.

## Quick start

Requires Node.js 22+.

```bash
npm install --save-dev @progress/keylens
npx playwright install chromium

npx keylens audit https://your-site.example
```

You get a pass/fail result per rule, a 0-100 score, and the selector of every element
involved:

```text
Rules:
● keyboard-trap            PASS
● unreachable-elements     FAIL  2 interactive elements never reached via Tab
● missing-focus-indicator  FAIL  a.nav-link:nth-child(3) shows no visible focus change
● skip-link                PASS
...
Score: 78/100
```

Add `--output html` for a page screenshot with numbered focus markers and the Tab path
drawn on top, or `--output json,markdown` for CI and LLM-friendly reports.

> `npx keylens` works after a local install. Without one, use `npx @progress/keylens`.
> The unscoped `keylens` package on npm is a placeholder.

## What it checks

| Rule                      | WCAG   | Catches                                                       |
| ------------------------- | ------ | ------------------------------------------------------------- |
| `keyboard-trap`           | 2.1.2  | Focus gets stuck, or the Tab cycle never completes            |
| `unreachable-elements`    | 2.1.1  | Interactive elements Tab never lands on                       |
| `focus-order-mismatch`    | 2.4.3  | Tab order far from DOM order                                  |
| `tabindex-abuse`          | 2.4.3  | Positive `tabindex` values                                    |
| `missing-focus-indicator` | 2.4.7  | No visible change when an element is focused                  |
| `skip-link`               | 2.4.1  | Missing skip link, or one that doesn't move focus             |
| `focus-not-obscured`      | 2.4.11 | Sticky headers or overlays covering the focused element       |
| `roving-tabindex-broken`  | 2.1.1  | Tabs, menus, or listboxes whose items arrow keys can't reach  |
| `focus-after-interaction` | 2.4.3  | Focus lost after clicking a button (opt-in, `--interactions`) |

Each rule has a page with examples and fixes in the [rules reference](https://telerik.github.io/keylens/rules/).

Keylens also dismisses cookie banners before crawling so they don't dominate the results.
Turn that off with `--keep-overlays`.

## Use it in CI

| Exit code | Meaning                                                                |
| --------: | ---------------------------------------------------------------------- |
|       `0` | No error-severity violations                                           |
|       `1` | At least one error-severity violation                                  |
|       `2` | The audit didn't finish (bad config, navigation failure, timeout, ...) |

```bash
npx keylens audit https://staging.example.com --output cli,json --output-dir reports
```

Warnings alone exit with `0`. A rule that errors out marks the score as incomplete, so
don't compare it with earlier runs.

## Use it from code

```ts
import { audit, renderAuditReport } from "@progress/keylens";

const report = await audit("https://example.com", {
  profile: "balanced", // fast | balanced | thorough
  timeouts: { total: 60_000 },
});

await renderAuditReport(report, ["json"], "./keylens-report");
```

`audit()` returns the report in memory and writes nothing until you call
`renderAuditReport()`. It also takes an `AbortSignal` and an `onEvent` progress callback.
Rule remediation text and WCAG references are available without Playwright through
`@progress/keylens/guidance`.

## Use it from an AI agent

`keylens-mcp` is an MCP server (stdio) with two tools: `keylens_audit` and
`keylens_get_rule_guidance`. See the [MCP guide](https://telerik.github.io/keylens/guide/mcp).

## Limits

Keylens audits one page per run and only sees the page state it reaches by tabbing.
Modals, menus that need a click, and content behind a login are out of scope unless you
script them. The Tab crawl is capped at `maxTabs`, so on a large page an incomplete cycle
can mean the cap was too low rather than a trap. Interaction testing is experimental.
See [Known limitations](https://telerik.github.io/keylens/guide/limitations).

## Telemetry

Official builds send anonymous usage counts (options used, per-rule pass/fail, a hashed
machine ID). They never send URLs, page content, selectors, or screenshots. A notice is
shown before the first event. Opt out with `KEYLENS_TELEMETRY_OFF=1` or
`TELERIK_TELEMETRY_OFF=1`. Details: [src/telemetry/README.md](https://github.com/telerik/keylens/blob/develop/src/telemetry/README.md).

## More

[Support](SUPPORT.md) · [Security](SECURITY.md) · [Releases](https://github.com/telerik/keylens/releases)

## License

[Apache License 2.0](LICENSE)

Copyright 2026 Progress Software Corporation. See [NOTICE](NOTICE).

Created by the [Progress Telerik](https://www.telerik.com/ "https://www.telerik.com/") team.

<script setup lang="ts">
import { withBase } from "vitepress";

const log = [
  { n: "01", role: "link", name: "Overview" },
  { n: "02", role: "link", name: "Features" },
  { n: "03", role: "link", name: "Pricing" },
  { n: "04", role: "button", name: "Primary action" },
  { n: "05", role: "link", name: "Learn more", issue: "no focus indicator" },
  { n: "06", role: "textbox", name: "Email address" },
];

const rules = [
  ["keyboard-trap", "2.1.2", "error"],
  ["unreachable-elements", "2.1.1", "error"],
  ["missing-focus-indicator", "2.4.7", "error"],
  ["focus-not-obscured", "2.4.11", "error"],
  ["focus-after-interaction", "2.4.3", "error"],
  ["focus-order-mismatch", "2.4.3", "warning"],
  ["tabindex-abuse", "2.4.3", "warning"],
  ["skip-link", "2.4.1", "warning"],
  ["roving-tabindex-broken", "2.1.1", "warning"],
];
</script>

<template>
  <div class="klx-home">
    <section class="klx-block" aria-labelledby="klx-built">
      <header class="klx-head">
        <p class="klx-label">⇥ inside every report</p>
        <h2 id="klx-built" class="klx-h2">
          Evidence output.<br />
          <span>Findings come from recorded focus data.</span>
        </h2>
      </header>

      <div class="klx-bento">
        <article class="klx-cell wide tall">
          <p class="klx-label">01 · evidence output</p>
          <h3>One run, every format.</h3>
          <p>
            Each stop is recorded with its selector, role, accessible name,
            position and focus styles, then written out as JSON for CI, an HTML
            focus map, Markdown for LLMs, or terminal output.
          </p>
          <div class="klx-chips klx-formats" aria-hidden="true">
            <span>json</span><span>html</span><span>markdown</span
            ><span>cli</span>
          </div>
          <pre
            class="klx-record"
            aria-hidden="true"
          ><code><span class="dim">{</span>
  <span class="k">"selector"</span>: <span class="v">".panel:nth-child(1) .panel-cta"</span>,
  <span class="k">"role"</span>: <span class="v">"link"</span>,
  <span class="k">"name"</span>: <span class="v">"Learn more"</span>,
  <span class="k">"pageRect"</span>: <span class="v">{ "x": 212, "y": 480, "w": 96, "h": 32 }</span>,
  <span class="k">"focusStyleChanged"</span>: <span class="bad">false</span>,
  <span class="k">"pixelConfirmed"</span>: <span class="bad">false</span>
<span class="dim">}</span></code></pre>
        </article>

        <article class="klx-cell">
          <p class="klx-label">02 · ci contract</p>
          <h3>Exit codes that mean something</h3>
          <ul class="klx-codes">
            <li><b class="ok">0</b> keyboard works</li>
            <li><b class="err">1</b> violations found</li>
            <li><b class="warn">2</b> audit incomplete</li>
          </ul>
        </article>

        <article class="klx-cell">
          <p class="klx-label">03 · engines</p>
          <h3>Every major engine</h3>
          <div class="klx-chips" aria-hidden="true">
            <span>chromium</span><span>firefox</span><span>webkit</span>
          </div>
        </article>

        <article class="klx-cell half">
          <p class="klx-label">04 · score</p>
          <h3>A deterministic 0–100 score</h3>
          <div class="klx-score">
            <strong>89</strong>
            <div class="klx-bar" aria-hidden="true"><i></i></div>
          </div>
          <p>
            Weighted per rule. A rule that errors earns nothing, so a broken
            audit never reads as a pass.
          </p>
        </article>

        <article class="klx-cell half">
          <p class="klx-label">05 · agent loop</p>
          <h3>Let your agent fix it</h3>
          <ol class="klx-chat" aria-label="Example agent conversation">
            <li class="agent">Audit the checkout page.</li>
            <li class="tool">
              <b class="bad">✗</b> 3 links show no focus indicator
            </li>
          </ol>
          <p>
            Runs locally as an MCP server, so coding agents can audit, read the
            guidance and verify their own fix.
          </p>
        </article>
      </div>
    </section>

    <section class="klx-block" aria-labelledby="klx-rules">
      <header class="klx-head">
        <p class="klx-label">⇥ 9 rules · wcag</p>
        <h2 id="klx-rules" class="klx-h2">
          Nine ways a keyboard user gets stuck.
        </h2>
      </header>
      <ul class="klx-rulelist">
        <li v-for="r in rules" :key="r[0]">
          <a :href="withBase(`/rules/${r[0]}`)">
            <i :class="r[2]" aria-hidden="true"></i>
            <code>{{ r[0] }}</code>
            <span>{{ r[1] }}</span>
          </a>
        </li>
      </ul>
    </section>

    <section class="klx-cta">
      <h2>Try it on your own site.</h2>
      <div class="klx-cta-cmd">
        <CopyCommand
          command="npx @progress/keylens audit https://example.com"
          label="audit command"
        />
      </div>
      <p class="keylens-home-links">
        <a :href="withBase('/guide/getting-started')">Getting started</a>
        <a :href="withBase('/rules/')">Explore the rules</a>
        <a :href="withBase('/api/')">Programmatic API</a>
        <a :href="withBase('/guide/limitations')">Known limitations</a>
      </p>
    </section>
  </div>
</template>

<style scoped>
.klx-home {
  max-width: 1152px;
  margin: 0 auto;
  padding: 0 24px 80px;
}

.klx-block {
  margin-top: 112px;
}

.klx-head {
  margin-bottom: 40px;
}

.klx-label {
  margin: 0 0 14px;
  font:
    500 12px ui-monospace,
    SFMono-Regular,
    Menlo,
    monospace;
  letter-spacing: 0.04em;
  color: var(--vp-c-brand-1);
}

.klx-h2 {
  margin: 0;
  padding: 0;
  border: 0;
  font-size: clamp(30px, 4.4vw, 48px);
  font-weight: 700;
  line-height: 1.1;
  letter-spacing: -0.03em;
  text-wrap: balance;
}

.klx-h2 span {
  color: var(--vp-c-text-3);
}

.klx-bento {
  position: relative;
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 1px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 12px;
  background: var(--vp-c-divider);
  overflow: hidden;
}

.klx-cell {
  grid-column: span 2;
  display: flex;
  flex-direction: column;
  padding: 32px;
  background: var(--vp-c-bg);
}

.klx-cell.wide {
  grid-column: span 4;
}

.klx-cell.tall {
  grid-row: span 2;
}

.klx-cell.half {
  grid-column: span 3;
}

.klx-cell h3 {
  margin: 0 0 10px;
  padding: 0;
  font-size: 20px;
  font-weight: 650;
  letter-spacing: -0.01em;
}

.klx-cell p:not(.klx-label) {
  margin: 0;
  font-size: 14px;
  line-height: 1.65;
  color: var(--vp-c-text-2);
}

.klx-formats {
  margin-top: 16px;
}

.klx-record {
  margin: 24px 0 0;
  padding: 18px 20px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 10px;
  background: var(--vp-c-bg-soft);
  font:
    13px/1.8 ui-monospace,
    SFMono-Regular,
    Menlo,
    monospace;
  overflow-x: auto;
}

.klx-record code {
  padding: 0;
  background: transparent;
  color: var(--vp-c-text-1);
}

.klx-record .dim {
  color: var(--vp-c-text-3);
}

.klx-record .k {
  color: var(--vp-c-brand-1);
}

.klx-record .bad {
  color: #d93636;
  font-weight: 600;
}

.klx-codes {
  margin: 18px 0 0;
  padding: 0;
  list-style: none;
  font:
    13px/1 ui-monospace,
    SFMono-Regular,
    Menlo,
    monospace;
}

.klx-codes li {
  display: flex;
  align-items: center;
  gap: 14px;
  margin: 0;
  padding: 12px 0;
  border-top: 1px solid var(--vp-c-divider);
  color: var(--vp-c-text-2);
}

.klx-codes b {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 7px;
  color: #fff;
}

.klx-codes .ok {
  background: #16803c;
}
.klx-codes .err {
  background: #d93636;
}
.klx-codes .warn {
  background: #b7791f;
}

.klx-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 18px;
}

.klx-chips span {
  padding: 6px 12px;
  border: 1px solid var(--vp-c-border);
  border-radius: 8px;
  background: var(--vp-c-bg-soft);
  font:
    500 13px ui-monospace,
    SFMono-Regular,
    Menlo,
    monospace;
}

.klx-score {
  display: flex;
  align-items: center;
  gap: 20px;
  margin: 8px 0 14px;
}

.klx-score strong {
  font-size: 56px;
  line-height: 1;
  letter-spacing: -0.04em;
  font-variant-numeric: tabular-nums;
  color: var(--vp-c-brand-1);
}

.klx-bar {
  flex: 1;
  height: 10px;
  border-radius: 999px;
  background: var(--vp-c-bg-soft);
  border: 1px solid var(--vp-c-divider);
  overflow: hidden;
}

.klx-bar i {
  display: block;
  width: 89%;
  height: 100%;
  background: var(--vp-c-brand-1);
}

.klx-chat {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 8px 0 16px;
  padding: 0;
  list-style: none;
}

.klx-chat li {
  max-width: 88%;
  margin: 0;
  padding: 8px 14px;
  border-radius: 14px;
  font-size: 13px;
  line-height: 1.5;
}

.klx-chat .agent {
  align-self: flex-end;
  border-bottom-right-radius: 4px;
  background: var(--vp-c-brand-1);
  color: var(--vp-c-bg);
}

.klx-chat .tool {
  align-self: flex-start;
  border: 1px solid var(--vp-c-divider);
  border-bottom-left-radius: 4px;
  background: var(--vp-c-bg-soft);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
}

.klx-chat code {
  padding: 0 4px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--vp-c-bg) 22%, transparent);
  color: inherit;
  font-size: 12px;
}

.klx-chat .bad {
  color: #d93636;
}

.klx-chat .good {
  color: #16803c;
}

.klx-rulelist {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 1px;
  margin: 0;
  padding: 0;
  list-style: none;
  border: 1px solid var(--vp-c-divider);
  border-radius: 12px;
  background: var(--vp-c-divider);
  overflow: hidden;
}

.klx-rulelist li {
  margin: 0;
  background: var(--vp-c-bg);
}

.klx-rulelist a {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 20px 24px;
  color: var(--vp-c-text-1);
  text-decoration: none;
  transition: background 0.15s;
}

.klx-rulelist a:hover {
  background: var(--vp-c-bg-soft);
}

.klx-rulelist a:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: -4px;
}

.klx-rulelist i {
  width: 8px;
  height: 8px;
  flex-shrink: 0;
  border-radius: 50%;
}

.klx-rulelist i.error {
  background: #d93636;
}

.klx-rulelist i.warning {
  background: #b7791f;
}

.klx-rulelist code {
  padding: 0;
  background: transparent;
  font-size: 14px;
  color: inherit;
}

.klx-rulelist span {
  margin-left: auto;
  font:
    12px ui-monospace,
    SFMono-Regular,
    Menlo,
    monospace;
  color: var(--vp-c-text-3);
}

.klx-cta {
  margin-top: 120px;
  text-align: center;
}

.klx-cta h2 {
  margin: 0;
  padding: 0;
  border: 0;
  font-weight: 700;
  font-size: clamp(30px, 4.4vw, 48px);
  line-height: 1.1;
  letter-spacing: -0.03em;
}

.klx-cta-cmd {
  max-width: 560px;
  margin: 32px auto 28px;
  text-align: left;
}

.klx-cta .keylens-home-links {
  justify-content: center;
}

@media (max-width: 960px) {
  .klx-cell,
  .klx-cell.wide,
  .klx-cell.half {
    grid-column: span 6;
  }

  .klx-cell.tall {
    grid-row: auto;
  }

  .klx-rulelist {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 640px) {
  .klx-cell {
    padding: 24px;
  }

  .klx-rulelist {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (prefers-reduced-motion: reduce) {
  .klx-rulelist a {
    transition: none;
  }
}
</style>

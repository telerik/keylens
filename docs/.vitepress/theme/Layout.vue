<script setup lang="ts">
import { computed, nextTick, ref } from "vue";
import { useData, withBase } from "vitepress";
import DefaultTheme from "vitepress/theme";
import FocusMapDemo from "./FocusMapDemo.vue";
import HeroArt from "./HeroArt.vue";
import HomeSections from "./HomeSections.vue";

const { Layout } = DefaultTheme;
const { page } = useData();
const tryCommand = "npx @progress/keylens audit https://example.com";

interface LogStop {
  n: number;
  role: string;
  name: string;
  issue?: string;
}

const shown = ref(0);
const allStops = ref<LogStop[]>([]);
const logEl = ref<HTMLElement | null>(null);
const demo = ref<InstanceType<typeof FocusMapDemo> | null>(null);

function onProgress(visible: number, stops: LogStop[]) {
  shown.value = visible;
  allStops.value = stops;
  nextTick(() => {
    if (logEl.value) logEl.value.scrollTop = logEl.value.scrollHeight;
  });
}

const done = computed(
  () => allStops.value.length > 0 && shown.value >= allStops.value.length,
);
</script>

<template>
  <Layout>
    <template #home-hero-image>
      <HeroArt />
    </template>

    <!--
      Rendered between the hero and the feature grid (VitePress's
      `home-hero-after` slot) only on the homepage — a hand-styled preview
      of a real `keylens audit` run against a small, deliberately generic
      demo page, not a static screenshot of any real product.
    -->
    <template #home-hero-after>
      <div
        v-if="page.relativePath === 'index.md'"
        class="keylens-home-sections"
      >
        <div class="keylens-try">
          <p class="keylens-try-label">Try Keylens with one command</p>
          <CopyCommand :command="tryCommand" label="audit command" />
        </div>

        <section class="keylens-demo">
          <div class="keylens-demo-inner">
            <header class="keylens-demo-head">
              <p class="keylens-demo-eyebrow">⇥ see it in action</p>
              <h2 class="keylens-demo-heading">
                Tab through it.<br />
                <span>See exactly what breaks.</span>
              </h2>
            </header>

            <div class="keylens-demo-grid">
              <div class="keylens-window keylens-browser">
                <FocusMapDemo ref="demo" @progress="onProgress" />
              </div>

              <div class="keylens-window keylens-terminal">
                <div class="keylens-window-bar">
                  <span class="dot dot-red"></span>
                  <span class="dot dot-yellow"></span>
                  <span class="dot dot-green"></span>
                  <span class="keylens-window-title"
                    >npx @progress/keylens audit</span
                  >
                  <button
                    type="button"
                    class="keylens-rerun"
                    @click="demo?.play()"
                  >
                    <svg
                      viewBox="0 0 16 16"
                      width="12"
                      height="12"
                      aria-hidden="true"
                    >
                      <path d="M4 2.5v11l9-5.5z" fill="currentColor" />
                    </svg>
                    Rerun
                  </button>
                </div>
                <div
                  ref="logEl"
                  class="keylens-terminal-body"
                  role="log"
                  aria-label="Keylens audit output"
                >
                  <div>
                    <span class="t-prompt">$ </span
                    ><span class="t-cmd"
                      >npx @progress/keylens audit sample-interface-url</span
                    >
                  </div>
                  <div class="t-gap"></div>
                  <div v-if="!done" class="t-dim">
                    <span class="t-spin" aria-hidden="true"></span>
                    Tabbing sample-interface-url: {{ shown }}/500 attempts,
                    {{ shown }} focused
                  </div>
                  <template v-if="done">
                    <div><span class="t-ok">✓</span> keyboard-trap</div>
                    <div>
                      <span class="t-fail">✗</span> unreachable-elements
                      <span class="t-badge">1 issue</span>
                    </div>
                    <div><span class="t-ok">✓</span> focus-order-mismatch</div>
                    <div><span class="t-ok">✓</span> tabindex-abuse</div>
                    <div>
                      <span class="t-fail">✗</span> missing-focus-indicator
                      <span class="t-badge">3 issues</span>
                    </div>
                    <div>
                      <span class="t-fail">✗</span> skip-link
                      <span class="t-badge">1 issue</span>
                    </div>
                    <div><span class="t-ok">✓</span> focus-not-obscured</div>
                    <div>
                      <span class="t-ok">✓</span> focus-after-interaction
                    </div>
                    <div>
                      <span class="t-ok">✓</span> roving-tabindex-broken
                    </div>
                    <div class="t-gap"></div>
                    <div class="t-gap"></div>
                    <div class="t-dim">────────────────────────────────</div>
                    <div>
                      <span class="t-result">2 errors, 1 warning</span>
                      <span class="t-dim"> · </span>
                      <span class="t-score">score 89/100</span>
                    </div>
                  </template>
                </div>
              </div>
            </div>

            <p class="keylens-demo-footnote">
              <a
                :href="withBase('/demo-cli-output.html')"
                target="_blank"
                rel="noopener"
                >View the full CLI output <span aria-hidden="true">↗</span></a
              >
            </p>
          </div>
        </section>

        <HomeSections />
      </div>
    </template>

    <!--
      VitePress's client router falls back to a generic "PAGE NOT FOUND"
      component for any unmatched path (a known limitation: a plain
      docs/404.md is only ever shown for the literal /404 route, not for
      real broken links). Overriding the `not-found` slot is the documented
      way to brand the page every visitor with a dead link actually sees.
    -->
    <template #not-found>
      <div class="keylens-not-found">
        <p class="keylens-not-found-code">404</p>
        <h1>This page tabbed off the edge of the map</h1>
        <p>
          Whatever brought you here doesn't exist. Here's where you probably
          meant to go:
        </p>
        <ul>
          <li>
            <a :href="withBase('/guide/getting-started')">Getting started</a>
          </li>
          <li><a :href="withBase('/rules/')">Rules overview</a></li>
          <li><a :href="withBase('/guide/cli')">CLI reference</a></li>
          <li><a :href="withBase('/')">Home</a></li>
        </ul>
      </div>
    </template>
  </Layout>
</template>

<style scoped>
/* Homepage action and proof sections */
.keylens-home-sections {
  width: 100%;
}

/* Sits centred on the hairline where the hero meets the demo band. */
.keylens-try {
  position: relative;
  z-index: 2;
  display: flex;
  flex-direction: column;
  align-items: center;
  margin: 0 24px -24px;
}

.keylens-try-label {
  margin: 0 0 10px;
  color: var(--vp-c-brand-1);
  font:
    500 12px ui-monospace,
    SFMono-Regular,
    Menlo,
    monospace;
  letter-spacing: 0.04em;
}

.keylens-try :deep(.keylens-install-command) {
  width: 100%;
  max-width: 520px;
  padding: 8px 8px 8px 16px;
  border-radius: 10px;
  background: var(--vp-c-bg);
}

.keylens-try :deep(.keylens-install-command code) {
  font-size: 14px;
}

/* Homepage "See it in action" demo — a self-contained themed band that
   breaks out of VitePress's centered home-page container on both sides. */
.keylens-demo {
  margin: 0 calc(50% - 50vw) 64px;
  padding: 96px 24px 72px;
  background: var(--vp-c-bg-alt);
  border-block: 1px solid var(--vp-c-divider);
  transition: background 0.25s;
}

.keylens-demo-inner {
  max-width: 1104px;
  margin: 0 auto;
}

.keylens-demo-head {
  margin-bottom: 40px;
}

.keylens-demo-eyebrow {
  margin: 0 0 14px;
  color: var(--vp-c-brand-1);
  font:
    500 12px ui-monospace,
    SFMono-Regular,
    Menlo,
    monospace;
  letter-spacing: 0.04em;
}

.keylens-demo-heading {
  margin: 0;
  padding: 0;
  border: 0;
  font-size: clamp(30px, 4.4vw, 48px);
  font-weight: 700;
  line-height: 1.1;
  letter-spacing: -0.03em;
  color: var(--vp-c-text-1);
  text-wrap: balance;
}

.keylens-demo-heading span {
  color: var(--vp-c-text-3);
}

.keylens-demo-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 24px;
  align-items: stretch;
}

.keylens-window {
  border-radius: 12px;
  overflow: hidden;
  background: var(--klx-window-bg);
  border: 1px solid var(--vp-c-divider);
  display: flex;
  flex-direction: column;
  transition:
    background 0.25s,
    border-color 0.25s;
}

.keylens-window-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 16px;
  background: var(--klx-bar-bg);
  border-bottom: 1px solid var(--vp-c-divider);
}

.dot {
  width: 11px;
  height: 11px;
  border-radius: 50%;
  flex-shrink: 0;
}

.dot-red {
  background: #ff5f56;
}

.dot-yellow {
  background: #ffbd2e;
}

.dot-green {
  background: #27c93f;
}

.keylens-rerun {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
  padding: 4px 12px 4px 10px;
  border: 0;
  border-radius: 999px;
  background: var(--vp-c-brand-1);
  color: var(--vp-c-bg);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: filter 0.15s;
}

.keylens-rerun:hover {
  filter: brightness(1.1);
}

.keylens-rerun:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 2px;
}

.keylens-window-title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  margin-left: 8px;
  font-size: 12px;
  font-family:
    ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
  color: var(--klx-dim);
}

.keylens-address-pill {
  padding: 3px 10px;
  border-radius: 999px;
  background: var(--klx-pill-bg);
  font-size: 11px;
  color: var(--klx-dim);
}

.keylens-terminal {
  contain: size;
}

.keylens-terminal-body {
  flex: 1;
  min-height: 0;
  margin: 0;
  padding: 16px 20px;
  font-size: 13px;
  line-height: 1.8;
  font-family:
    ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
  color: var(--klx-body);
  overflow-y: auto;
  white-space: nowrap;
}

.t-spin {
  display: inline-block;
  width: 1ch;
  color: var(--klx-eyebrow);
}

.t-spin::before {
  content: "⠋";
  animation: t-spin 0.8s steps(1) infinite;
}

@keyframes t-spin {
  12% {
    content: "⠙";
  }
  25% {
    content: "⠹";
  }
  37% {
    content: "⠸";
  }
  50% {
    content: "⠼";
  }
  62% {
    content: "⠴";
  }
  75% {
    content: "⠦";
  }
  87% {
    content: "⠧";
  }
}

@media (prefers-reduced-motion: reduce) {
  .t-spin::before {
    animation: none;
  }
}

.t-gap {
  height: 0.9em;
}

.t-prompt {
  color: var(--klx-dim);
}

.t-cmd {
  color: var(--klx-heading);
  font-weight: 600;
}

.t-dim {
  color: var(--klx-dim);
}

.t-ok {
  color: var(--klx-ok);
}

.t-fail {
  color: var(--klx-fail);
}

.t-badge {
  display: inline-block;
  padding: 1px 8px;
  border-radius: 999px;
  background: var(--klx-badge-bg);
  color: var(--klx-badge-text);
  font-size: 11px;
}

.t-result {
  color: var(--klx-heading);
  font-weight: 600;
}

.t-score {
  color: var(--klx-score);
  font-weight: 600;
}

.keylens-browser {
  justify-content: flex-start;
}

.keylens-browser-img {
  display: block;
  width: 100%;
  height: auto;
}

.keylens-demo-footnote {
  margin: 28px 0 0;
  text-align: center;
}

.keylens-demo-footnote a {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 0 20px;
  border-radius: 20px;
  background: var(--vp-button-alt-bg);
  color: var(--vp-button-alt-text);
  font-size: 14px;
  font-weight: 600;
  line-height: 38px;
  text-decoration: none;
  transition:
    color 0.25s,
    background-color 0.25s;
}

.keylens-demo-footnote a:hover {
  background: var(--vp-button-alt-hover-bg);
  color: var(--vp-button-alt-hover-text);
}

.keylens-demo-footnote a:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 3px;
}

@media (prefers-reduced-motion: reduce) {
  .keylens-demo-footnote a {
    transition: none;
  }
}

@media (max-width: 1200px) {
  .keylens-terminal {
    contain: none;
    height: 360px;
  }

  .keylens-demo-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 640px) {
  .keylens-terminal-body {
    padding: 16px;
    font-size: 11px;
  }
}

.keylens-not-found {
  max-width: 480px;
  margin: 0 auto;
  padding: 96px 24px;
  text-align: center;
}

.keylens-not-found-code {
  font-size: 72px;
  font-weight: 700;
  line-height: 1;
  color: var(--vp-c-brand-1);
  margin: 0 0 16px;
}

.keylens-not-found h1 {
  font-size: 20px;
  margin: 0 0 12px;
}

.keylens-not-found ul {
  list-style: none;
  padding: 0;
  margin: 24px 0 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
</style>

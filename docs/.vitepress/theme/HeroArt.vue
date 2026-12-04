<script setup lang="ts">
function track(event: PointerEvent) {
  const el = event.currentTarget as HTMLElement;
  const rect = el.getBoundingClientRect();
  const x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  const y = ((event.clientY - rect.top) / rect.height) * 2 - 1;

  el.style.setProperty("--key-x", `${x * 2}px`);
  el.style.setProperty("--key-y", `${y * 1.5}px`);
}

function reset(event: PointerEvent) {
  const el = event.currentTarget as HTMLElement;
  for (const name of ["--key-x", "--key-y"]) {
    el.style.removeProperty(name);
  }
}

const path =
  "M318 96 H486 C486 175 103 185 103 261 H227 C227 320 83 335 83 379 H407";
</script>

<template>
  <div class="klx-art" @pointermove="track" @pointerleave="reset">
    <svg
      viewBox="0 0 560 490"
      role="img"
      aria-label="A web page wireframe with a dashed line showing keyboard focus moving through nine numbered stops. The eighth stop is flagged red because it has no visible focus indicator."
    >
      <rect x="20" y="20" width="520" height="420" rx="20" class="surface" />
      <line x1="20" y1="64" x2="540" y2="64" class="rule" />
      <circle cx="48" cy="42" r="5" fill="#ff5f56" />
      <circle cx="66" cy="42" r="5" fill="#ffbd2e" />
      <circle cx="84" cy="42" r="5" fill="#27c93f" />
      <rect x="130" y="32" width="300" height="20" rx="10" class="bar" />

      <circle cx="52" cy="96" r="10" class="brand-fill" />
      <rect x="298" y="91" width="40" height="10" rx="5" class="bar" />
      <rect x="348" y="91" width="40" height="10" rx="5" class="bar" />
      <rect x="398" y="91" width="40" height="10" rx="5" class="bar" />
      <rect x="456" y="84" width="60" height="24" rx="12" class="outline" />

      <rect x="48" y="140" width="260" height="16" rx="8" class="bar strong" />
      <rect x="48" y="166" width="200" height="16" rx="8" class="bar strong" />
      <rect x="48" y="202" width="300" height="8" rx="4" class="bar" />
      <rect x="48" y="218" width="240" height="8" rx="4" class="bar" />
      <rect x="48" y="244" width="110" height="34" rx="10" class="brand-fill" />
      <rect x="172" y="244" width="110" height="34" rx="10" class="outline" />
      <rect x="350" y="130" width="170" height="150" rx="14" class="hero-img" />

      <g v-for="x in [48, 210, 372]" :key="x">
        <rect :x="x" y="306" width="140" height="104" rx="12" class="card" />
        <rect
          :x="x + 14"
          y="322"
          width="70"
          height="8"
          rx="4"
          class="bar strong"
        />
        <rect :x="x + 14" y="338" width="100" height="6" rx="3" class="bar" />
        <rect :x="x + 14" y="352" width="84" height="6" rx="3" class="bar" />
        <rect
          :x="x + 14"
          y="372"
          width="72"
          height="14"
          rx="7"
          class="outline"
        />
      </g>

      <path :d="path" class="trail" />

      <rect x="41" y="237" width="124" height="48" rx="13" class="ring" />

      <g class="nodes">
        <g
          v-for="(n, i) in [
            [318, 96],
            [368, 96],
            [418, 96],
            [486, 96],
            [103, 261],
            [227, 261],
            [83, 379],
            [245, 379],
            [407, 379],
          ]"
          :key="i"
          :class="{ bad: i === 7 }"
        >
          <circle :cx="n[0]" :cy="n[1]" r="11" />
          <text :x="n[0]" :y="n[1] + 4" text-anchor="middle">{{ i + 1 }}</text>
        </g>
      </g>

      <g class="flag">
        <polygon points="239,397 245,390 251,397" />
        <rect x="176" y="396" width="138" height="24" rx="12" />
        <text x="245" y="412" text-anchor="middle">no focus indicator</text>
      </g>

      <g class="keycap">
        <rect
          x="430"
          y="404"
          width="112"
          height="70"
          rx="16"
          class="keycap-base"
        />
        <rect
          x="430"
          y="396"
          width="112"
          height="70"
          rx="16"
          class="keycap-top"
        />
        <text x="448" y="452">tab</text>
      </g>
    </svg>
  </div>
</template>

<style scoped>
.klx-art {
  width: 100%;
  max-width: 560px;
  margin: 24px auto 0;
}

@media (min-width: 960px) {
  .klx-art {
    margin-top: 0;
    translate: 52px 40px;
  }
}

svg {
  display: block;
  width: 100%;
  height: auto;
  overflow: visible;
}

.surface {
  fill: var(--vp-c-bg-elv);
  stroke: var(--vp-c-border);
}

.rule {
  stroke: var(--vp-c-divider);
}

.bar {
  fill: color-mix(in srgb, var(--vp-c-text-1) 10%, transparent);
}

.bar.strong {
  fill: color-mix(in srgb, var(--vp-c-text-1) 22%, transparent);
}

.outline {
  fill: none;
  stroke: color-mix(in srgb, var(--vp-c-text-1) 28%, transparent);
  stroke-width: 1.5;
}

.hero-img {
  fill: color-mix(in srgb, var(--vp-c-brand-1) 14%, transparent);
  stroke: color-mix(in srgb, var(--vp-c-brand-1) 35%, transparent);
  stroke-width: 1.5;
}

.brand-fill {
  fill: var(--vp-c-brand-1);
}

.card {
  fill: var(--vp-c-bg-soft);
  stroke: var(--vp-c-divider);
}

.trail {
  fill: none;
  stroke: var(--vp-c-brand-1);
  stroke-width: 2.5;
  stroke-linecap: round;
  stroke-dasharray: 2 9;
}

.ring {
  fill: none;
  stroke: var(--vp-c-brand-1);
  stroke-width: 3;
}

.nodes circle {
  fill: var(--vp-c-brand-1);
  stroke: var(--vp-c-bg-elv);
  stroke-width: 3;
}

.nodes text {
  fill: var(--vp-c-bg);
  font:
    700 12px ui-monospace,
    SFMono-Regular,
    Menlo,
    monospace;
}

.nodes .bad circle {
  fill: #d93636;
}

.nodes .bad text {
  fill: #fff;
}

.flag rect,
.flag polygon {
  fill: #d93636;
}

.flag text {
  fill: #fff;
  font:
    600 11px ui-monospace,
    SFMono-Regular,
    Menlo,
    monospace;
}

.keycap {
  transform: translate(var(--key-x, 0px), var(--key-y, 0px));
  transition: transform 180ms ease-out;
}

.keycap-base {
  fill: var(--klx-key-base);
}

.keycap-top {
  fill: var(--klx-key-top);
  stroke: var(--klx-key-stroke);
  stroke-width: 1.5;
}

.keycap text {
  fill: var(--klx-key-text);
  font:
    700 18px ui-monospace,
    SFMono-Regular,
    Menlo,
    monospace;
}

@media (prefers-reduced-motion: reduce) {
  .keycap {
    transition: none;
  }
}
</style>

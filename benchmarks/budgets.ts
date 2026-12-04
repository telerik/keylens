export interface BenchmarkBudget {
  wallTimeMs: number;
  rssDeltaBytes: number;
  compactSerializedBytes: number;
  inlineScreenshotBytes?: number;
}

const MIB = 1024 * 1024;

/**
 * Conservative CI regression ceilings. Product-level limits remain enforced by
 * configuration; these budgets catch accidental order-of-magnitude regressions.
 */
export const BENCHMARK_BUDGETS: Record<string, BenchmarkBudget> = {
  // The standard page has 101 focusable elements and every one without a
  // style-proven indicator is pixel-verified (two screenshots each), so this
  // ceiling is higher than for the other pages.
  standard: {
    wallTimeMs: 25_000,
    rssDeltaBytes: 256 * MIB,
    compactSerializedBytes: 512 * 1024,
  },
  interactions: {
    wallTimeMs: 30_000,
    rssDeltaBytes: 256 * MIB,
    compactSerializedBytes: 1024 * 1024,
  },
  // Full-page screenshot capture: rasterization, encoding, and capture-budget
  // enforcement are a distinct, comparatively expensive code path from a
  // nonvisual audit and deserve their own regression ceiling.
  tall: {
    wallTimeMs: 15_000,
    rssDeltaBytes: 256 * MIB,
    compactSerializedBytes: 512 * 1024,
    inlineScreenshotBytes: 2 * MIB,
  },
};

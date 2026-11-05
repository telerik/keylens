import { describe, expect, it } from "vitest";
import { classifyVisualPresence } from "@/utils/visual-presence.js";

describe("classifyVisualPresence", () => {
  it("is visible when hiding the element changed enough pixels", () => {
    expect(
      classifyVisualPresence({ diffPixels: 300, area: 5000, ownPaint: true }),
    ).toBe("visible");
  });

  it("is hidden when an element with own paint changes nothing", () => {
    expect(
      classifyVisualPresence({ diffPixels: 0, area: 5000, ownPaint: true }),
    ).toBe("hidden");
  });

  it("is indeterminate when the element paints nothing of its own", () => {
    expect(
      classifyVisualPresence({ diffPixels: 0, area: 5000, ownPaint: false }),
    ).toBe("indeterminate");
  });

  it("is indeterminate when the captures were not comparable", () => {
    expect(
      classifyVisualPresence({
        diffPixels: undefined,
        area: 5000,
        ownPaint: true,
      }),
    ).toBe("indeterminate");
  });

  it("ignores diffs below the noise floor", () => {
    expect(
      classifyVisualPresence({ diffPixels: 5, area: 5000, ownPaint: true }),
    ).toBe("hidden");
  });

  it("scales the floor for tiny elements", () => {
    expect(
      classifyVisualPresence({ diffPixels: 4, area: 400, ownPaint: true }),
    ).toBe("visible");
  });

  it("never treats an empty region as decisive", () => {
    expect(
      classifyVisualPresence({ diffPixels: 0, area: 0, ownPaint: true }),
    ).toBe("indeterminate");
  });
});

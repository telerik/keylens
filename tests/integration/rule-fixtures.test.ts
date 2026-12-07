import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { audit } from "@/index.js";
import { DEFAULT_CONFIG } from "@/utils/config.js";
import type { AuditReport } from "@/types/index.js";

describe("Integration: rule behaviour on small HTML fixtures", () => {
  let server: Server;
  let url: string;
  let current = "";

  beforeAll(async () => {
    server = createServer((_request, response) => {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(
        readFileSync(
          resolve(__dirname, `../fixtures/rules/${current}.html`),
          "utf8",
        ),
      );
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Fixture server did not expose an address");
    }
    url = `http://127.0.0.1:${address.port}`;
  });

  afterAll(
    () =>
      new Promise<void>((done, reject) => {
        server.close((error) => (error ? reject(error) : done()));
      }),
  );

  async function run(fixture: string, interactions = false, maxTabs = 10) {
    current = fixture;
    return audit(url, {
      ...DEFAULT_CONFIG,
      reporters: [],
      maxTabs,
      tabDelay: 20,
      waitAfterLoad: 50,
      interactions: { ...DEFAULT_CONFIG.interactions, enabled: interactions },
    });
  }

  const status = (report: AuditReport, ruleId: string) =>
    report.rules.find((r) => r.ruleId === ruleId)?.status;

  describe("unreachable-elements false alarms", () => {
    it.each([
      ["fp-aria-disabled-custom", "passed"],
      ["fp-combobox-activedescendant", "passed"],
      ["fp-static-table-headers", "passed"],
      ["fp-spinbutton-helpers", "passed"],
      ["fp-modal-dialog-open", "passed"],
      ["fp-many-links", "passed"],
      ["fp-hidden-controls", "passed"],
      ["fp-closed-details-summary-reachable", "passed"],
      ["fp-control-open-details-unreachable", "failed"],
      ["fp-control-plain-unreachable-div", "failed"],
      ["fp-control-tabindex-minus-one-button", "failed"],
      ["fp-control-grid-header", "failed"],
      ["fp-control-activedescendant-neighbour", "failed"],
      ["fp-control-nonmodal-dialog", "failed"],
      ["fp-many-links-with-real-unreachable", "failed"],
    ])("%s -> %s", async (name, expected) => {
      const report = await run(name);
      expect(status(report, "unreachable-elements")).toBe(expected);
    });

    it("does not report a Tab-limit stop as a possible trap", async () => {
      const report = await run("fp-many-links");
      expect(report.crawl.truncatedByLimit).toBe(true);
      expect(status(report, "keyboard-trap")).toBe("passed");
    });
  });

  describe("native composite controls and shadow hosts", () => {
    it.each([
      ["composite-shadow-open", "passed"],
      ["composite-shadow-closed", "passed"],
      ["composite-date", "passed"],
      ["composite-time", "passed"],
      ["composite-datetime-local", "passed"],
      ["composite-video", "passed"],
      ["composite-audio", "passed"],
      ["composite-date-time-sequence", "passed"],
      ["composite-control-date-trap", "failed"],
      ["composite-control-shadow-trap", "failed"],
    ])("%s -> %s", async (name, expected) => {
      const report = await run(name, false, 40);
      expect(status(report, "keyboard-trap")).toBe(expected);
    });
  });

  describe("pixel passes see the page as Tab did", () => {
    it("lists every link hidden under a fixed footer and does not double report them", async () => {
      const report = await run("scroll-fixed-footer-links", false, 60);
      const obscured = report.rules.find(
        (r) => r.ruleId === "focus-not-obscured",
      )!;
      expect(obscured.status).toBe("failed");
      expect(
        obscured.violations.flatMap((v) => v.elements).length,
      ).toBeGreaterThanOrEqual(10);
      expect(status(report, "missing-focus-indicator")).toBe("passed");
    });

    it("does not blame focus indicators on a menu left open by the last interaction", async () => {
      const report = await run("interaction-menu-left-open", true);
      expect(status(report, "missing-focus-indicator")).toBe("passed");
    });

    it("confirms identical controls the same way, including one at the viewport edge", async () => {
      const report = await run("indicator-sibling-line-many", false, 60);
      expect(status(report, "missing-focus-indicator")).toBe("passed");
    });

    it("confirms a drawn canvas ring after many links", async () => {
      const report = await run("indicator-canvas-after-cap", false, 60);
      expect(status(report, "missing-focus-indicator")).toBe("passed");
    });
  });

  describe("no cap on pixel confirmation", () => {
    it("still finds a missing indicator after 70 elements with indicators", async () => {
      const report = await run("indicator-missing-after-many", false, 100);
      const rule = report.rules.find(
        (r) => r.ruleId === "missing-focus-indicator",
      )!;
      const errors = rule.violations.filter((v) => v.severity === "error");
      expect(errors.flatMap((v) => v.elements.map((e) => e.selector))).toEqual([
        "#bad",
      ]);
    });
  });

  describe("faint focus rings", () => {
    const severities = (report: AuditReport) =>
      report.rules
        .find((r) => r.ruleId === "missing-focus-indicator")!
        .violations.map((v) => v.severity);

    it("warns (not errors) for a 2px ring at 8% opacity", async () => {
      const report = await run("indicator-faint-ring");
      expect(severities(report)).toEqual(["warning"]);
    });

    it("still errors when nothing is drawn", async () => {
      const report = await run("indicator-none-button");
      expect(severities(report)).toContain("error");
    });

    it("passes a clear ring", async () => {
      const report = await run("indicator-clear-ring");
      expect(status(report, "missing-focus-indicator")).toBe("passed");
    });
  });

  describe("sortable headers", () => {
    it("reports click-to-sort headers that cannot take focus", async () => {
      const report = await run("unreachable-sortable-headers");
      expect(status(report, "unreachable-elements")).toBe("failed");
    });
  });

  describe("duplicate ids", () => {
    it.each([
      ["dupid-first-link-reused", "passed"],
      ["dupid-adjacent-buttons", "passed"],
      ["dupid-container-reused", "passed"],
      ["dupid-control-unreachable-duplicate", "failed"],
    ])("%s -> unreachable-elements %s", async (name, expected) => {
      const report = await run(name);
      expect(status(report, "unreachable-elements")).toBe(expected);
      if (expected === "passed") {
        expect(status(report, "keyboard-trap")).toBe("passed");
      }
    });
  });

  describe("interaction mode edge cases", () => {
    it("activates a visually hidden checkbox through its label", async () => {
      const report = await run("interaction-sr-only-checkbox", true);
      expect(status(report, "focus-after-interaction")).toBe("passed");
    });

    it("still reports a control covered by something other than its label", async () => {
      const report = await run("interaction-control-under-overlay", true);
      expect(status(report, "focus-after-interaction")).toBe("error");
    });
  });

  describe("crawl early exit", () => {
    it("ends quickly on a page with nothing focusable", async () => {
      const started = Date.now();
      const report = await run("no-focusable-elements");
      expect(Date.now() - started).toBeLessThan(15_000);
      expect(report.crawl.totalFocusableElements).toBe(0);
      expect(report.crawl.cycleCompleted).toBe(true);
      expect(status(report, "keyboard-trap")).toBe("passed");
    });

    it("stops a single-element trap after a few presses and reports it once", async () => {
      const report = await run("first-control-trap", false, 100);
      expect(report.focusSequence?.length ?? 0).toBeLessThanOrEqual(20);
      const rule = report.rules.find((r) => r.ruleId === "keyboard-trap")!;
      expect(
        rule.violations.filter((v) => v.severity === "error"),
      ).toHaveLength(1);
    });
  });

  describe("keyboard-trap", () => {
    it.each(["first-control-trap", "mid-page-trap", "last-element-trap"])(
      "fails for %s",
      async (fixture) => {
        const report = await run(fixture, false, 40);
        expect(status(report, "keyboard-trap")).toBe("failed");
        expect(report.crawl.cycleCompleted).toBe(false);
        const rule = report.rules.find((r) => r.ruleId === "keyboard-trap")!;
        expect(rule.violations.some((v) => v.severity === "error")).toBe(true);
      },
    );

    it("does not flag a trap-free single control as a completed-cycle trap", async () => {
      const report = await run("single-control");
      expect(report.crawl.cycleCompleted).toBe(true);
      expect(status(report, "keyboard-trap")).toBe("passed");
    });

    it("passes when there are no focusable elements", async () => {
      const report = await run("no-focusables");
      expect(report.focusSequence).toHaveLength(0);
      expect(status(report, "keyboard-trap")).toBe("passed");
    });

    it("catches a positive-tabindex element a fresh user reaches first", async () => {
      const report = await run("order-positive-tabindex-last");
      expect(status(report, "focus-order-mismatch")).toBe("failed");
    });

    it("does not raise focus-order-mismatch noise for a first-stop trap", async () => {
      const report = await run("first-control-trap");
      expect(status(report, "focus-order-mismatch")).toBe("passed");
    });
  });

  describe("unreachable-elements", () => {
    it("flags a role=button without tabindex", async () => {
      const report = await run("unreachable-div-button");
      expect(status(report, "unreachable-elements")).toBe("failed");
    });

    it("ignores disabled and hidden controls", async () => {
      const report = await run("hidden-disabled");
      expect(report.focusSequence.map((e) => e.selector)).toEqual(["#a", "#b"]);
      expect(status(report, "unreachable-elements")).toBe("passed");
    });
  });

  describe("unreachable-elements: native radio groups", () => {
    it.each([
      "unreachable-native-radio-group",
      "unreachable-radio-disabled-and-separate",
    ])("does not flag arrow-key members: %s", async (fixture) => {
      const report = await run(fixture);
      expect(status(report, "unreachable-elements")).toBe("passed");
    });
  });

  describe("unreachable-elements: disabled controls with role/tabindex", () => {
    it("ignores natively disabled controls", async () => {
      const report = await run("unreachable-disabled-with-role");
      expect(report.focusSequence.map((e) => e.selector)).toEqual(["#ok"]);
      expect(status(report, "unreachable-elements")).toBe("passed");
    });
  });

  describe("unreachable-elements: inert and non-editable content", () => {
    it.each(["unreachable-inert-region", "unreachable-contenteditable-false"])(
      "ignores non-interactive content: %s",
      async (fixture) => {
        const report = await run(fixture);
        expect(report.focusSequence.map((e) => e.selector)).toEqual(["#ok"]);
        expect(status(report, "unreachable-elements")).toBe("passed");
      },
    );

    it("still flags an editable region that is not reachable", async () => {
      const report = await run("unreachable-contenteditable-tabindex-off");
      expect(status(report, "unreachable-elements")).toBe("failed");
    });
  });

  describe("tabindex-abuse", () => {
    it("flags positive tabindex", async () => {
      const report = await run("positive-tabindex");
      expect(status(report, "tabindex-abuse")).toBe("failed");
    });

    it("passes without positive tabindex", async () => {
      const report = await run("single-control");
      expect(status(report, "tabindex-abuse")).toBe("passed");
    });
  });

  describe("missing-focus-indicator", () => {
    it("flags outline:none", async () => {
      const report = await run("no-focus-indicator");
      expect(status(report, "missing-focus-indicator")).toBe("failed");
    });

    it("passes with a visible outline", async () => {
      const report = await run("single-control");
      expect(status(report, "missing-focus-indicator")).toBe("passed");
    });

    it.each([
      "focus-ind-transparent-outline",
      "focus-ind-cursor-only",
      "focus-ind-custom-property-only",
      "focus-ind-pseudo-no-content",
      "focus-ind-hidden-descendant",
      "focus-ind-clipped-outline",
      "focus-ind-ambient-animation",
      "focus-ind-outline-same-as-background",
      "focus-ind-transparent-shadow",
      "focus-ind-zero-width-outline",
      "focus-ind-ambient-infinite-alternate",
      "focus-ind-ambient-colour-cycle",
      "focus-ind-transition-cursor-only",
      "focus-ind-animation-noop",
      "focus-ind-animation-transparent-ring",
    ])("flags a change the user cannot see: %s", async (fixture) => {
      const report = await run(fixture);
      expect(status(report, "missing-focus-indicator")).toBe("failed");
    });

    it.each([
      "focus-ind-border-change",
      "focus-ind-background-change",
      "focus-ind-box-shadow-ring",
      "focus-ind-outline-offset",
      "focus-ind-transition-outline",
      "focus-ind-animation-on-focus",
      "focus-ind-underline",
      "focus-ind-outline-in-clip-with-room",
      "focus-ind-wrapper-two-controls",
      "focus-ind-animation-infinite-pulse",
      "focus-ind-animation-delayed-fade",
      "focus-ind-animation-border-grow",
      "focus-ind-animation-js-waapi",
      "focus-ind-transition-slow-background",
      "focus-ind-transition-slow-shadow",
      "focus-ind-transition-wrapper-fade",
    ])("passes a visible indicator: %s", async (fixture) => {
      const report = await run(fixture);
      expect(status(report, "missing-focus-indicator")).toBe("passed");
    });

    it("fails without a skip link", async () => {
      const report = await run("skip-link-missing");
      expect(status(report, "skip-link")).toBe("failed");
    });
  });

  describe("skip-link native fragment behaviour", () => {
    it.each([
      ["skip-native-fragment-nonfocusable", "passed"],
      ["skip-noop-prevented", "failed"],
      ["skip-noop-prevented-nonfocusable", "failed"],
    ])("%s -> %s", async (name, expected) => {
      const report = await run(name);
      expect(status(report, "skip-link")).toBe(expected);
    });
  });

  describe("skip-link recognition and verdicts", () => {
    it.each([
      ["skip-nothing-to-skip", "passed"],
      ["skip-german-wording", "passed"],
      ["skip-bulgarian-wording", "passed"],
      ["skip-french-structural", "passed"],
      ["skip-target-heading", "passed"],
      ["skip-target-empty-anchor", "passed"],
      ["skip-heading-works-with-nav", "passed"],
      ["skip-handler-wrong-target", "failed"],
      ["skip-control-heading-noop", "failed"],
      ["skip-control-missing-target", "failed"],
      ["skip-inside-main-no-wording", "passed"],
      ["skip-second-stop", "passed"],
      ["skip-after-positive-tabindex", "passed"],
      ["skip-control-short-jump", "failed"],
      ["skip-control-missing-with-nav", "failed"],
    ])("%s -> %s", async (name, expected) => {
      const report = await run(name);
      expect(status(report, "skip-link")).toBe(expected);
    });

    it('does not press a script-driven href="#" link (documented gap: reported as missing)', async () => {
      const report = await run("skip-bare-hash-handler");
      expect(status(report, "skip-link")).toBe("failed");
    });

    it("treats a first-stop jump link that bypasses the navigation as a skip link", async () => {
      const report = await run("skip-control-section-nav");
      expect(status(report, "skip-link")).toBe("passed");
    });

    it("recognises a localized skip link into main with no wording at all", async () => {
      const report = await run("skip-german-wording");
      expect(report.rules.find((r) => r.ruleId === "skip-link")!.status).toBe(
        "passed",
      );
    });

    it("does not activate a hash-router link or crawl another view", async () => {
      const report = await run("skip-router-link");
      const sequence = (report.focusSequence ?? []).map((f) => f.selector);
      expect(sequence).not.toContain("#dash-1");
      expect(sequence).toContain("#home-1");
    });
  });

  describe("focus-not-obscured", () => {
    it("flags a control covered by an overlay", async () => {
      const report = await run("obscured");
      expect(status(report, "focus-not-obscured")).toBe("failed");
    });

    it.each([
      ["obscured-cover-with-text", "passed"],
      ["obscured-ancestor-pseudo-cover", "failed"],
      ["obscured-transparent-cover", "passed"],
      ["obscured-pointer-events-none-cover", "failed"],
      ["obscured-pointer-events-none-transparent", "passed"],
      ["obscured-pointer-events-none-behind", "passed"],
      ["obscured-ancestor-pseudo-behind", "passed"],
      ["obscured-ancestor-pseudo-transparent", "passed"],
    ])("%s -> %s", async (name, expected) => {
      const report = await run(name);
      expect(status(report, "focus-not-obscured")).toBe(expected);
    });
  });

  describe("focus-after-interaction", () => {
    it("fails when the clicked control is removed and focus is lost", async () => {
      const report = await run("focus-lost", true);
      expect(status(report, "focus-after-interaction")).toBe("failed");
    });

    it("passes when focus stays on the control", async () => {
      const report = await run("focus-kept", true);
      expect(status(report, "focus-after-interaction")).toBe("passed");
    });
  });

  describe("focus-after-interaction: invisible focus", () => {
    it.each([
      "interaction-opacity-zero-same-control",
      "interaction-scale-zero-same-control",
      "interaction-offscreen-same-control",
      "interaction-ancestor-opacity-zero",
      "interaction-moved-to-opacity-zero-heading",
      "interaction-opacity-low-same-control",
      "interaction-offscreen-right",
      "interaction-offscreen-bottom",
      "interaction-clip-rect-zero",
      "interaction-clip-path-inset",
    ])("fails when focus ends up invisible: %s", async (fixture) => {
      const report = await run(fixture, true);
      expect(status(report, "focus-after-interaction")).toBe("failed");
    });

    it("tests input type=submit and flags a self-destroying handler", async () => {
      const report = await run("interaction-submit-input-destroyed", true);
      expect(status(report, "focus-after-interaction")).toBe("failed");
    });

    it.each([
      ["interaction-covered-after-click", "failed"],
      ["interaction-same-colour-after-click", "failed"],
      ["interaction-transparent-cover-after-click", "passed"],
      ["interaction-style-change-after-click", "passed"],
    ])("%s -> %s", async (name, expected) => {
      const report = await run(name, true);
      expect(status(report, "focus-after-interaction")).toBe(expected);
    });

    it("flags a control that removes itself on click", async () => {
      const report = await run("interaction-removed-button", true);
      expect(status(report, "focus-after-interaction")).toBe("failed");
    });

    it("passes when the control is only partly transparent", async () => {
      const report = await run("interaction-opacity-visible-control", true);
      expect(status(report, "focus-after-interaction")).toBe("passed");
    });

    it("passes when focus moves to a visible heading", async () => {
      const report = await run("interaction-moved-to-visible-heading", true);
      expect(status(report, "focus-after-interaction")).toBe("passed");
    });
  });

  describe("tabindex-abuse: dynamic", () => {
    it("flags a positive tabindex added by script after load", async () => {
      const report = await run("tabindex-dynamic-positive");
      expect(status(report, "tabindex-abuse")).toBe("failed");
    });
  });

  describe("roving-tabindex-broken: widget variants", () => {
    it.each([
      "roving-native-button-tab-broken",
      "roving-toolbar-broken",
      "roving-toolbar-link-first",
    ])("flags a broken widget: %s", async (fixture) => {
      const report = await run(fixture);
      expect(status(report, "roving-tabindex-broken")).toBe("failed");
    });

    it.each([
      "roving-toolbar-working",
      "roving-toolbar-link-first-working",
      "roving-grid-3x3-working",
      "roving-tablist-disabled-member",
    ])("passes a working widget: %s", async (fixture) => {
      const report = await run(fixture);
      expect(status(report, "roving-tabindex-broken")).toBe("passed");
      expect(status(report, "unreachable-elements")).toBe("passed");
    });
  });

  describe("roving-tabindex-broken", () => {
    it("passes for a working roving tablist", async () => {
      const report = await run("roving-ok");
      expect(status(report, "roving-tabindex-broken")).toBe("passed");
    });

    it("fails when arrow keys do not move focus", async () => {
      const report = await run("roving-broken");
      expect(status(report, "roving-tabindex-broken")).toBe("failed");
    });
  });

  describe("iframes", () => {
    it("excludes iframe content from the tab order", async () => {
      const report = await run("iframe");
      expect(report.focusSequence.map((e) => e.selector)).toEqual(["#a", "#z"]);
    });
  });
});

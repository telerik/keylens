import type {
  Rule,
  CrawlResult,
  RuleResult,
  InteractionResult,
  RuleViolation,
} from "../types/index.js";

/**
 * Focus After Interaction rule (WCAG 2.4.3 / 2.4.7).
 *
 * After clicking a button or interactive widget, focus should remain on the element,
 * move to a logical target (e.g. opened dialog), or at minimum not be lost entirely.
 * Detects cases where focus reverts to <body> after interaction.
 */
export class FocusAfterInteractionRule implements Rule {
  id = "focus-after-interaction";
  name = "Focus After Interaction";
  description =
    "Ensures focus is not lost after clicking interactive elements.";
  severity = "error" as const;
  wcag = ["2.4.3", "2.4.7"];

  async evaluate(crawlResult: CrawlResult): Promise<RuleResult> {
    const interactions = crawlResult.interactionResults ?? [];

    const failedInteractions = interactions.filter(
      (result) => result.status === "failed",
    );
    const erroredInteractions = interactions.filter(
      (result) => result.status === "error",
    );

    if (failedInteractions.length === 0 && erroredInteractions.length > 0) {
      throw new Error(
        `${erroredInteractions.length} interaction case(s) could not be evaluated`,
      );
    }

    const toElement = (r: InteractionResult) => ({
      selector: r.element.selector,
      outerHTML: `<${r.element.tagName} role="${r.element.role}">${r.element.accessibleName}</${r.element.tagName}>`,
      accessibleName: r.element.accessibleName || undefined,
    });

    const violations: RuleViolation[] = failedInteractions.map((r) => ({
      ruleId: this.id,
      ruleName: this.name,
      severity: this.severity,
      message:
        r.message ??
        `Focus became invalid after ${r.action} on ${r.element.selector}`,
      elements: [toElement(r)],
      wcag: this.wcag,
      impact:
        "Keyboard users lose their position on the page after interacting with this element, forcing them to Tab from the beginning.",
    }));

    // Controls whose request was dropped were activated but not judged: the
    // page went down its failure path. Say so instead of counting them as
    // passed; one warning for all of them, one entry per control.
    const untested = new Map<string, InteractionResult>();
    for (const r of interactions) {
      if (r.status === "skipped" && r.reason === "write-blocked") {
        if (!untested.has(r.element.selector)) {
          untested.set(r.element.selector, r);
        }
      }
    }
    if (untested.size > 0) {
      violations.push({
        ruleId: this.id,
        ruleName: this.name,
        severity: "warning",
        message: `${untested.size} control(s) send a state-changing request when activated. The audit dropped it, so focus after the request completes was not tested. Set interactions.writes to "allow" against disposable data to test it.`,
        elements: [...untested.values()].map(toElement),
        wcag: this.wcag,
        impact:
          "A focus defect that only appears after a successful save, delete or submit is not covered by this audit.",
      });
    }

    return {
      ruleId: this.id,
      passed: violations.length === 0,
      status: violations.length === 0 ? "passed" : "failed",
      violations,
      duration: 0,
    };
  }
}

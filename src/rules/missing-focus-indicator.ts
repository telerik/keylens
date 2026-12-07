import type {
  Rule,
  CrawlResult,
  RuleResult,
  FocusedElement,
} from "../types/index.js";
import {
  classifyFocusChange,
  hasVisibleFocusChange,
} from "../utils/focus-style-diff.js";

export { hasVisibleFocusChange };

/**
 * Detects interactive elements that lack a visible focus indicator (WCAG 2.4.7).
 *
 * Diffs the full computed-style declaration (every longhand CSS property, not
 * a curated subset) for the element, its ::before/::after pseudo-elements,
 * and a chain of ancestors, taken while the element was focused against one
 * taken once focus moved away. Any difference counts as a visible indicator —
 * this catches CSS pseudo-class styles, JS/attribute-driven indicators, and
 * :focus-within container patterns (including ones applied several levels up
 * the tree, not just the direct parent), regardless of which CSS property
 * was used to implement them. Only properties that can actually paint count
 * (cursor, custom properties and transparent/zero-width decorations do not).
 * Outline/box-shadow-only changes can be clipped or covered, so they are
 * confirmed by the crawler's screenshot pass when it ran.
 */
export class MissingFocusIndicatorRule implements Rule {
  id = "missing-focus-indicator";
  name = "Missing Focus Indicator";
  description =
    "Detects interactive elements that lack a visible focus indicator.";
  severity = "error" as const;
  wcag = ["2.4.7"];

  async evaluate(crawlResult: CrawlResult): Promise<RuleResult> {
    const { focusSequence } = crawlResult;

    const noIndicatorElements: FocusedElement[] = [];
    const lowContrastElements: FocusedElement[] = [];
    const unverifiedElements: FocusedElement[] = [];
    const reported = new Set<string>();
    for (const el of focusSequence) {
      if (!el.focusedStyleSnapshot || !el.unfocusedStyleSnapshot) {
        el.hasFocusIndicator = null;
        continue;
      }
      // Already reported as covered by focus-not-obscured; whether it has an
      // indicator cannot be judged while something hides it.
      if (el.isObscured === true) {
        el.hasFocusIndicator = null;
        continue;
      }
      const strength = classifyFocusChange(
        el.focusedStyleSnapshot,
        el.unfocusedStyleSnapshot,
      );
      // Weak changes (outline/box-shadow only) are trusted unless the
      // screenshot pass ran and saw no pixels change.
      const hasIndicator =
        strength === "strong" ||
        (strength === "weak" && el.focusIndicatorPixelConfirmed !== false) ||
        el.focusIndicatorPixelConfirmed === true;
      el.hasFocusIndicator = hasIndicator;
      if (hasIndicator) continue;
      if (reported.has(el.selector)) continue;
      reported.add(el.selector);
      if (el.focusIndicatorLowContrast === true) {
        lowContrastElements.push(el);
      } else if (el.focusIndicatorUnverified === true) {
        // The screenshot could not confirm the indicator either way.
        unverifiedElements.push(el);
      } else {
        noIndicatorElements.push(el);
      }
    }

    const toViolationElements = (els: FocusedElement[]) =>
      els.map((el) => ({
        selector: el.selector,
        outerHTML: el.outerHTML,
        tabPosition: el.tabIndex,
        accessibleName: el.accessibleName || undefined,
      }));
    const violations: RuleResult["violations"] = [];

    if (lowContrastElements.length > 0) {
      violations.push({
        ruleId: this.id,
        ruleName: this.name,
        severity: "warning",
        message: `${lowContrastElements.length} element(s) draw a focus indicator that is barely visible (it only shows up at a much stricter pixel comparison). Increase its contrast.`,
        elements: toViolationElements(lowContrastElements),
        wcag: this.wcag,
        impact:
          "Keyboard users with low vision may not see which element has focus.",
      });
    }

    if (unverifiedElements.length > 0) {
      violations.push({
        ruleId: this.id,
        ruleName: this.name,
        severity: "warning",
        message: `${unverifiedElements.length} element(s) show no style change when focused, and a screenshot could not confirm it either way (focus would not stay on the element, or the capture failed).`,
        elements: toViolationElements(unverifiedElements),
        wcag: this.wcag,
        impact:
          "These elements may lack a visible focus indicator; audit them separately.",
      });
    }

    if (noIndicatorElements.length === 0) {
      return {
        ruleId: this.id,
        passed: violations.length === 0,
        status: violations.length === 0 ? "passed" : "failed",
        violations,
        duration: 0,
      };
    }

    return {
      ruleId: this.id,
      passed: false,
      status: "failed",
      violations: [
        ...violations,
        {
          ruleId: this.id,
          ruleName: this.name,
          severity: this.severity,
          message: `${noIndicatorElements.length} element(s) show no visible change between focused and unfocused states.`,
          elements: noIndicatorElements.map((el) => ({
            selector: el.selector,
            outerHTML: el.outerHTML,
            tabPosition: el.tabIndex,
            accessibleName: el.accessibleName || undefined,
          })),
          wcag: this.wcag,
          impact:
            "Keyboard users cannot see which element currently has focus, making navigation extremely difficult.",
        },
      ],
      duration: 0,
    };
  }
}

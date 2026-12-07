import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { audit } from "@/index.js";
import { DEFAULT_CONFIG } from "@/utils/config.js";

describe("Integration: a default audit must not act on the page under test", () => {
  let server: Server;
  let base = "";
  let current = "";
  let hits: string[] = [];

  beforeAll(async () => {
    server = createServer((request, response) => {
      hits.push(request.url ?? "");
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
    if (!address || typeof address === "string") throw new Error("no address");
    base = `http://127.0.0.1:${address.port}`;
  });

  afterAll(
    () =>
      new Promise<void>((done, reject) => {
        server.close((e) => (e ? reject(e) : done()));
      }),
  );

  async function run(
    fixture: string,
    interactions = false,
    writes: "block" | "allow" = "block",
  ) {
    current = fixture;
    hits = [];
    const report = await audit(`${base}/page.html`, {
      ...DEFAULT_CONFIG,
      reporters: [],
      maxTabs: 10,
      tabDelay: 20,
      waitAfterLoad: 50,
      interactions: {
        ...DEFAULT_CONFIG.interactions,
        enabled: interactions,
        writes,
      },
    });
    return { report, hits: [...hits] };
  }

  it.each([
    "safe-skip-trial-button",
    "safe-invite-header",
    "safe-fixed-shell",
    "safe-privacy-chat",
  ])("%s: no control is activated", async (fixture) => {
    const { hits } = await run(fixture);
    expect(hits.filter((h) => h.startsWith("/beacon"))).toEqual([]);
  });

  it("does not follow a non-skip link and keeps auditing the requested page", async () => {
    const { report, hits } = await run("safe-portal-link");
    expect(hits.filter((h) => h.includes("elsewhere"))).toEqual([]);
    expect(report.url).toContain("/page.html");
  });

  it("still dismisses a real cookie banner (negative control)", async () => {
    const { report } = await run("safe-real-cookie-banner");
    expect(report.crawl.prepare?.dismissals.length ?? 0).toBeGreaterThan(0);
  });

  it("drops scripted writes in interaction mode however the control is worded", async () => {
    const { report, hits } = await run("interaction-destructive-wording", true);
    expect(report.crawl.interactions?.attempted).toBeGreaterThan(0);
    expect(hits.filter((h) => h.startsWith("/beacon"))).toEqual([]);
    // A dropped beacon changes nothing the page can see: the cases still count.
    expect(report.crawl.interactions?.passed).toBeGreaterThan(0);
  });

  it("does not claim a pass when a dropped write decided what the page did", async () => {
    const { report, hits } = await run("interaction-save-then-remove", true);
    expect(hits.filter((h) => h.startsWith("/write"))).toEqual([]);
    const save = report.interactionResults?.find(
      (r) => r.element.selector === "#save",
    );
    expect(save?.status).toBe("skipped");
    expect(save?.reason).toBe("write-blocked");
    // The click happened, so the case counts as attempted, and the rule
    // says the control was not tested instead of showing a clean pass.
    expect(report.crawl.interactions?.attempted).toBeGreaterThan(0);
    const rule = report.rules.find(
      (r) => r.ruleId === "focus-after-interaction",
    );
    expect(rule?.violations.map((v) => v.severity)).toEqual(["warning"]);
    expect(rule?.violations[0].elements.map((e) => e.selector)).toEqual([
      "#save",
    ]);
  });

  it("tests the success path when writes are allowed", async () => {
    const { report, hits } = await run(
      "interaction-save-then-remove",
      true,
      "allow",
    );
    expect(hits.filter((h) => h.startsWith("/write"))).toHaveLength(1);
    const save = report.interactionResults?.find(
      (r) => r.element.selector === "#save",
    );
    expect(save?.status).toBe("failed");
  });
});

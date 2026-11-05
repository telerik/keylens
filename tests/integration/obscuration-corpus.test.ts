import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import { audit } from "@/index.js";
import { OBSCURATION_VARIANTS } from "@tests/helpers/obscuration-variants.js";

describe("Integration: focus-not-obscured variant corpus", () => {
  let server: Server;
  let base = "";

  beforeAll(async () => {
    server = createServer((request, response) => {
      const id = decodeURIComponent((request.url ?? "").slice(1));
      const variant = OBSCURATION_VARIANTS.find((v) => v.id === id);
      response.writeHead(variant ? 200 : 404, {
        "content-type": "text/html; charset=utf-8",
      });
      response.end(variant?.html ?? "");
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Corpus server did not expose an address");
    }
    base = `http://127.0.0.1:${address.port}`;
  });

  afterAll(
    () =>
      new Promise<void>((done, reject) => {
        server.close((error) => (error ? reject(error) : done()));
      }),
  );

  it.each(
    OBSCURATION_VARIANTS.filter((v) => v.label !== "partial").map(
      (v) => [v.id, v.label] as const,
    ),
  )("%s is %s", async (id, label) => {
    const report = await audit(`${base}/${id}`, {
      maxTabs: 6,
      tabDelay: 20,
      waitAfterLoad: 50,
    });
    const rule = report.rules.find((r) => r.ruleId === "focus-not-obscured");
    expect(rule?.status).toBe(label === "covered" ? "failed" : "passed");
  });
});

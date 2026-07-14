import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import fs from "node:fs/promises";
import { chromium, type Browser } from "playwright";
import { parseApprovedManifest } from "../../lib/agents/user/transitions/manifest";
import { runTransitionScenario } from "../../lib/agents/user/transitions/runner";

let browser: Browser;

beforeAll(async () => { browser = await chromium.launch({ headless: true }); });
afterAll(async () => { await browser.close(); });

describe("DATC controlled benchmark", () => {
  test("classifies all 30 broken/fixed pairs without inconclusive results", async () => {
    const raw = JSON.parse(await fs.readFile("benchmarks/transition-contracts/manifest.v1.json", "utf8"));
    const manifest = parseApprovedManifest(raw);
    expect(manifest.scenarios).toHaveLength(60);
    for (const scenario of manifest.scenarios) {
      const result = await runTransitionScenario(browser, scenario, {
        quietMs: 10,
        stateTimeoutMs: 1_000,
        maxRecoveryKeystrokes: 30,
      });
      expect(result.oracle.verdict, `${scenario.id}: ${result.oracle.code}`).toBe(scenario.expectedVerdict);
      if (scenario.id === "focus-trap--broken") {
        expect(result.oracle.code).toBe("FOCUS_ESCAPE_FAILED");
        expect(result.recovery?.minimumKeystrokes).toBe("unreachable");
      }
    }
  }, 180_000);
});

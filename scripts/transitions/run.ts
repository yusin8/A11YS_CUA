import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";
import { canonicalize, parseApprovedManifest } from "../../lib/agents/user/transitions/manifest";
import { fingerprint } from "../../lib/agents/user/transitions/state_capture";
import { runTransitionScenario } from "../../lib/agents/user/transitions/runner";
import { parseOptions, readJson, requiredOption, writeJson } from "./cli";

const options = parseOptions();
const manifestPath = requiredOption(options, "manifest");
const manifest = parseApprovedManifest(await readJson(manifestPath));
const repeat = positiveInteger(options.get("repeat") ?? "1", "repeat");
const concurrency = positiveInteger(options.get("concurrency") ?? "1", "concurrency");
const runId = options.get("run-id") ?? new Date().toISOString().replace(/[:.]/g, "-");
const runDir = path.resolve(".omx/state/transition-runs", runId);
const evidenceDir = path.join(runDir, "evidence");
const resultFile = path.join(runDir, "results.jsonl");
await fs.mkdir(runDir, { recursive: true });
await fs.writeFile(resultFile, "", "utf8");
await writeJson(path.join(runDir, "run.json"), {
  runId,
  manifest: path.resolve(manifestPath),
  manifestHash: manifest.contentHash,
  benchmarkVersion: manifest.benchmarkVersion,
  concurrency,
  repeat,
  startedAt: new Date().toISOString(),
});

const browser = await chromium.launch({ headless: options.get("headless") !== "false" });
const quietMs = optionalNonNegativeInteger(options.get("quiet-ms"), "quiet-ms");
const stateTimeoutMs = optionalPositiveInteger(options.get("state-timeout-ms"), "state-timeout-ms");
const maxRecoveryKeystrokes = optionalPositiveInteger(options.get("max-recovery-keystrokes"), "max-recovery-keystrokes");
const captureScreenshots = options.get("screenshots") !== "false";
let completed = 0;
let writeChain = Promise.resolve();
try {
  const jobs = Array.from({ length: repeat }, (_, repeatIndex) =>
    manifest.scenarios.map((scenario) => ({ repeatIndex, scenario }))).flat();
  await runPool(jobs, concurrency, async ({ repeatIndex, scenario }) => {
      const result = await runTransitionScenario(browser, scenario, {
        artifactsDir: captureScreenshots ? path.join(evidenceDir, `repeat-${repeatIndex + 1}`) : undefined,
        quietMs,
        stateTimeoutMs,
        maxRecoveryKeystrokes,
      });
      const record = {
        runId,
        repeatIndex,
        expectedVerdict: scenario.expectedVerdict ?? null,
        evidenceHash: fingerprint(normalizeEvidence(result)),
        result,
      };
      writeChain = writeChain.then(() => fs.appendFile(resultFile, `${JSON.stringify(record)}\n`, "utf8"));
      await writeChain;
      completed++;
      console.log(`[${completed}/${manifest.scenarios.length * repeat}] ${scenario.id}: ${result.oracle.verdict}/${result.oracle.code}`);
  });
} finally {
  await browser.close();
}

async function runPool<T>(items: T[], limit: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      await work(items[index]);
    }
  });
  await Promise.all(workers);
}

function optionalPositiveInteger(value: string | undefined, name: string): number | undefined {
  return value === undefined ? undefined : positiveInteger(value, name);
}

function optionalNonNegativeInteger(value: string | undefined, name: string): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) throw new Error(`--${name} must be a non-negative integer`);
  return parsed;
}
console.log(`DATC run complete: ${runDir}`);

function positiveInteger(value: string, name: string): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) throw new Error(`--${name} must be a positive integer`);
  return parsed;
}

function normalizeEvidence(value: unknown): unknown {
  return JSON.parse(canonicalize(value), (key, item) => {
    if (["startedAt", "durationMs", "timestamp", "elapsedMs", "screenshot"].includes(key)) return undefined;
    return item;
  });
}

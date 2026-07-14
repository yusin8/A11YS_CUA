import fs from "node:fs/promises";
import path from "node:path";
import type { TransitionRunResult } from "../../lib/agents/user/transitions/runner";
import { parseOptions, requiredOption, writeJson } from "./cli";

interface RunRecord {
  evidenceHash: string;
  expectedVerdict: "PASS" | "FAIL" | null;
  repeatIndex: number;
  result: TransitionRunResult;
}

const options = parseOptions();
const runDir = resolveRun(requiredOption(options, "run"));
const records = await readRecords(path.join(runDir, "results.jsonl"));
const contracts = ["input", "perception", "focus"] as const;
const groups = Object.fromEntries(contracts.map((contract) => [
  contract,
  metrics(records.filter((record) => record.result.contract === contract)),
]));
const summary = {
  runDir,
  records: records.length,
  scenarios: new Set(records.map((record) => record.result.scenarioId)).size,
  overall: metrics(records),
  byContract: groups,
};
await writeJson(path.join(runDir, "summary.json"), summary);
await fs.writeFile(path.join(runDir, "summary.csv"), toCsv(summary.byContract), "utf8");
console.log(JSON.stringify(summary, null, 2));

function resolveRun(value: string): string {
  return path.resolve(value.includes(path.sep) ? value : path.join(".omx/state/transition-runs", value));
}

async function readRecords(file: string): Promise<RunRecord[]> {
  const lines = (await fs.readFile(file, "utf8")).split(/\r?\n/).filter(Boolean);
  return lines.map((line) => JSON.parse(line) as RunRecord);
}

function metrics(records: RunRecord[]) {
  const tp = records.filter((item) => item.expectedVerdict === "FAIL" && item.result.oracle.verdict === "FAIL").length;
  const fp = records.filter((item) => item.expectedVerdict === "PASS" && item.result.oracle.verdict === "FAIL").length;
  const fn = records.filter((item) => item.expectedVerdict === "FAIL" && item.result.oracle.verdict !== "FAIL").length;
  const inconclusive = records.filter((item) => item.result.oracle.verdict === "INCONCLUSIVE").length;
  const byScenario = new Map<string, Set<string>>();
  for (const item of records) {
    const outcomes = byScenario.get(item.result.scenarioId) ?? new Set<string>();
    outcomes.add(`${item.result.oracle.verdict}:${item.result.oracle.code}:${item.evidenceHash}`);
    byScenario.set(item.result.scenarioId, outcomes);
  }
  const deterministic = [...byScenario.values()].filter((outcomes) => outcomes.size === 1).length;
  const precision = ratio(tp, tp + fp);
  const recall = ratio(tp, tp + fn);
  return {
    count: records.length,
    tp, fp, fn,
    precision,
    recall,
    f1: precision + recall === 0 ? 0 : 2 * precision * recall / (precision + recall),
    inconclusiveRate: ratio(inconclusive, records.length),
    deterministicScenarioRate: ratio(deterministic, byScenario.size),
    averageDurationMs: ratio(records.reduce((sum, item) => sum + item.result.durationMs, 0), records.length),
  };
}

function ratio(numerator: number, denominator: number): number {
  return denominator === 0 ? 0 : numerator / denominator;
}

function toCsv(groups: Record<string, ReturnType<typeof metrics>>): string {
  const header = "contract,count,tp,fp,fn,precision,recall,f1,inconclusive_rate,deterministic_scenario_rate,average_duration_ms";
  const rows = Object.entries(groups).map(([contract, value]) => [
    contract, value.count, value.tp, value.fp, value.fn, value.precision, value.recall, value.f1,
    value.inconclusiveRate, value.deterministicScenarioRate, value.averageDurationMs,
  ].join(","));
  return `${[header, ...rows].join("\n")}\n`;
}

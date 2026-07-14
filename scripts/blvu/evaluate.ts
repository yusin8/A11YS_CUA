import fs from "node:fs/promises";
import path from "node:path";
import type { RunResult } from "../../lib/blvu_sim/agent";
import { expectedBlvuSuccess, getTask, type Variant } from "../../lib/blvu_sim/tasks";
import { parseOptions, requiredOption, writeJson } from "../transitions/cli";

/**
 * BLVU-sim 결과 집계.
 * 사용: bun scripts/blvu/evaluate.ts --run <run-id|경로>
 * 핵심 지표:
 *  - 판별정확도: fixed에서 성공 + broken에서 실패 = BLVU 기대와 일치한 비율 (접근성 계측기 유효성)
 *  - 종료인지: 에이전트의 done 선언(taskCompleted)이 oracle과 일치한 비율
 */

interface Record_ { preset: string; rep: number; taskId: string; variant: Variant; result: RunResult | { error: string } }

const options = parseOptions();
const runArg = requiredOption(options, "run");
const runDir = path.resolve(runArg.includes(path.sep) ? runArg : path.join(".omx/state/blvu-runs", runArg));
const lines = (await fs.readFile(path.join(runDir, "results.jsonl"), "utf8")).split(/\r?\n/).filter(Boolean);
const records = lines.map((line) => JSON.parse(line) as Record_);

const byPreset = new Map<string, Record_[]>();
for (const record of records) {
  const list = byPreset.get(record.preset) ?? [];
  list.push(record);
  byPreset.set(record.preset, list);
}

function pct(n: number, d: number): string {
  return d === 0 ? "—" : `${Math.round((n / d) * 100)}%`;
}

interface Row {
  preset: string; runs: number; errors: number;
  fixedSuccess: string; brokenSuccess: string; liveSuccess: string;
  measurementAccuracy: string; endStateAgreement: string;
  avgSteps: number; avgSec: number; avgTokens: number; avgCostUsd: number; silentActivations: number;
}

const rows: Row[] = [];
for (const [preset, list] of byPreset) {
  const ok = list.filter((r): r is Record_ & { result: RunResult } => !("error" in r.result));
  const errors = list.length - ok.length;
  const fixed = ok.filter((r) => r.variant === "fixed");
  const broken = ok.filter((r) => r.variant === "broken");
  const live = ok.filter((r) => r.variant === "live");
  const measurementHits = ok.filter((r) => r.result.success === expectedBlvuSuccess(getTask(r.taskId), r.variant)).length;
  const declared = ok.filter((r) => r.result.claimedSuccess !== null);
  const endStateHits = declared.filter((r) => r.result.claimedSuccess === r.result.success).length;
  const avg = (f: (r: RunResult) => number) => ok.length ? ok.reduce((sum, r) => sum + f(r.result), 0) / ok.length : 0;
  rows.push({
    preset, runs: list.length, errors,
    fixedSuccess: pct(fixed.filter((r) => r.result.success).length, fixed.length),
    brokenSuccess: pct(broken.filter((r) => r.result.success).length, broken.length),
    liveSuccess: pct(live.filter((r) => r.result.success).length, live.length),
    measurementAccuracy: pct(measurementHits, ok.length),
    endStateAgreement: pct(endStateHits, declared.length),
    avgSteps: Number(avg((r) => r.metrics.steps).toFixed(1)),
    avgSec: Number((avg((r) => r.metrics.wallMs) / 1000).toFixed(1)),
    avgTokens: Math.round(avg((r) => r.metrics.inputTokens + r.metrics.outputTokens)),
    avgCostUsd: Number(avg((r) => r.metrics.costUsd).toFixed(4)),
    silentActivations: ok.reduce((sum, r) => sum + r.result.metrics.silentActivations, 0),
  });
}

const header = ["조합", "런", "fixed성공", "broken성공", "live성공", "판별정확도", "종료인지", "평균스텝", "평균초", "평균토큰", "평균$", "무음활성화", "에러"];
const table = [
  `| ${header.join(" | ")} |`,
  `|${header.map(() => "---").join("|")}|`,
  ...rows.map((row) =>
    `| ${row.preset} | ${row.runs} | ${row.fixedSuccess} | ${row.brokenSuccess} | ${row.liveSuccess} | ${row.measurementAccuracy} | ${row.endStateAgreement} | ${row.avgSteps} | ${row.avgSec} | ${row.avgTokens} | ${row.avgCostUsd} | ${row.silentActivations} | ${row.errors} |`),
].join("\n");

console.log(table);
console.log("\n※ 판별정확도 = fixed 성공 + broken 실패(BLVU 기대와 일치). broken성공이 높을수록 접근성 장벽에 '눈먼' 조합.");
await writeJson(path.join(runDir, "summary.json"), { runDir, rows });
await fs.writeFile(path.join(runDir, "summary.md"), `${table}\n`, "utf8");
console.log(`저장: ${path.join(runDir, "summary.json")} / summary.md`);

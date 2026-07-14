import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";
import { runTask, type RunResult } from "../../lib/blvu_sim/agent";
import { DEFAULT_MODEL, PRESETS, resolvePreset, type ExperimentConfig } from "../../lib/blvu_sim/config";
import { TASKS, getTask, type Variant } from "../../lib/blvu_sim/tasks";
import { parseOptions, writeJson } from "../transitions/cli";

/**
 * BLVU-sim ablation 러너.
 * 사용: bun scripts/blvu/run.ts [--presets baseline,sr-cua,...] [--tasks subscribe,cart,filter]
 *       [--variants fixed,broken] [--repeat 1] [--model gpt-5.4-mini] [--run-id X] [--config P:K:B:V]
 * 결과: .omx/state/blvu-runs/<run-id>/results.jsonl (+ run.json)
 */

const options = parseOptions();
const presetNames = (options.get("presets") ?? Object.keys(PRESETS).join(",")).split(",").map((s) => s.trim()).filter(Boolean);
const taskIds = (options.get("tasks") ?? TASKS.map((t) => t.id).join(",")).split(",").map((s) => s.trim()).filter(Boolean);
const variants = ((options.get("variants") ?? "fixed,broken").split(",").map((s) => s.trim()) as Variant[]);
const repeat = Number(options.get("repeat") ?? "1");
const model = options.get("model") ?? DEFAULT_MODEL;
const runId = options.get("run-id") ?? new Date().toISOString().replace(/[:.]/g, "-");
const headless = options.get("headless") !== "false";
const maxStepsOverride = options.has("max-steps") ? Number(options.get("max-steps")) : undefined;

if (!process.env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY가 필요합니다 (.env.local)");
if (!Number.isInteger(repeat) || repeat < 1) throw new Error("--repeat는 1 이상의 정수");

/** --config "speech:K:B:V" 형태의 커스텀 조합(선택) — 프리셋 외 임의 조합 실험용 */
function parseCustomConfig(spec: string): ExperimentConfig {
  const [perception, ...flags] = spec.split(":");
  if (!["full", "tree", "speech"].includes(perception)) throw new Error(`잘못된 지각채널: ${perception}`);
  return {
    perception: perception as ExperimentConfig["perception"],
    keyboardOnly: flags.includes("K"),
    belief: flags.includes("B"),
    verifier: flags.includes("V"),
  };
}

const configs: { name: string; config: ExperimentConfig }[] = options.has("config")
  ? [{ name: options.get("config")!, config: parseCustomConfig(options.get("config")!) }]
  : presetNames.map((name) => ({ name, config: resolvePreset(name) }));

const runDir = path.resolve(".omx/state/blvu-runs", runId);
await fs.mkdir(runDir, { recursive: true });
const resultFile = path.join(runDir, "results.jsonl");
await fs.writeFile(resultFile, "", "utf8");
await writeJson(path.join(runDir, "run.json"), {
  runId, model, repeat, presets: configs.map((c) => c.name), tasks: taskIds, variants,
  startedAt: new Date().toISOString(),
});

const jobs: { name: string; config: ExperimentConfig; taskId: string; variant: Variant; rep: number }[] = [];
for (const { name, config } of configs)
  for (const taskId of taskIds) {
    // live 과업은 broken/fixed 변형이 없음 — 단일 "live" 변형으로 실행
    const taskVariants: Variant[] = getTask(taskId).kind === "live" ? ["live"] : variants;
    for (const variant of taskVariants)
      for (let rep = 0; rep < repeat; rep++) jobs.push({ name, config, taskId, variant, rep });
  }

console.log(`BLVU-sim 실행: ${configs.length}조합 × ${taskIds.length}과업 × ${variants.length}변형 × ${repeat}회 = ${jobs.length}런 (model=${model})`);

const browser = await chromium.launch({ headless });
let done = 0;
try {
  const concurrency = Number(options.get("concurrency") ?? "3");
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, async () => {
    while (next < jobs.length) {
      const job = jobs[next++];
      let result: RunResult | { error: string };
      try {
        result = await runTask(browser, getTask(job.taskId), job.variant, job.config, { model, maxStepsOverride });
      } catch (error) {
        result = { error: error instanceof Error ? error.message : String(error) };
      }
      const record = { preset: job.name, rep: job.rep, taskId: job.taskId, variant: job.variant, result };
      await fs.appendFile(resultFile, `${JSON.stringify(record)}\n`, "utf8");
      done += 1;
      const summary = "error" in result
        ? `ERROR ${result.error.slice(0, 80)}`
        : `oracle=${result.success ? "성공" : "실패"} 선언=${String(result.claimedSuccess)} steps=${result.metrics.steps} $${result.metrics.costUsd.toFixed(4)}`;
      console.log(`[${done}/${jobs.length}] ${job.name} · ${job.taskId} · ${job.variant} → ${summary}`);
    }
  }));
} finally {
  await browser.close();
}
console.log(`완료: ${runDir}`);

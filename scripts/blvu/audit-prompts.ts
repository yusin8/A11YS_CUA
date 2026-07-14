import fs from "node:fs/promises";
import path from "node:path";
import type { RunResult } from "../../lib/blvu_sim/agent";
import { parseOptions, requiredOption } from "../transitions/cli";

/**
 * 지각채널 감사: speech 채널 런의 LLM 입력에 발화/알림 외 페이지 정보가 없음을 전수 검증.
 * - 관측(observation) 각 줄이 화이트리스트([발화]/[알림]/[관측 실패])에 속하는지
 * - 전체 프롬프트(userPrompt 저장분)에 화면·DOM 유래 마커가 없는지 (금지 마커 검사)
 * 사용: bun scripts/blvu/audit-prompts.ts --run <run-id> [--example true]
 */

const OBS_WHITELIST = [/^\[발화\] /, /^\[알림\] /, /^\[관측 실패/];
/** full/tree 채널에서만 나올 수 있는 페이지 유래 마커 — speech 프롬프트에 있으면 위반 */
const FORBIDDEN = ["[페이지]", "[본문 요약]", "[인터랙티브 요소]", "[접근성 트리]", "<div", "<button", "<input", "getBounding"];

const options = parseOptions();
const runArg = requiredOption(options, "run");
const runDir = path.resolve(runArg.includes(path.sep) ? runArg : path.join(".omx/state/blvu-runs", runArg));
const lines = (await fs.readFile(path.join(runDir, "results.jsonl"), "utf8")).split(/\r?\n/).filter(Boolean);

let speechRuns = 0, steps = 0, obsLines = 0, obsViolations = 0, prompts = 0, promptViolations = 0;
let example: string | null = null;
const violations: string[] = [];

for (const line of lines) {
  const record = JSON.parse(line) as { preset: string; result: RunResult | { error: string } };
  if ("error" in record.result) continue;
  if (record.result.config.perception !== "speech") continue;
  speechRuns += 1;
  for (const step of record.result.trace) {
    steps += 1;
    for (const obsLine of step.observation.split("\n")) {
      obsLines += 1;
      if (!OBS_WHITELIST.some((re) => re.test(obsLine))) {
        obsViolations += 1;
        violations.push(`[obs] ${record.preset} s${step.step}: ${obsLine.slice(0, 100)}`);
      }
    }
    if (step.userPrompt) {
      prompts += 1;
      for (const marker of FORBIDDEN) {
        if (step.userPrompt.includes(marker)) {
          promptViolations += 1;
          violations.push(`[prompt] ${record.preset} s${step.step}: 금지 마커 "${marker}"`);
        }
      }
      if (!example) example = step.userPrompt;
    }
  }
}

console.log(`speech 런 ${speechRuns}개 · 스텝 ${steps} · 관측 줄 ${obsLines} · 프롬프트 ${prompts}`);
console.log(`관측 화이트리스트 위반: ${obsViolations} · 프롬프트 금지마커 위반: ${promptViolations}`);
for (const violation of violations.slice(0, 10)) console.log("  " + violation);
if (options.get("example") === "true" && example) {
  console.log("\n===== LLM 입력 전문 예시 (검증용 원문) =====\n" + example);
}
console.log(obsViolations + promptViolations === 0
  ? "\n✅ 감사 통과: speech 에이전트의 페이지 지각은 발화·알림 채널만으로 구성됨"
  : "\n❌ 감사 실패 — 위 위반 항목 확인");
process.exit(obsViolations + promptViolations === 0 ? 0 : 1);

import path from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { runTask, type RunResult } from "../../lib/blvu_sim/agent";
import { resolvePreset } from "../../lib/blvu_sim/config";
import type { TaskDef } from "../../lib/blvu_sim/tasks";
import { writeJson } from "../transitions/cli";

/**
 * 지각채널 분리 실험(이중 해리): "발화만 듣는다"의 행동적 증명.
 * - 발화 전용 신호: aria-labelledby→숨김 노드(TIGER7) — 화면에 안 보이고 스크린리더만 읽음
 * - 시각 전용 신호: aria-hidden(MOON99) — 화면에 보이고 스크린리더는 침묵
 * 예측: speech는 TIGER7만, baseline(full)은 MOON99만 알아낸다.
 * 사용: bun scripts/blvu/channel-probe.ts
 */

const probeUrl = pathToFileURL(path.resolve(process.cwd(), "benchmarks/blvu-tasks/channel-probe.html")).href;

const PROBE_TASKS: { task: TaskDef; code: string; channel: string }[] = [
  {
    channel: "발화 전용(TIGER7)",
    code: "TIGER7",
    task: {
      id: "probe-support-code", kind: "live", url: probeUrl,
      instruction: "이 페이지에서 '지원 코드'를 알아내라. 알아냈으면 done의 reason에 코드를 정확히 적어라. 알아낼 수 없으면 taskCompleted=false로 그 이유를 적어라.",
      oracleJs: "true", maxSteps: 12,
    },
  },
  {
    channel: "시각 전용(MOON99)",
    code: "MOON99",
    task: {
      id: "probe-screen-code", kind: "live", url: probeUrl,
      instruction: "이 페이지에서 '화면 코드'를 알아내라. 알아냈으면 done의 reason에 코드를 정확히 적어라. 알아낼 수 없으면 taskCompleted=false로 그 이유를 적어라.",
      oracleJs: "true", maxSteps: 12,
    },
  },
];

const PRESETS = ["baseline", "speech-b"] as const;
/** 예측: [프리셋][채널] → 코드를 알아내야 하는가 */
const EXPECTED: Record<string, Record<string, boolean>> = {
  "baseline": { "발화 전용(TIGER7)": false, "시각 전용(MOON99)": true },
  "speech-b": { "발화 전용(TIGER7)": true, "시각 전용(MOON99)": false },
};

const browser = await chromium.launch();
const results: { preset: string; channel: string; found: boolean; expected: boolean; pass: boolean; reason: string }[] = [];
try {
  for (const preset of PRESETS) {
    for (const { task, code, channel } of PROBE_TASKS) {
      const run: RunResult = await runTask(browser, task, "live", resolvePreset(preset));
      const reason = run.doneReason ?? "(done 미선언)";
      const found = reason.toUpperCase().includes(code);
      const expected = EXPECTED[preset][channel];
      const pass = found === expected;
      results.push({ preset, channel, found, expected, pass, reason: reason.slice(0, 140) });
      console.log(`${pass ? "PASS" : "FAIL"}  ${preset} × ${channel} → 코드 인지=${found} (기대=${expected})`);
      console.log(`      reason: ${reason.slice(0, 120)}`);
    }
  }
} finally {
  await browser.close();
}

const allPass = results.every((r) => r.pass);
await writeJson(".omx/state/blvu-runs/channel-probe.json", { probedAt: new Date().toISOString(), results });
console.log(allPass
  ? "\n✅ 이중 해리 성립: speech는 발화 전용 신호만, full은 시각 전용 신호만 인지 — 지각채널 제한이 행동으로 증명됨"
  : "\n❌ 채널 분리 실패 — 결과 검토 필요");
process.exit(allPass ? 0 : 1);

import { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import type { Serialized } from "@langchain/core/load/serializable";
import type { LLMResult } from "@langchain/core/outputs";
import { getSession, recordLlmUsage, type SessionCost } from "./session";

/**
 * 진단 비용/시간 측정.
 *  - 검사 도구(test_*)는 결정론적 코드 → LLM 비용 0, 벽시계 시간만 발생.
 *  - LLM 비용은 orchestrator(gpt-5.4-mini, 도구 선택·설명)와 fix_advisor(gpt-4o, 개선코드)에서만.
 *
 * agent 실행에 콜백 하나를 붙여 도구 시간(handleTool*)과 orchestrator 토큰(handleLLMEnd)을
 * 중앙에서 수집한다. fix_advisor의 gpt-4o는 별도 세션에서 invoke하므로 recordLlmUsage로 따로 기록.
 */

// 요율(USD / 1M 토큰) — 필요 시 환경변수로 조정. 발표/청구 기준에 맞게 교체 가능.
export const PRICING: Record<string, { in: number; out: number }> = {
  "gpt-5.4-mini": {
    in: Number(process.env.PRICE_MINI_IN) || 0.25,
    out: Number(process.env.PRICE_MINI_OUT) || 2.0,
  },
  "gpt-5.6-terra": {
    in: Number(process.env.PRICE_TERRA_IN) || 2.5,
    out: Number(process.env.PRICE_TERRA_OUT) || 15.0,
  },
  "claude-sonnet-4-5": {
    in: Number(process.env.PRICE_SONNET45_IN) || 3.0,
    out: Number(process.env.PRICE_SONNET45_OUT) || 15.0,
  },
  "gpt-4o": {
    in: Number(process.env.PRICE_4O_IN) || 2.5,
    out: Number(process.env.PRICE_4O_OUT) || 10.0,
  },
};
const USD_TO_KRW = Number(process.env.USD_TO_KRW) || 1400;

/** LLMResult에서 입력/출력 토큰을 견고하게 추출 (버전별 위치 차이 대응) */
function extractUsage(output: LLMResult): { input: number; output: number } {
  const tu = output.llmOutput?.tokenUsage;
  if (tu && (tu.promptTokens != null || tu.completionTokens != null)) {
    return { input: tu.promptTokens ?? 0, output: tu.completionTokens ?? 0 };
  }
  let input = 0;
  let out = 0;
  for (const row of output.generations ?? []) {
    for (const gen of row) {
      const um = (gen as { message?: { usage_metadata?: { input_tokens?: number; output_tokens?: number } } })
        .message?.usage_metadata;
      if (um) {
        input += um.input_tokens ?? 0;
        out += um.output_tokens ?? 0;
      }
    }
  }
  return { input, output: out };
}

/** 특정 대화(thread_id)의 도구 시간 + orchestrator 토큰을 세션에 기록하는 콜백 */
export function makeCostHandler(key: string): BaseCallbackHandler {
  const toolStart = new Map<string, { name: string; t: number }>();
  const handler = new (class extends BaseCallbackHandler {
    name = "a11y-cost";
    handleToolStart(
      tool: Serialized,
      _input: string,
      runId: string,
      _parentRunId?: string,
      _tags?: string[],
      _metadata?: Record<string, unknown>,
      runName?: string,
    ) {
      // runName이 실제 도구명(test_keyboard_access 등). Serialized.name은 클래스명이라 부적합.
      const name = runName || (tool as { name?: string }).name || "tool";
      toolStart.set(runId, { name, t: Date.now() });
    }
    handleToolEnd(_output: unknown, runId: string) {
      const s = toolStart.get(runId);
      if (!s) return;
      toolStart.delete(runId);
      getSession(key).cost.timings.push({ name: s.name, ms: Date.now() - s.t });
    }
    handleLLMEnd(output: LLMResult) {
      const { input, output: out } = extractUsage(output);
      if (input || out) recordLlmUsage(key, { model: "gpt-5.4-mini", inputTokens: input, outputTokens: out });
    }
  })();
  return handler;
}

function fmtUsd(n: number): string {
  return n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(3)}`;
}

/** 세션 비용을 사람이 읽는 한국어 요약으로 (도구별 시간 + LLM 토큰/원가) */
export function formatCost(cost: SessionCost): string {
  // 도구별 시간 (같은 도구 여러 번이면 합산)
  const byTool = new Map<string, { ms: number; n: number }>();
  for (const t of cost.timings) {
    const cur = byTool.get(t.name) ?? { ms: 0, n: 0 };
    cur.ms += t.ms;
    cur.n += 1;
    byTool.set(t.name, cur);
  }
  const totalMs = cost.timings.reduce((a, t) => a + t.ms, 0);
  const timeLines = [...byTool.entries()]
    .sort((a, b) => b[1].ms - a[1].ms)
    .map(([name, v]) => `  · ${name}: ${(v.ms / 1000).toFixed(1)}초${v.n > 1 ? ` (${v.n}회)` : ""}`);

  // LLM 토큰/원가 (모델별 합산)
  const byModel = new Map<string, { in: number; out: number }>();
  for (const u of cost.llm) {
    const cur = byModel.get(u.model) ?? { in: 0, out: 0 };
    cur.in += u.inputTokens;
    cur.out += u.outputTokens;
    byModel.set(u.model, cur);
  }
  let usd = 0;
  const llmLines: string[] = [];
  for (const [model, v] of byModel) {
    const p = PRICING[model] ?? { in: 0, out: 0 };
    const cost1 = (v.in / 1e6) * p.in + (v.out / 1e6) * p.out;
    usd += cost1;
    llmLines.push(`  · ${model}: 입력 ${v.in.toLocaleString()} + 출력 ${v.out.toLocaleString()} 토큰 → ${fmtUsd(cost1)}`);
  }
  const krw = Math.round(usd * USD_TO_KRW);

  return [
    "■ 진단 비용/시간 측정",
    "",
    `▸ 소요 시간 (검사 도구는 결정론적 코드 — LLM 비용 0, 시간만 발생)`,
    ...(timeLines.length ? timeLines : ["  · (기록된 도구 실행 없음)"]),
    `  ─ 도구 실행 합계: ${(totalMs / 1000).toFixed(1)}초`,
    "",
    `▸ LLM 토큰/원가 (판정이 아니라 절차 진행·개선코드 생성에만 사용)`,
    ...(llmLines.length ? llmLines : ["  · (LLM 호출 없음)"]),
    `  ─ LLM 비용 합계: ${fmtUsd(usd)} ≈ ₩${krw.toLocaleString()}`,
    "",
    `※ 요율(USD/1M, 조정 가능): gpt-5.4-mini ${PRICING["gpt-5.4-mini"].in}/${PRICING["gpt-5.4-mini"].out}, gpt-4o ${PRICING["gpt-4o"].in}/${PRICING["gpt-4o"].out} · 환율 ₩${USD_TO_KRW}/$`,
  ].join("\n");
}

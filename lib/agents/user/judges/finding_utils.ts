import type { CheckFinding, InteractiveElement, AgentLog } from "../types";

/** 요소 기반 판정 결과 생성 */
export function makeFinding(
  subCheckId: string,
  verdict: CheckFinding["verdict"],
  el: InteractiveElement,
  description: string,
  reasoning: string
): CheckFinding {
  return {
    subCheckId,
    verdict,
    elementIndex: el.index,
    elementTag: el.tag,
    elementName: el.name,
    elementOuterHTML: el.outerHTML,
    xpath: el.xpath,
    description,
    reasoning,
  };
}

/** 검사 대상 요소가 하나도 없을 때의 "해당 없음(N/A)" 결과 */
export function naFinding(subCheckId: string, reasoning: string): CheckFinding {
  return {
    subCheckId,
    verdict: "na",
    elementIndex: -1,
    elementTag: "",
    elementName: "",
    elementOuterHTML: "",
    xpath: "",
    description: "검사 대상 요소 없음 — 이 페이지에서는 해당 없음",
    reasoning,
  };
}

export interface SubResult {
  findings: CheckFinding[];
  pass: number;
  fail: number;
  advisory: number;
  na: number;
  target: number;
}

export function tally(findings: CheckFinding[], target: number): SubResult {
  return {
    findings,
    pass: findings.filter((f) => f.verdict === "pass").length,
    fail: findings.filter((f) => f.verdict === "fail").length,
    advisory: findings.filter((f) => f.verdict === "advisory").length,
    na: findings.filter((f) => f.verdict === "na").length,
    target,
  };
}

export function agentLog(
  agent: string,
  summary: string,
  status: AgentLog["status"] = "completed"
): AgentLog {
  return { agent, status, summary, timestamp: new Date().toISOString() };
}

/** 세부 검사 결과를 사람이 읽는 로그 한 줄로 변환 */
export function subLog(agent: string, id: string, what: string, r: SubResult): AgentLog {
  const summary =
    r.target === 0
      ? `${id} ${what} — 대상 요소 없음 (해당 없음/N/A)`
      : `${id} ${what} — 대상 ${r.target}개 검사 → 통과 ${r.pass} · 실패 ${r.fail} · 권고 ${r.advisory}`;
  return agentLog(agent, summary);
}

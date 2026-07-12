import type { InteractiveElement } from "../types";
import type { FocusIndicatorResult } from "../crawler/focus_indicator";
import { makeFinding, naFinding, tally, type SubResult } from "./finding_utils";

/**
 * 검사4 판정: 실측 포커스 표시기 결과(focusIndicatorResults)를 스펙 기준 finding으로 변환.
 *  검사4-① — 구분 방식 8종 중 어느 것도 감지되지 않음(표시기 없음) → Fail
 *  검사4-② — 감지는 됐으나 변별 기준(명도 대비 3:1·형태 차이·클리핑·면적) 미충족 → Fail
 */
export function judgeIndicators(
  elements: InteractiveElement[],
  results: FocusIndicatorResult[]
): SubResult {
  if (results.length === 0) {
    return tally([naFinding("검사4-①", "Tab 순회로 도달한 순차 초점 요소가 없어 측정 결과 없음")], 0);
  }
  const byXpath = new Map(elements.map((e) => [e.xpath, e]));
  const phantom = (xpath: string): InteractiveElement =>
    ({ ...(elements[0] ?? {}), index: -1, tag: "", name: "", outerHTML: "", xpath }) as InteractiveElement;

  const findings = results.map((r) => {
    const el = byXpath.get(r.xpath) ?? phantom(r.xpath);
    if (!r.focused) {
      return makeFinding("검사4-①", "advisory", el,
        "이번 순회에서 초점 도달 실패 — 측정 보류",
        "표시기 측정용 Tab 순회에서 초점이 이 요소에 도달하지 않아 판정 보류 (접근성 자체는 검사2에서 판정)");
    }
    if (r.verdict === "fail" && r.methods.length === 0) {
      return makeFinding("검사4-①", "fail", el,
        "초점 표시기 없음 — 초점 전/후 시각 변화 미감지",
        r.detail + " (스펙 ① Fail: 구분 방식 8종 중 어느 것도 해당 없음)");
    }
    if (r.verdict === "pass") {
      return makeFinding("검사4-②", "pass", el,
        `포커스 표시기 확인 — ${r.methodLabels.join(", ")}`, r.detail);
    }
    if (r.verdict === "fail") {
      return makeFinding("검사4-②", "fail", el,
        `표시기는 있으나 변별 기준 미충족 (감지 방식: ${r.methodLabels.join(", ")})`, r.detail);
    }
    return makeFinding("검사4-②", "advisory", el, "표시기 판정 보류", r.detail);
  });

  return tally(findings, results.length);
}

import type { InteractiveElement, CheckFinding } from "../types";
import type { KeyboardNavResult } from "../crawler/keyboard_nav";
import type { FocusEscapeResult } from "../crawler/focus_escape";
import { getCheck2Params } from "../rules/keyboard_rules";
import { makeFinding, naFinding, tally, type SubResult } from "./finding_utils";

/** 검사2 대상 선별: 키보드로 조작 가능한 요소 (확정 신호 기준) − 제외.
 *  네이티브 대화형 목록(스펙 — details/label 제외, area-href는 이미지맵 초점 수신 단위)은
 *  rules/data/check2-params.json 에서 호출 시점 로드(mtime 캐시 → JSON 편집이 재시작 없이 반영).
 *  ⚠️ dom_analyzer.ts 문자열 내 nativeKindOf 반환값과 이중 관리 — 한쪽 수정 시 동기화(RULES.md 6장). */
export function selectCheck2Targets(elements: InteractiveElement[]): InteractiveElement[] {
  const SPEC2_NATIVE = new Set(getCheck2Params().nativeInteractiveKinds);
  return elements.filter(
    (el) =>
      !el.excluded &&
      ((el.nativeKind !== null && SPEC2_NATIVE.has(el.nativeKind)) || el.hasInlineKeyHandler)
  );
}

/**
 * 검사2-① 키보드로 조작할 수 있는 요소에 키보드로 접근할 수 있음.
 * 실제 Tab 전체 순회 기록에서 document.activeElement === element 관측 여부로 판정.
 */
export function judgeAccess(
  targets: InteractiveElement[],
  nav: KeyboardNavResult | undefined
): SubResult {
  if (targets.length === 0) {
    return tally([naFinding("검사2-①", "키보드로 조작 가능한 (제외 아닌) 요소가 없음")], 0);
  }
  const orderOf = new Map<string, number>((nav?.tabStops ?? []).map((t) => [t.xpath, t.order]));
  // 순회가 완료되지 못한 경우(cap: 한도 도달 / stuck: 건너뛰기 불가 고착)
  // 미도달 요소는 "실패"가 아니라 "확인 보류" — 스펙의 Fail 조건은
  // "전체 순회를 완료할 때까지 미관측"이므로, 순회 미완료 상태로 실패 판정하면 오탐이 된다.
  const incomplete = nav?.stopReason === "cap" || nav?.stopReason === "stuck";
  // 이미지맵: 초점은 img가 아니라 소속 <area>가 받는다 → 도달한 area의 map 이름 집합
  const reachedMaps = new Set(
    targets
      .filter((el) => el.nativeKind === "area-href" && el.usemapName && orderOf.has(el.xpath))
      .map((el) => el.usemapName as string)
  );

  const findings: CheckFinding[] = [];
  for (const el of targets) {
    const order = orderOf.get(el.xpath);
    const viaArea =
      el.nativeKind === "img-usemap" && el.usemapName !== null && reachedMaps.has(el.usemapName);
    if (order !== undefined) {
      findings.push(makeFinding("검사2-①", "pass", el,
        `Tab 순회 ${order}번째에서 초점 도달 관측`,
        "실제 Tab 순회 시퀀스에서 document.activeElement === element 관측 (스펙 코드 Pass)"));
    } else if (viaArea) {
      findings.push(makeFinding("검사2-①", "pass", el,
        "이미지맵의 <area>로 초점 도달 관측",
        `img[usemap]은 초점을 직접 받지 않고 소속 <area>가 받는다 — usemap "${el.usemapName}"의 area가 실제 Tab 순회에서 관측됨 (스펙 코드 Pass)`));
    } else if (el.nativeKind === "img-usemap") {
      findings.push(makeFinding("검사2-①", "fail", el,
        "이미지맵의 어느 <area>에도 초점이 도달하지 않음",
        `img[usemap]의 초점 수신 단위인 <area> 중 usemap "${el.usemapName ?? "?"}" 소속이 전체 Tab 순회에서 하나도 관측되지 않음 (스펙 코드 Fail)`));
    } else if (incomplete) {
      findings.push(makeFinding("검사2-①", "advisory", el,
        "Tab 순회가 완료되지 못해 접근 여부 확인 보류",
        `순회가 ${nav?.stopReason === "cap" ? `한도(${nav?.totalTabs}회)에서` : "포커스 고착으로"} 중단됨 — 이 요소의 도달 여부는 판정 불가 (수동 확인 필요)`));
    } else if (el.tabindexAttr === "-1") {
      findings.push(makeFinding("검사2-①", "fail", el,
        "tabindex=-1로 초점 순회에서 명시적으로 제거됨",
        "전체 순회 완료까지 초점 미관측 + tabindex='-1' — 동일 기능 대체 수단 존재 여부는 추론 확인 필요 (스펙 코드 Fail)"));
    } else {
      findings.push(makeFinding("검사2-①", "fail", el,
        "전체 Tab 순회를 완료할 때까지 초점이 도달하지 않음",
        "실제 Tab 순회에서 document.activeElement === element 미관측 (스펙 코드 Fail)"));
    }
  }
  return tally(findings, targets.length);
}

/**
 * 검사2-② 접근한 요소에서 키보드로 이탈할 수 있음.
 * ①을 Pass한 요소에 대해서만 판정한다 (스펙 검사 절차 4).
 *  - 명시 이탈 테스트 결과(트랩 신호/고착 요소)가 있으면 그 실측 판정 사용
 *  - iframe/embed 중첩 컨텍스트 → Advisory (스펙)
 *  - 그 외: Tab 순회가 해당 요소를 지나 다음 요소로 진행됨 = Tab 이탈 관측 → Pass
 */
export function judgeEscape(
  accessPassed: InteractiveElement[],
  nav: KeyboardNavResult | undefined,
  escapeResults: FocusEscapeResult[]
): SubResult {
  if (accessPassed.length === 0) {
    return tally([naFinding("검사2-②", "①(접근)을 통과한 요소가 없어 이탈 판정 대상 없음")], 0);
  }
  const explicit = new Map(escapeResults.map((r) => [r.elementXpath, r]));
  const stops = nav?.tabStops ?? [];
  const lastOrder = stops.length > 0 ? stops[stops.length - 1].order : 0;
  const orderOf = new Map<string, number>(stops.map((t) => [t.xpath, t.order]));

  const findings: CheckFinding[] = [];
  for (const el of accessPassed) {
    const ex = explicit.get(el.xpath);
    if (ex) {
      const desc =
        ex.verdict === "pass" ? `키보드로 이탈 가능 (${ex.escapeVia === "shift-tab" ? "Shift+Tab" : "Tab"} 실측)`
        : ex.verdict === "fail" ? "키보드로 이탈 불가 — 키보드 트랩"
        : "이탈 판정 보류";
      findings.push(makeFinding("검사2-②", ex.verdict, el, desc, ex.reasoning));
      continue;
    }
    if (el.isNestedContext) {
      findings.push(makeFinding("검사2-②", "advisory", el,
        "중첩 브라우징 컨텍스트(iframe/embed) — 복귀 자동 판정 어려움",
        "내부 순회 후 부모 문서로의 초점 복귀는 자동 판정이 어려워 Advisory로 분류 (스펙)"));
      continue;
    }
    const order = orderOf.get(el.xpath);
    if (order !== undefined && (order < lastOrder || nav?.stopReason === "cycle" || nav?.stopReason === "escaped")) {
      findings.push(makeFinding("검사2-②", "pass", el,
        "Tab 입력으로 다른 요소로 초점 이동 관측",
        "실제 Tab 순회에서 이 요소를 지나 다음 요소로 진행됨 (스펙 코드 Pass)"));
    } else {
      findings.push(makeFinding("검사2-②", "advisory", el,
        "이탈 여부 확인 불가 — 순회가 이 요소 이후 중단됨",
        "순회 한도/중단으로 Tab 이탈을 관측하지 못해 판정 보류"));
    }
  }
  return tally(findings, accessPassed.length);
}


import type { InteractiveElement, CheckFinding } from "../types";
import type { ActivationResult } from "../crawler/activation_test";
import { makeFinding, naFinding, tally, type SubResult } from "./finding_utils";

/** 요소의 마우스 상호작용 유형 (스펙의 유형별 키 매핑 결정) */
function mouseKind(el: InteractiveElement): "scroll" | "drag" | "hover" | "click" {
  if (el.hasMouseScroll) return "scroll";
  if (el.hasMouseDrag && !el.hasMouseClick) return "drag";
  if (el.hasMouseHover && !el.hasMouseClick && !el.isNativeInteractive) return "hover";
  return "click";
}

/**
 * 검사1-① 마우스 동작을 키보드 조작으로 실행할 수 있음.
 *
 * 스펙(작성 중) 코드 기준 + 실측 결합:
 *  Pass — 유형별 대응 키 핸들러가 자체/선조에 존재(코드) 또는 실제 키 입력으로 동작 확인(실측)
 *  Fail — 네이티브 대화형의 키 핸들러가 preventDefault/return false로 기본 동작 차단
 *       — 대응 키 핸들러 없음/부적절(실측 무반응 포함)
 *       — :hover 시각 변화가 :focus에 미반영 (실측 비교)
 *  Advisory — 네이티브 대화형 role=none/presentation · 커스텀 UI role 미지정 (잠재 이슈)
 */
export function checkSub1(elements: InteractiveElement[], activations?: ActivationResult[]): SubResult {
  // 검사 대상: 기능이 있는 요소 = 네이티브 대화형 + 마우스 이벤트 커스텀 UI (보이는 것, 제외 아님)
  const applicable = elements.filter(
    (el) => !el.isHidden && !el.excluded && (
      el.nativeKind !== null ||
      el.hasMouseClick || el.hasMouseHover || el.hasMouseScroll || el.hasMouseDrag
    )
  );
  if (applicable.length === 0) {
    return tally([naFinding("검사1-①", "기능이 있는 (보이는) 요소가 없음")], 0);
  }

  const actOf = new Map<string, ActivationResult>((activations ?? []).map((a) => [a.xpath, a]));
  const findings: CheckFinding[] = [];

  for (const el of applicable) {
    const a = actOf.get(el.xpath);
    const kind = mouseKind(el);

    // 코드 신호: 유형별 대응 키 핸들러 (자체/선조)
    const codePass =
      kind === "click" ? el.keyEnterSpaceSelfOrAncestor
      : kind === "scroll" || kind === "drag" ? el.keyArrowsSelfOrAncestor
      : el.keyEnterSpaceSelfOrAncestor; // hover: Enter/Space 대응도 인정 (Tab 접근은 실측으로)

    // 실측 신호: 실제 키 입력으로 동작 확인
    let measuredPass = false;
    let measuredLabel = "";
    if (a) {
      if (kind === "scroll") { measuredPass = a.scrolledByKey; measuredLabel = "위/아래 방향키로 실제 스크롤 확인"; }
      else if (kind === "hover") { measuredPass = a.focusable; measuredLabel = "Tab으로 실제 포커스 진입 확인"; }
      else { measuredPass = a.activated; measuredLabel = `${a.via === "space" ? "Space" : "Enter"}로 실제 활성화 확인`; }
    }

    // ── 판정 (Fail 우선 — 판정 원칙: Pass이면서 Fail이 아님) ──
    if (el.keyPreventsDefault) {
      findings.push(makeFinding("검사1-①", "fail", el,
        "네이티브 대화형 요소의 키보드 기본 동작이 차단됨",
        "키 이벤트 핸들러에 preventDefault/return false 사용 — 표준 키보드 조작(Enter/Space 등)이 무력화됨"));
    } else if (a?.hoverNotMirroredByFocus) {
      findings.push(makeFinding("검사1-①", "fail", el,
        ":hover 시각 변화가 :focus에는 미반영",
        "마우스 호버 시 보이던 시각 상태가 키보드 포커스에서는 나타나지 않음 (실측 비교) — 스펙 Fail 조건"));
    } else {
      // 네이티브 대화형 요소는 표준 키보드 동작(Enter/Space/방향키)이 브라우저에 내장 —
      // 별도 키 핸들러가 없어도 조작 가능(코드 Pass). 실측이 없을 때 "핸들러 없음"으로
      // 실패 처리하면 a/button/area/iframe 등 정상 요소가 대량 오탐된다.
      const nativeDefault = !a && el.nativeKind !== null && el.nativeKind !== "label";
      if (measuredPass || codePass || nativeDefault) {
        // Advisory 조건 확인 (Fail 아님 + 잠재 이슈)
        if (el.roleNonePresentation && el.nativeKind !== null) {
          findings.push(makeFinding("검사1-①", "advisory", el,
            "네이티브 대화형 요소의 역할이 제거됨 (role=none/presentation)",
            "조작은 가능하나 보조기술이 대화형 요소로 인식하지 못할 수 있음 — 스펙 Advisory"));
        } else if (el.nativeKind === null && !el.hasRoleAttr) {
          findings.push(makeFinding("검사1-①", "advisory", el,
            "커스텀 UI에 role 미지정",
            `키보드 조작 신호는 있으나(${measuredPass ? measuredLabel : "대응 키 핸들러 존재"}) role이 없어 보조기술이 위젯으로 인식 불가 — 스펙 Advisory`));
        } else {
          const basis = measuredPass ? measuredLabel
            : codePass ? "자체/선조에 대응 키 핸들러 존재"
            : "네이티브 대화형 요소 — 표준 키보드 동작 내장";
          findings.push(makeFinding("검사1-①", "pass", el,
            `키보드로 조작 가능 (${basis})`,
            `마우스 ${kind === "scroll" ? "스크롤" : kind === "drag" ? "드래그" : kind === "hover" ? "호버" : "클릭"} 기능의 키보드 대응 확인${measuredPass ? " (실측)" : " (코드)"}`));
        }
      } else if (!a) {
        findings.push(makeFinding("검사1-①", "advisory", el,
          "판정 보류 — 실측 미수행",
          "활성화 테스트 대상 한도 초과 등으로 측정하지 못했고, 코드상 대응 키 핸들러도 확인되지 않음"));
      } else {
        findings.push(makeFinding("검사1-①", "fail", el,
          `마우스 ${kind === "click" ? "클릭" : kind} 동작에 상응하는 키보드 조작 불가`,
          `자체/선조에 대응 키 핸들러 없음 · 실제 키 입력에도 무반응${a.focusable ? "" : " (포커스 자체 불가)"} — 키보드 사용자는 이 기능을 사용할 수 없음`));
      }
    }
  }
  return tally(findings, applicable.length);
}


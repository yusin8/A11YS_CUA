export type DiagnosisScope = "full" | "partial";
export type ServiceType = "generic" | "news" | "finance" | "public_service" | "commerce";
export type CheckVerdict = "pass" | "fail" | "advisory" | "na";

export interface AgentLog {
  agent: string;
  status: "started" | "completed" | "skipped";
  summary: string;
  timestamp: string;
}

export interface InteractiveElement {
  index: number;
  tag: string;
  role: string;
  name: string;
  tabIndex: number;
  hasOnclick: boolean;
  hasOnkeydown: boolean;
  hasOnkeyup: boolean;
  hasOnkeypress: boolean;
  ariaExpanded: string | null;
  ariaChecked: string | null;
  ariaDisabled: string | null;
  ariaModal: string | null;
  isHidden: boolean;            // display:none 또는 visibility:hidden
  isNativeInteractive: boolean; // button, a, input, select, textarea
  hoverStyleDiffersFromFocus: boolean;
  hasEscapeHandler: boolean;    // onkeydown에서 Escape 키 처리 여부
  hasTabInterceptHandler: boolean; // onkeydown에서 Tab 키를 가로채는지 (포커스 트랩 신호)
  // ── 검사1 세부 판정용 (마우스 이벤트 유형 분류) ──
  hasMouseClick: boolean;   // click/dblclick/mousedown/mouseup/pointerdown/pointerup
  hasMouseHover: boolean;   // mouseenter/mouseover
  hasMouseScroll: boolean;  // scroll/wheel
  hasMouseDrag: boolean;    // dragstart/drag/dragend/dragover/drop/dragleave
  hasKeyTimingDelay: boolean; // (참고용) 키 핸들러에 setTimeout/setInterval 존재 — 현행 스펙 판정에는 미사용
  hasRoleAttr: boolean;     // role 속성이 명시되어 있는지 (역할 미명시 판정용)
  roleNonePresentation: boolean; // role="none" || role="presentation"

  // ── 검사 대상 요소 선별 (스펙 문서 기준) ──
  /** HTML 표준 대화형 콘텐츠 분류: a-href/audio-controls/button/details/summary/embed/iframe/
   *  img-usemap/img-controls/input/label/select/textarea/video-controls/contenteditable, 아니면 null */
  nativeKind: string | null;
  excluded: boolean;           // 스펙 공통 제외 (disabled/hidden input/href없는 a/inert/미렌더링)
  exclusionReason: string;     // 제외 사유
  isNestedContext: boolean;    // iframe/embed (검사2-② Advisory 대상)
  tabindexAttr: string | null; // getAttribute('tabindex') 원본 값
  /** 이미지맵 연결명: img[usemap]은 usemap 값(#제거), area는 소속 <map>의 name. 그 외 null.
   *  img[usemap]은 초점을 직접 받지 않고 소속 area가 받으므로, 접근 판정은 area 도달로 한다. */
  usemapName: string | null;

  // ── 키보드 핸들러 신호 (검사1/검사2) ──
  hasInlineKeyHandler: boolean;   // onclick/onkeydown/onkeyup/onkeypress 인라인·프로퍼티 (확정 신호)
  hasListenerKey: boolean;        // addEventListener로 등록된 키 리스너 (보조 신호)
  hasListenerClick: boolean;      // addEventListener로 등록된 클릭 리스너 (보조 신호)
  keyPreventsDefault: boolean;    // 네이티브 대화형 + 키 핸들러에 preventDefault/return false
  keyEnterSpaceSelfOrAncestor: boolean; // 자체/선조 키 핸들러가 Enter/Space 처리 (소스 휴리스틱)
  keyArrowsSelfOrAncestor: boolean;     // 자체/선조 키 핸들러가 방향키 처리 (소스 휴리스틱)

  outerHTML: string;
  xpath: string;
}

export interface RuleDef {
  id: string;          // "검사1-①"
  title: string;       // 검사 항목 제목
  reference: string;   // 근거 표준 (KWCAG 등)
  target: string;      // 검사 대상 모집단 설명
  criterion: string;   // 통과/실패 판정 기준 요약
  note?: string;       // 참고 문구 (예: 세부 기준 작성 중)
}

export interface FixAdvice {
  errorType: string;     // 간단 분류 (예: "키보드 조작 불가")
  problem: string;       // 무엇이 왜 문제인지 (개발자 친화 설명)
  solution: string;      // 어떻게 고치는지
  improvedCode: string;  // 수정된 코드 예시
  reference: string;     // 표준 근거 (KWCAG 등)
}

export interface CheckFinding {
  subCheckId: string;
  verdict: CheckVerdict;
  elementIndex: number;
  elementTag: string;
  elementName: string;
  elementOuterHTML: string;
  xpath: string;
  description: string;
  reasoning: string;
  screenshotPath?: string;
  fix?: FixAdvice;   // 실패 항목에 대한 수정 가이드 (개발자용)
}

export interface Scenario {
  id: number;
  title: string;
  steps: string[];
}

export interface NavigationStep {
  stepNo: number;
  action: string;
  elementTag: string;
  elementRole: string;
  elementName: string;
  ariaState: string;
  urlBefore: string;
  urlAfter: string;
  urlChanged: boolean;
}

export interface ScreenReaderOutput {
  elementIndex: number;
  announced: string;
  hasAccessibleName: boolean;
  issue: string | null;
}

export interface Report {
  meta: {
    url: string;
    diagnosis_scope: DiagnosisScope;
    service_type: ServiceType;
    generated_at: string;
  };
  applied_rules: RuleDef[];
  criterion_findings: CheckFinding[];
  diagnosis_scenarios: Scenario[];
  navigation_path: NavigationStep[];
  screen_reader_simulation: ScreenReaderOutput[];
  agent_logs: AgentLog[];
  accessibility_status: {
    passed: string[];
    failed: CheckFinding[];
    advisory: string[];
    na: string[];
  };
  summary: {
    total_elements_checked: number;
    passed_count: number;
    failed_count: number;
    advisory_count: number;
    na_count: number;
  };
}

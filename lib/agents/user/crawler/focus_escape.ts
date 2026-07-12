import type { Page } from "playwright";
import type { InteractiveElement } from "../types";

export interface FocusEscapeResult {
  elementXpath: string;
  canEscape: boolean;                       // 어떤 키로든 컨테이너 밖 이탈 가능 여부
  escapeVia: "tab" | "shift-tab" | "esc" | null; // 이탈에 성공한 키
  isAriaModal: boolean;
  hasEscapeHandler: boolean;
  verdict: "pass" | "fail" | "advisory";
  reasoning: string;
}

/**
 * 검사2-② 명시 이탈 테스트 대상 선별: 포커스 트랩 신호가 있는 요소.
 * (그 외 도달 요소의 이탈은 Tab 순회 기록에서 파생 판정 — rule2_agent)
 */
export function isFocusEscapeTarget(el: InteractiveElement): boolean {
  return (
    el.hasOnkeyup ||
    el.hasOnkeypress ||
    el.ariaModal === "true" ||
    el.hasTabInterceptHandler
  );
}

/** 현재 포커스가 컨테이너(xpath)의 서브트리 안에 있는지 확인 */
async function isFocusInsideContainer(page: Page, containerXpath: string): Promise<boolean> {
  const js = `(function(){
    var xp = ${JSON.stringify(containerXpath)};
    var c = document.evaluate(xp, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
    var a = document.activeElement;
    if (!c || !a || a === document.body || a === document.documentElement) return false;
    return c === a || c.contains(a);
  })()`;
  return page.evaluate(js) as Promise<boolean>;
}

/** 트랩 테스트 시작점으로 포커스를 컨테이너 안에 위치시킨다. */
async function focusInsideStart(page: Page, xpath: string): Promise<boolean> {
  const container = page.locator(`xpath=${xpath}`).first();
  const focusable = container.locator("a[href],button,input,select,textarea,[tabindex]");
  try {
    if ((await focusable.count()) > 0) {
      await focusable.first().focus({ timeout: 2000 });
      return true;
    }
  } catch {
    /* fall through */
  }
  try {
    await container.focus({ timeout: 2000 });
    return true;
  } catch {
    return false;
  }
}

/** 지정 키를 여러 번 눌러 컨테이너 밖 이탈에 성공하는지 시도 */
async function tryKeyEscape(
  page: Page,
  xpath: string,
  key: string,
  presses: number
): Promise<boolean> {
  for (let i = 0; i < presses; i++) {
    await page.keyboard.press(key);
    if (!(await isFocusInsideContainer(page, xpath))) return true;
  }
  return false;
}

/**
 * 검사2-② "접근한 후 키보드로 이탈할 수 있음" — 스펙 판정.
 *
 * 요소에 초점을 둔 상태에서 Tab → Shift+Tab → Esc 순으로 실제 입력해
 * 포커스가 요소(동일 컴포넌트 서브트리 포함) 밖으로 나가는지 관찰한다.
 *   Pass     — Tab 또는 Shift+Tab으로 다른 요소로 이동 (스펙 코드 Pass)
 *   Advisory — Tab/Shift+Tab은 불가하나 Esc 등 다른 키로 이탈 가능
 *              (스펙상 화면 안내 존재 여부는 추론 필요 → 자동 판정 보류)
 *   Fail     — Tab, Shift+Tab, Esc 모두 입력해도 서브트리에 고정
 */
export async function testFocusEscape(
  page: Page,
  element: InteractiveElement
): Promise<FocusEscapeResult> {
  const isAriaModal = element.ariaModal === "true";
  const hasEscapeHandler = element.hasEscapeHandler;

  let escapeVia: FocusEscapeResult["escapeVia"] = null;
  let testable = false;

  try {
    if (await focusInsideStart(page, element.xpath)) {
      testable = true;
      if (await tryKeyEscape(page, element.xpath, "Tab", 10)) escapeVia = "tab";
      else if (await tryKeyEscape(page, element.xpath, "Shift+Tab", 10)) escapeVia = "shift-tab";
      else if (await tryKeyEscape(page, element.xpath, "Escape", 2)) escapeVia = "esc";
    }
  } catch {
    testable = false;
  }

  let verdict: FocusEscapeResult["verdict"];
  let reasoning: string;

  if (!testable) {
    verdict = "advisory";
    reasoning = "포커스 이탈 테스트 불가 — 요소에 포커스를 둘 수 없음";
  } else if (escapeVia === "tab" || escapeVia === "shift-tab") {
    verdict = "pass";
    reasoning = `${escapeVia === "tab" ? "Tab" : "Shift+Tab"} 입력으로 다른 요소로 이동 확인 (실측)`;
  } else if (escapeVia === "esc") {
    verdict = "advisory";
    reasoning =
      "Tab/Shift+Tab으로는 이탈 불가, Esc로는 이탈 가능 — 스펙상 이탈 방법의 화면 안내 여부 확인 필요(추론)";
  } else if (isAriaModal && hasEscapeHandler) {
    verdict = "advisory";
    reasoning = "의도된 모달로 보이나 실측에서 Tab/Shift+Tab/Esc 이탈 미확인 — 수동 확인 필요";
  } else {
    verdict = "fail";
    reasoning = "Tab, Shift+Tab, Esc를 모두 입력해도 포커스가 동일 컴포넌트 내부에 고정 — 키보드 트랩";
  }

  return {
    elementXpath: element.xpath,
    canEscape: escapeVia !== null,
    escapeVia,
    isAriaModal,
    hasEscapeHandler,
    verdict,
    reasoning,
  };
}

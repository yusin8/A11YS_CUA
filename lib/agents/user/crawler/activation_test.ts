import type { Page } from "playwright";
import type { InteractiveElement } from "../types";

export interface ActivationResult {
  xpath: string;
  focusable: boolean;            // 프로그램적으로 포커스가 들어갔는지
  activated: boolean;            // Enter/Space로 실제 활성화(click) 발생 여부
  via: "enter" | "space" | null; // 어떤 키로 활성화됐는지
  scrolledByKey: boolean;        // (스크롤 유형) 위/아래 방향키로 스크롤 발생 여부
  hoverNotMirroredByFocus: boolean; // :hover로 시각 변화가 있으나 :focus로는 변화 없음(실측)
}

const MAX_ELEMENTS = 150; // 과도한 페이지 대비 상한

/**
 * 검사1-① 활성화 테스트 대상: 마우스로 조작 가능한 기능 요소.
 * (네이티브 대화형 + onclick + 의미론적 role) ∧ 보이는 요소
 */
function isActivationTarget(el: InteractiveElement): boolean {
  if (el.isHidden) return false;
  const roleInteractive = ["button", "link", "menuitem", "option", "tab", "checkbox", "radio"].includes(el.role);
  return (
    el.isNativeInteractive || roleInteractive ||
    el.hasMouseClick || el.hasMouseHover || el.hasMouseScroll || el.hasMouseDrag
  );
}

/** 시각 피드백 관련 계산 스타일 스냅샷 (hover vs focus 비교용) */
async function styleSnapshot(page: Page, xpath: string): Promise<string> {
  const js = `(function(){
    var xp = ${JSON.stringify(xpath)};
    var c = document.evaluate(xp, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
    if (!c) return "";
    var s = getComputedStyle(c);
    return [s.outlineStyle, s.outlineColor, s.outlineWidth, s.backgroundColor, s.color, s.borderColor, s.textDecorationLine, s.boxShadow].join("|");
  })()`;
  return String(await page.evaluate(js));
}

/** 요소 스크롤 위치 + 윈도우 스크롤 위치 합 (방향키 스크롤 측정용) */
async function scrollMetric(page: Page, xpath: string): Promise<number> {
  const js = `(function(){
    var xp = ${JSON.stringify(xpath)};
    var c = document.evaluate(xp, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
    return (c ? c.scrollTop : 0) + window.scrollY;
  })()`;
  return Number(await page.evaluate(js));
}

/**
 * 캡처 단계에서 click/submit을 가로채 부작용(페이지 이동·폼 제출·사이트 핸들러)을
 * 차단하면서 "활성화가 발생했다"는 사실만 기록하는 리스너를 설치한다.
 *
 * capture 단계 document 리스너가 target 핸들러보다 먼저 실행되고
 * stopImmediatePropagation으로 사이트 onclick 실행 자체를 막으므로 안전하다.
 */
async function installCapture(page: Page): Promise<void> {
  await page.evaluate(`(function(){
    if (window.__a11y_installed) { window.__a11y_clicked = false; return true; }
    window.__a11y_installed = true;
    window.__a11y_clicked = false;
    document.addEventListener('click', function(e){
      window.__a11y_clicked = true;
      e.preventDefault();
      e.stopImmediatePropagation();
    }, true);
    document.addEventListener('submit', function(e){
      e.preventDefault();
      e.stopImmediatePropagation();
    }, true);
    return true;
  })()`);
}

/** 현재 포커스가 해당 xpath 요소(또는 그 내부)에 있는지 */
async function isElementFocused(page: Page, xpath: string): Promise<boolean> {
  const check = `(function(){
    var xp = ${JSON.stringify(xpath)};
    var c = document.evaluate(xp, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
    var a = document.activeElement;
    if (!c || !a || a === document.body || a === document.documentElement) return false;
    return c === a || c.contains(a);
  })()`;
  return page.evaluate(check) as Promise<boolean>;
}

/**
 * 각 대상 요소에 실제로 포커스를 두고 Enter(없으면 Space)를 눌러
 * 활성화(click) 발생 여부를 관찰한다. 부작용은 installCapture가 차단한다.
 */
export async function captureActivations(
  page: Page,
  elements: InteractiveElement[],
  baseUrl: string
): Promise<ActivationResult[]> {
  await installCapture(page);

  const targets = elements.filter(isActivationTarget).slice(0, MAX_ELEMENTS);
  const results: ActivationResult[] = [];

  for (const el of targets) {
    let focusable = false;
    let activated = false;
    let via: "enter" | "space" | null = null;
    let scrolledByKey = false;
    let hoverNotMirroredByFocus = false;

    try {
      const loc = page.locator(`xpath=${el.xpath}`).first();

      // :hover vs :focus 시각 피드백 비교 (실측): hover로 바뀌는데 focus로는 안 바뀌면 문제
      try {
        const normalStyle = await styleSnapshot(page, el.xpath);
        await loc.hover({ timeout: 800 });
        const hoverStyle = await styleSnapshot(page, el.xpath);
        await page.mouse.move(0, 0);
        await loc.focus({ timeout: 1500 });
        const focusStyle = await styleSnapshot(page, el.xpath);
        if (normalStyle && hoverStyle !== normalStyle && focusStyle === normalStyle) {
          hoverNotMirroredByFocus = true;
        }
      } catch {
        // hover 측정 실패 시 무시하고 포커스만 재시도
        await loc.focus({ timeout: 1500 });
      }
      focusable = await isElementFocused(page, el.xpath);

      if (focusable) {
        await page.evaluate(`window.__a11y_clicked = false`);
        await page.keyboard.press("Enter");
        if (await page.evaluate(`window.__a11y_clicked`)) {
          activated = true;
          via = "enter";
        } else {
          await page.evaluate(`window.__a11y_clicked = false`);
          await page.keyboard.press("Space");
          if (await page.evaluate(`window.__a11y_clicked`)) {
            activated = true;
            via = "space";
          }
        }

        // 스크롤 유형: 위/아래 방향키로 실제 스크롤이 일어나는지 측정
        if (el.hasMouseScroll) {
          const before = await scrollMetric(page, el.xpath);
          await page.keyboard.press("ArrowDown");
          const afterDown = await scrollMetric(page, el.xpath);
          if (afterDown !== before) scrolledByKey = true;
          await page.keyboard.press("ArrowUp"); // 위치 복원 시도
        }
      }
    } catch {
      // 포커스/입력 실패 — focusable=false 유지
    }

    // 부작용 차단을 뚫고 페이지가 이동했으면 원위치로 복귀 후 리스너 재설치
    if (page.url() !== baseUrl) {
      try {
        await page.goto(baseUrl, { waitUntil: "domcontentloaded", timeout: 15000 });
        await installCapture(page);
      } catch {
        /* 복귀 실패 시 이후 결과는 신뢰 불가 — 루프 중단 */
        results.push({ xpath: el.xpath, focusable, activated, via, scrolledByKey, hoverNotMirroredByFocus });
        break;
      }
    }

    results.push({ xpath: el.xpath, focusable, activated, via, scrolledByKey, hoverNotMirroredByFocus });
  }

  return results;
}

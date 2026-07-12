import type { Page } from "playwright";

export interface TabStop {
  order: number;   // 몇 번째 Tab에 도달했는지 (1-based)
  xpath: string;
  tag: string;
  role: string;
  name: string;
}

export type TabStopReason = "empty" | "cycle" | "escaped" | "cap" | "stuck";

export interface KeyboardNavResult {
  tabStops: TabStop[];       // 실제 Tab 순회로 도달한 요소 (순서대로)
  reachableXpaths: string[]; // Tab으로 도달 가능한 요소의 xpath
  totalTabs: number;
  cycleDetected: boolean;    // 한 바퀴 순환을 감지했는지
  /**
   * 순회 종료 사유:
   *   cycle/escaped — 도달 가능 집합을 끝까지 확인함 (완전). 미도달 = 진짜 도달 불가.
   *   cap           — maxTabs 한도에서 끊김 (불완전). 미도달 = 확인 보류.
   *   stuck         — Tab을 눌러도 포커스가 움직이지 않아 순회가 중단됨 (포커스 트랩).
   *   empty         — focusable 요소가 전혀 없음.
   */
  stopReason: TabStopReason;
  /** Tab 입력에도 포커스가 고정됐던 요소 xpath (검사2-② Fail 후보) */
  stuckXpaths: string[];
}

/**
 * 현재 포커스된 요소 정보를 추출하는 브라우저 코드.
 * xpath 산출 로직은 dom_analyzer.ts의 getXPath와 동일해야 요소 매칭이 된다.
 * (tsx __name 주입 회피를 위해 문자열로 전달)
 */
const ACTIVE_INFO_JS = `(function(){
  var el = document.activeElement;
  if (!el || el === document.body || el === document.documentElement) return null;
  function getXPath(e){
    if (e.id) return '//*[@id="' + e.id + '"]';
    var parts = [], node = e;
    while (node && node.nodeType === 1 && node !== document.documentElement) {
      var idx = 1, sib = node.previousElementSibling;
      while (sib) { if (sib.tagName === node.tagName) idx++; sib = sib.previousElementSibling; }
      parts.unshift(node.tagName.toLowerCase() + '[' + idx + ']');
      node = node.parentElement;
    }
    return '/html/' + parts.join('/');
  }
  function getName(e){
    var a = e.getAttribute('aria-label'); if (a) return a.trim();
    var lb = e.getAttribute('aria-labelledby');
    if (lb) { var r = document.getElementById(lb); if (r && r.textContent) return r.textContent.trim(); }
    var t = e.getAttribute('title'); if (t) return t.trim();
    return (e.textContent || '').trim().slice(0, 50);
  }
  var tag = el.tagName.toLowerCase();
  // 프로토타입 오염 사이트 대응 — JSON 문자열로 반환
  return JSON.stringify({ xpath: getXPath(el), tag: tag, role: el.getAttribute('role') || tag, name: getName(el) });
})()`;

type ActiveInfo = { xpath: string; tag: string; role: string; name: string } | null;

async function readActiveInfo(page: Page): Promise<ActiveInfo> {
  const raw = (await page.evaluate(ACTIVE_INFO_JS)) as string | null | undefined;
  return raw ? (JSON.parse(raw) as ActiveInfo) : null;
}

/**
 * 포커스가 특정 요소에 머물러 진행이 막혔을 때, 문서 순서상 다음 초점 가능 요소로
 * 프로그램적으로 초점을 옮겨 순회를 계속한다. 반환: "moved"(이동 성공) / "end"(다음 없음 —
 * 페이지 끝) / "fail"(이동 실패).
 * 사용처: ① iframe/video 등 중첩 컨텍스트(내부 순회 동안 상위 activeElement가 정지해
 * 트랩처럼 보임 — 트랩 아님) ② 실제 트랩(트랩 자체는 검사2-②에서 판정하고, 나머지
 * 요소들도 공정하게 측정하기 위해 지나감).
 */
export function skipPastJS(xpath: string): string {
  return `(function(){
    var cur;
    try { cur = document.evaluate(${JSON.stringify(xpath)}, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue; } catch(e) { return "fail"; }
    if (!cur) return "fail";
    var sel = 'a[href],area[href],button,input,select,textarea,iframe,embed,object,audio[controls],video[controls],summary,[tabindex],[contenteditable]';
    var all = Array.prototype.slice.call(document.querySelectorAll(sel)).filter(function(e){
      if (e.tabIndex < 0) return false;
      if (e.disabled) return false;
      var tag = e.tagName.toLowerCase();
      if (tag !== 'area') {
        var s = getComputedStyle(e);
        if (s.display === 'none' || s.visibility === 'hidden') return false;
        var r = e.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) return false;
      }
      return true;
    });
    var next = null;
    var idx = all.indexOf(cur);
    if (idx >= 0) {
      if (idx >= all.length - 1) return "end";
      next = all[idx + 1];
    } else {
      for (var i = 0; i < all.length; i++) {
        if (cur.compareDocumentPosition(all[i]) & Node.DOCUMENT_POSITION_FOLLOWING) { next = all[i]; break; }
      }
      if (!next) return "end";
    }
    try { next.focus(); } catch(e) { return "fail"; }
    return document.activeElement === next ? "moved" : "fail";
  })()`;
}

/** 내부 순회 중 상위 activeElement가 정지하는 중첩 컨텍스트 요소 (트랩 아님) */
const NESTED_CONTEXT_TAGS = new Set(["iframe", "embed", "object", "video", "audio"]);

/**
 * 실제로 Tab 키를 반복해 눌러 페이지의 키보드 포커스 순회 경로를 캡처한다.
 *
 * 추론(정적 분석)이 아니라 실제 브라우저 구동 결과다. tabindex=-1·hidden 요소는
 * 자연히 도달 불가로 잡히고, 포커스가 한 바퀴 돌아오면(이미 방문한 요소 재등장)
 * 순환 완료로 보고 멈춘다. maxTabs는 무한 루프 방지 상한.
 */
export async function captureKeyboardNav(page: Page, maxTabs = 300): Promise<KeyboardNavResult> {
  // 포커스 초기화 (autofocus 등 기존 포커스 해제)
  await page.evaluate(`(function(){ var el = document.activeElement; if (el && el.blur) el.blur(); })()`);

  const tabStops: TabStop[] = [];
  const seen = new Set<string>();
  const stuckXpaths: string[] = [];
  let cycleDetected = false;
  let stopReason: TabStopReason = "cap"; // 루프를 끝까지 돌면 한도 도달
  let consecutiveBody = 0;
  let prevXpath: string | null = null;
  let sameCount = 0;
  let skipTabOnce = false; // 프로그램적 초점 이동 직후엔 Tab을 누르지 않고 그 요소를 기록

  for (let i = 0; i < maxTabs; i++) {
    if (skipTabOnce) skipTabOnce = false;
    else await page.keyboard.press("Tab");
    const info = await readActiveInfo(page);
    if (!info) {
      // 포커스가 body로 통과 — 헤드리스에서 요소 사이/순환 경계에 body가 여러 번 끼어들 수
      // 있으므로 즉시 멈추지 않고 건너뛴다. 비정상적으로 길게 연속되면(포커스 가능한 요소가
      // 더 없음) 빠져나간 것으로 간주. 정상 순환은 cycle 감지로 종료된다.
      if (++consecutiveBody > 30) {
        stopReason = "escaped";
        break;
      }
      prevXpath = null;
      sameCount = 0;
      continue;
    }
    consecutiveBody = 0;

    // Tab을 눌렀는데 상위 문서의 activeElement가 같은 요소에 머무름.
    //  - iframe/video 등 중첩 컨텍스트: 내부 순회 중 — 트랩 아님. 즉시 다음 요소로 건너뜀.
    //  - 그 외: 트랩 신호. Escape 1회 시도 → 그래도 고착이면 트랩으로 기록하되,
    //    나머지 요소들도 공정하게 측정하기 위해 순회는 계속한다(스펙 종료 조건은
    //    "최초 요소 복귀 또는 브라우저 UI 이탈"뿐 — 중단은 측정 오류를 만든다).
    if (prevXpath !== null && info.xpath === prevXpath) {
      sameCount++;
      const isNested = NESTED_CONTEXT_TAGS.has(info.tag);
      if (!isNested && sameCount === 1) {
        await page.keyboard.press("Escape");
        continue;
      }
      if (!isNested && !stuckXpaths.includes(info.xpath)) stuckXpaths.push(info.xpath);
      const res = (await page.evaluate(skipPastJS(info.xpath))) as string;
      if (res === "end") {
        stopReason = "escaped"; // 문서 끝 — 순회 완료로 간주
        break;
      }
      if (res !== "moved") {
        stopReason = "stuck"; // 건너뛰기조차 불가 — 진짜 고착(불완전 종료)
        break;
      }
      skipTabOnce = true;
      prevXpath = null;
      sameCount = 0;
      continue;
    }
    sameCount = 0;

    if (seen.has(info.xpath)) {
      cycleDetected = true;
      stopReason = "cycle"; // 이미 방문한 요소 재등장 → 한 바퀴 완료
      break;
    }
    seen.add(info.xpath);
    tabStops.push({ order: tabStops.length + 1, ...info });
    prevXpath = info.xpath;
  }

  if (tabStops.length === 0 && stuckXpaths.length === 0) stopReason = "empty";

  return {
    tabStops,
    reachableXpaths: tabStops.map((t) => t.xpath),
    totalTabs: tabStops.length,
    cycleDetected,
    stopReason,
    stuckXpaths,
  };
}

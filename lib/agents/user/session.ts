import { chromium, type Browser, type Page } from "playwright";
import { analyzeDOM } from "./crawler/dom_analyzer";
import { getRulesVersion } from "./rules/keyboard_rules";
import { captureAriaSnapshot } from "./crawler/aria_snapshot";
import type { InteractiveElement, CheckFinding, ScreenReaderOutput } from "./types";
import type { KeyboardNavResult } from "./crawler/keyboard_nav";
import type { FocusIndicatorResult } from "./crawler/focus_indicator";

/**
 * user 에이전트용 상태 유지 Playwright 세션.
 *
 * 도구 호출들(open_page → scan → test_* → write_report)이 같은 페이지를 공유해야 하므로
 * 세션 상태를 유지한다. 단, 동시 진단 요청이 서로의 브라우저/페이지를 덮어쓰지 않도록
 * 대화 thread_id를 키로 세션을 분리한다. addEventListener 계측(__a11yL)을
 * addInitScript로 주입해 보조 신호(리스너 등록)를 수집한다.
 */
/** 도구 실행 시간(결정론적 검사는 LLM 비용 0, 시간만 발생) */
export interface CostTiming { name: string; ms: number; }
/** LLM 토큰 사용량 (orchestrator gpt-5.4-mini + fix_advisor gpt-4o) */
export interface LlmUsage { model: string; inputTokens: number; outputTokens: number; }
export interface SessionCost { timings: CostTiming[]; llm: LlmUsage[]; }

export interface Session {
  browser?: Browser;
  page?: Page;
  url?: string;
  baseUrl?: string;
  pageTitle?: string;
  elements: InteractiveElement[];
  ariaSnapshot: string;
  nav?: KeyboardNavResult;
  indicatorResults: FocusIndicatorResult[];
  findings: CheckFinding[];          // test_* 도구가 누적
  srOutputs: ScreenReaderOutput[];   // 스크린리더 결과
  annotatedPath?: string;            // 주석 스크린샷 URL (실패 지점 시각화)
  cost: SessionCost;                 // 도구별 소요 시간 + LLM 토큰(비용 측정)
  ruleVersion?: string;              // 진단 시작 시점의 규칙 버전 (보고서 스탬프 — 운영 추적성)
}

const sessions = new Map<string, Session>();

function freshSession(): Session {
  return { elements: [], ariaSnapshot: "", indicatorResults: [], findings: [], srOutputs: [], annotatedPath: undefined, cost: { timings: [], llm: [] } };
}

/** LLM 사용량을 세션 비용에 누적 (orchestrator 콜백·fix_advisor 공용) */
export function recordLlmUsage(key: string, usage: LlmUsage): void {
  const s = sessions.get(key);
  if (s) s.cost.llm.push(usage);
}

/** thread_id별 세션을 가져온다(없으면 생성). 도구는 config.configurable.thread_id로 키를 얻는다. */
export function getSession(key: string): Session {
  let s = sessions.get(key);
  if (!s) {
    s = freshSession();
    sessions.set(key, s);
  }
  return s;
}

/** 브라우저를 닫고 무거운 리소스를 해제한다(측정 데이터는 유지). */
export async function closeSession(key: string): Promise<void> {
  const s = sessions.get(key);
  if (s?.browser) {
    try {
      await s.browser.close();
    } catch {
      /* ignore */
    }
  }
  if (s) {
    s.browser = undefined;
    s.page = undefined;
  }
}

/** 새 진단 시작: 기존 세션 정리 → 페이지 열기(+리스너 계측 주입) */
export async function openPage(key: string, url: string): Promise<{ title: string }> {
  await closeSession(key);
  // 진단 시작 시점의 규칙 버전 스탬프 — 보고서에 기록되어 시점 간 비교·진단 중 변경 감지에 사용
  getSession(key).ruleVersion = getRulesVersion();

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({
    locale: "ko-KR",
    extraHTTPHeaders: { "Accept-Language": "ko-KR,ko;q=0.9" },
  });
  page.on("dialog", (d) => d.dismiss().catch(() => {}));
  await page.addInitScript(`(function(){
    var orig = EventTarget.prototype.addEventListener;
    EventTarget.prototype.addEventListener = function(type, fn, opts){
      try {
        if (this && this.nodeType === 1) {
          var l = this.__a11yL = this.__a11yL || {};
          (l[type] = l[type] || []).push(String(fn).slice(0, 400));
        }
      } catch(e){}
      return orig.call(this, type, fn, opts);
    };
  })();`);
  await page.goto(url, { waitUntil: "networkidle", timeout: 30_000 });

  const s = getSession(key);
  const fresh = freshSession();
  Object.assign(s, fresh);              // 이전 진단 데이터 초기화
  s.browser = browser;
  s.page = page;
  s.url = url;
  s.baseUrl = page.url();
  s.pageTitle = await page.title();

  return { title: s.pageTitle };
}

/** 요소 수집 + ARIA 스냅샷 (검사 대상 선별) */
export async function scanElements(key: string): Promise<InteractiveElement[]> {
  const page = requirePage(key);
  const [aria, elements] = await Promise.all([captureAriaSnapshot(page), analyzeDOM(page)]);
  const s = getSession(key);
  s.ariaSnapshot = aria;
  s.elements = elements;
  return elements;
}

export function requirePage(key: string): Page {
  const s = sessions.get(key);
  if (!s?.page) throw new Error("페이지가 열려 있지 않습니다. 먼저 open_page 도구를 호출하세요.");
  return s.page;
}

export function requireElements(key: string): InteractiveElement[] {
  const s = sessions.get(key);
  if (!s?.elements.length) throw new Error("요소가 수집되지 않았습니다. 먼저 scan_interactive_elements 도구를 호출하세요.");
  return s.elements;
}

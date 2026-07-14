import type { Page } from "playwright";
import type { RuntimeEvent } from "../agents/user/transitions/state_capture";
import type { PerceptionChannel } from "./config";
import { captureFocusUtterance, extractAnnouncements } from "./speech";

/**
 * 지각채널별 관측(observation) 빌더.
 * full  = 화면 전체 요약(정안 사용자/오늘날 CUA가 보는 것)
 * tree  = 접근성 트리 전체(프로그램적으로 노출된 전부)
 * speech= 스크린리더 발화만(현재 포커스 1줄 + 직전 알림) — 부분관찰(POMDP)
 */

/** full 채널: 보이는 인터랙티브 요소 목록(+셀렉터)과 본문 요약. 문자열 evaluate(프로젝트 관행). */
const FULL_VIEW_JS = `(() => {
  const seen = new Set();
  const items = [];
  const push = (el) => {
    if (seen.has(el) || items.length >= 80) return;
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    if (rect.width === 0 || rect.height === 0 || style.visibility === "hidden" || style.display === "none") return;
    seen.add(el);
    const id = el.id ? "#" + el.id : "";
    const tag = el.tagName.toLowerCase();
    const text = (el.getAttribute("aria-label") || el.textContent || el.getAttribute("placeholder") || "")
      .replace(/\\s+/g, " ").trim().slice(0, 60);
    const type = el.getAttribute("type") ? "[type=" + el.getAttribute("type") + "]" : "";
    const value = ("value" in el && el.value) ? " 값=\\"" + String(el.value).slice(0, 30) + "\\"" : "";
    items.push("- " + tag + type + (id || " (#없음)") + " \\"" + text + "\\"" + value);
  };
  // 인터랙티브 role만 (Google Forms처럼 role= 위젯이 많은 페이지에서 목록이 잘리지 않게)
  const ROLES = "[role='button'],[role='link'],[role='checkbox'],[role='radio'],[role='textbox'],[role='combobox'],[role='listbox'],[role='option'],[role='tab'],[role='menuitem'],[role='switch']";
  document.querySelectorAll("a[href], button, input, select, textarea, [onclick], [tabindex], " + ROLES).forEach(push);
  // 화면에서 버튼처럼 "보이는" 요소(cursor:pointer)도 포함 — 실제 CUA의 시각 지각에 대응
  let scanned = 0;
  for (const el of document.body.querySelectorAll("*")) {
    if (++scanned > 500 || items.length >= 80) break;
    if (el.children.length === 0 && getComputedStyle(el).cursor === "pointer") push(el);
  }
  const body = (document.body.innerText || "").replace(/\\s+/g, " ").trim().slice(0, 600);
  return { title: document.title, items, body };
})()`;

interface FullView {
  title: string;
  items: string[];
  body: string;
}

export interface Observation {
  /** LLM에 주입할 관측 텍스트 */
  text: string;
  /** 이번 스텝에서 관측된 알림(발화) — 검증자/무음전환 판정에 사용 */
  announcements: string[];
  /** speech 채널에서 포커스가 문서(body)에 있었는지 */
  focusOnDocument: boolean;
}

/** 채널에 맞는 관측을 생성한다. events = 직전 행동 이후 수집된 런타임 이벤트. */
export async function buildObservation(
  page: Page,
  channel: PerceptionChannel,
  events: RuntimeEvent[],
): Promise<Observation> {
  const announcements = extractAnnouncements(events);

  if (channel === "full") {
    const view = (await page.evaluate(FULL_VIEW_JS)) as FullView;
    // URL은 관측에 넣지 않는다(?variant= 누출 방지)
    const text = [
      `[페이지] ${view.title}`,
      `[본문 요약] ${view.body}`,
      `[인터랙티브 요소]`,
      ...view.items,
    ].join("\n");
    return { text, announcements, focusOnDocument: false };
  }

  if (channel === "tree") {
    const snapshot = await page.locator("body").ariaSnapshot();
    const text = `[페이지] ${await page.title()}\n[접근성 트리]\n${snapshot}`;
    return { text, announcements, focusOnDocument: false };
  }

  // speech: 지금 "귀에 들리는 것"만 — 현재 포커스 발화 + 직전 알림. 화면/트리 전체는 없음.
  const focus = await captureFocusUtterance(page);
  const lines: string[] = [];
  for (const item of announcements) lines.push(`[알림] ${item}`);
  lines.push(`[발화] ${focus.utterance}`);
  return { text: lines.join("\n"), announcements, focusOnDocument: focus.onDocument };
}

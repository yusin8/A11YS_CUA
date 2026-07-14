import type { Page } from "playwright";
import type { RuntimeEvent } from "../agents/user/transitions/state_capture";

/**
 * 스크린리더 발화 시뮬레이션 (지각채널 C의 실체).
 * NVDA 스타일로 "현재 포커스 요소의 role+name+state" 한 줄만 합성한다 — 화면 전체는 절대 노출하지 않음.
 * 1차 조작화: 실제 NVDA 오디오 대신 발화 '텍스트'(RP_3 §4의 조작적 정의).
 */

export interface FocusUtterance {
  /** 합성된 발화 문자열 (예: "구독, 버튼") */
  utterance: string;
  /** 포커스가 body/document면 true (아무 요소에도 포커스 없음) */
  onDocument: boolean;
}

/** page.evaluate는 프로젝트 관행대로 문자열 본문 사용 (tsx __name 주입 회피) */
const FOCUS_SNAPSHOT_JS = `(() => {
  let el = document.activeElement;
  if (!el || el === document.body || el === document.documentElement) {
    return { role: "document", name: document.title || "", states: [], value: null, level: null };
  }
  // 스크린리더 동작: aria-activedescendant가 있으면 그 요소(가상 포커스)를 낭독
  const adId = el.getAttribute("aria-activedescendant");
  if (adId) { const ad = document.getElementById(adId); if (ad) el = ad; }
  const attr = (n) => el.getAttribute(n);
  const tag = el.tagName.toLowerCase();
  const type = (attr("type") || "").toLowerCase();
  let role = attr("role");
  if (!role) {
    if (tag === "a" && el.hasAttribute("href")) role = "link";
    else if (tag === "button" || (tag === "input" && ["button", "submit", "reset"].includes(type))) role = "button";
    else if (tag === "input" && type === "checkbox") role = "checkbox";
    else if (tag === "input" && type === "radio") role = "radio";
    else if (tag === "input" || tag === "textarea") role = "textbox";
    else if (tag === "select") role = "combobox";
    else if (/^h[1-6]$/.test(tag)) role = "heading";
    else if (tag === "dialog") role = "dialog";
    else role = tag;
  }
  let name = attr("aria-label") || "";
  if (!name && attr("aria-labelledby")) {
    name = attr("aria-labelledby").split(/\\s+/)
      .map((id) => { const t = document.getElementById(id); return t ? t.textContent : ""; })
      .join(" ").trim();
  }
  if (!name && el.labels && el.labels.length) name = el.labels[0].textContent.trim();
  if (!name) name = (el.textContent || "").replace(/\\s+/g, " ").trim().slice(0, 80);
  if (!name) name = attr("placeholder") || attr("alt") || attr("title") || "";
  const states = [];
  if (el.disabled || attr("aria-disabled") === "true") states.push("disabled");
  if (attr("aria-expanded") === "true") states.push("expanded");
  if (attr("aria-expanded") === "false") states.push("collapsed");
  if (el.checked === true || attr("aria-checked") === "true") states.push("checked");
  if (el.checked === false && (role === "checkbox" || role === "radio")) states.push("unchecked");
  if (el.required || attr("aria-required") === "true") states.push("required");
  const value = ("value" in el && role === "textbox") ? String(el.value) : null;
  const level = /^h[1-6]$/.test(tag) ? Number(tag[1]) : null;
  return { role, name, states, value, level };
})()`;

interface RawFocus {
  role: string;
  name: string;
  states: string[];
  value: string | null;
  level: number | null;
}

const ROLE_KO: Record<string, string> = {
  link: "링크", button: "버튼", checkbox: "체크박스", radio: "라디오 버튼",
  textbox: "편집창", combobox: "콤보 상자", heading: "제목", dialog: "대화상자",
  document: "문서", status: "상태",
};

const STATE_KO: Record<string, string> = {
  disabled: "사용 불가", expanded: "펼쳐짐", collapsed: "접힘",
  checked: "선택됨", unchecked: "선택 안 됨", required: "필수",
};

/** 원시 포커스 정보 → NVDA풍 한국어 발화 합성 */
export function synthesizeUtterance(raw: RawFocus): FocusUtterance {
  if (raw.role === "document") {
    return { utterance: `문서${raw.name ? `, ${raw.name}` : ""}`, onDocument: true };
  }
  const parts: string[] = [];
  if (raw.name) parts.push(raw.name);
  parts.push(ROLE_KO[raw.role] ?? raw.role);
  if (raw.level) parts.push(`레벨 ${raw.level}`);
  for (const state of raw.states) parts.push(STATE_KO[state] ?? state);
  if (raw.value !== null) parts.push(raw.value === "" ? "빈칸" : `값 ${raw.value}`);
  return { utterance: parts.join(", "), onDocument: false };
}

/** 현재 포커스 요소의 발화를 캡처 */
export async function captureFocusUtterance(page: Page): Promise<FocusUtterance> {
  const raw = (await page.evaluate(FOCUS_SNAPSHOT_JS)) as RawFocus;
  return synthesizeUtterance(raw);
}

/**
 * 직전 행동 이후의 live-region 알림 발화 추출.
 * __datcRuntime(state_capture.ts 계측 재사용)의 live-region 이벤트를 사용자용 알림 문자열로 변환.
 */
export function extractAnnouncements(events: RuntimeEvent[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const event of events) {
    if (event.type !== "live-region" || !event.text) continue;
    if (seen.has(event.text)) continue;
    seen.add(event.text);
    out.push(event.text);
  }
  return out;
}

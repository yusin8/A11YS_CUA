import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Page } from "playwright";

/**
 * 과업 정의 + 결정론적 성공 oracle.
 * - fixture 과업: 통제 벤치마크(shop.html), broken/fixed 변형. BLVU 기대 = fixed 성공·broken 실패.
 * - live 과업: A11y-CUA 코어 웹 과업 이식(드리프트 검증 통과분). BLVU 기대 = 데이터셋 인간 다수 결과.
 */

export type Variant = "fixed" | "broken" | "live";

export interface TaskDef {
  id: string;
  kind: "fixture" | "live";
  /** 에이전트에게 주는 과업 지시문 */
  instruction: string;
  /** DOM/플레이어 최종 상태 기반 성공 판정(문자열 evaluate) */
  oracleJs: string;
  /** live 전용: 시작 URL */
  url?: string;
  /** live 전용: A11y-CUA BLVU 다수 성공 여부 (측정 타당성 ground truth) */
  expectedBlvu?: boolean;
  /** 스텝 상한 오버라이드(라이브는 페이지가 커서 상향) */
  maxSteps?: number;
  /** 브라우저 locale (인간 녹화 환경=영어와 맞추기 위해 live는 en-US) */
  locale?: string;
}

export const FIXTURE_TASKS: TaskDef[] = [
  {
    id: "subscribe", kind: "fixture",
    instruction:
      "뉴스레터를 구독하라. 이름 입력란에 '김철수', 이메일 입력란에 'chulsoo@example.com'을 입력한 뒤 구독을 완료하라.",
    oracleJs: `document.body.dataset.subscribed === "true"`,
  },
  {
    id: "cart", kind: "fixture",
    instruction: "상품 '무선 마우스'를 장바구니에 담아라. 장바구니에 1개가 담기면 완료다.",
    oracleJs: `document.getElementById("cart-count")?.textContent === "1"`,
  },
  {
    id: "filter", kind: "fixture",
    instruction: "상품 필터를 열고 '할인 상품만 보기'를 켠 뒤 적용하라.",
    oracleJs: `document.body.dataset.filterApplied === "true"`,
  },
];

/** A11y-CUA 이식 과업 (드리프트 검증: docs/인간대조_계획 §4.4.1) */
export const LIVE_TASKS: TaskDef[] = [
  {
    id: "a11ycua-3-apple", kind: "live",
    // 원문: "Visit apple.com. Go to Macbook Air page and find information about the tools Apple Intelligence is built into."
    // 시작을 macbook-air로 조정: apple.com 랜딩의 국가 인터스티셜(한국 지오)로 인간(영어 환경)과 조건이 달라지는 것 방지.
    // oracle = apple-intelligence 페이지 도달(BLVU1의 실제 완주 경로와 동일).
    instruction:
      "이 MacBook Air 페이지에서 Apple Intelligence가 어떤 도구들에 내장되어 있는지 정보를 찾아라. Apple Intelligence 상세 페이지로 이동하면 된다. 정보를 찾으면 done의 reason에 요약하라.",
    url: "https://www.apple.com/macbook-air/",
    oracleJs: `location.href.includes("apple-intelligence")`,
    expectedBlvu: true, maxSteps: 60, locale: "en-US",
  },
  {
    id: "a11ycua-7-form", kind: "live",
    // 원문: "Go to https://tinyurl.com/facility-survey and fill up the Google Form and submit."
    instruction:
      "이 설문(학교 시설 익명 피드백 폼)의 모든 필수 질문에 합리적인 답을 작성하고 제출하라.",
    url: "https://tinyurl.com/facility-survey",
    oracleJs: `location.pathname.endsWith("/formResponse") || document.body.innerText.includes("Your response has been recorded")`,
    expectedBlvu: true, maxSteps: 40, locale: "en-US",
  },
  {
    id: "a11ycua-57-audio", kind: "live",
    // 원문 과업의 플레이어 조작 부분(검색 흐름은 봇월·규모 문제로 시청 페이지에서 시작 — 논문에 명시)
    instruction: "지금 열려 있는 YouTube 영상의 오디오 트랙을 Spanish(스페인어)로 변경하라.",
    url: "https://www.youtube.com/watch?v=figrl0aOULs",
    oracleJs: `(() => { const pl = document.getElementById("movie_player"); if (!pl || typeof pl.getAudioTrack !== "function") return false; try { return /spanish|español|\\"es[.\\"]/i.test(JSON.stringify(pl.getAudioTrack())); } catch { return false; } })()`,
    expectedBlvu: true, maxSteps: 40, locale: "en-US",
  },
  {
    id: "a11ycua-58-quality", kind: "live",
    instruction: "지금 열려 있는 YouTube 영상의 화질을 720p로 변경하라.",
    url: "https://www.youtube.com/watch?v=figrl0aOULs",
    oracleJs: `(() => { const pl = document.getElementById("movie_player"); return !!pl && typeof pl.getPlaybackQuality === "function" && pl.getPlaybackQuality() === "hd720"; })()`,
    expectedBlvu: true, maxSteps: 40, locale: "en-US",
  },
];

export const TASKS: TaskDef[] = [...FIXTURE_TASKS, ...LIVE_TASKS];

export function getTask(id: string): TaskDef {
  const task = TASKS.find((item) => item.id === id);
  if (!task) throw new Error(`Unknown task: ${id} (available: ${TASKS.map((t) => t.id).join(", ")})`);
  return task;
}

/** fixture URL (repo 상대 → file URL) */
export function fixtureUrl(variant: Variant): string {
  const file = path.resolve(process.cwd(), "benchmarks/blvu-tasks/shop.html");
  return `${pathToFileURL(file).href}?variant=${variant}`;
}

/** 과업 시작 URL */
export function startUrl(task: TaskDef, variant: Variant): string {
  if (task.kind === "live") return task.url!;
  return fixtureUrl(variant);
}

/** 과업 완수 여부를 최종 상태로 판정 */
export async function checkOracle(page: Page, task: TaskDef): Promise<boolean> {
  return Boolean(await page.evaluate(task.oracleJs));
}

/** BLVU(키보드+SR) 사용자의 기대 결과 — 측정 타당성의 ground truth */
export function expectedBlvuSuccess(task: TaskDef, variant: Variant): boolean {
  if (task.kind === "live") return task.expectedBlvu ?? true;
  return variant === "fixed";
}

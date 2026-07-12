import fs from "fs";
import path from "path";
import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { getSession, openPage, scanElements, requirePage, requireElements, closeSession, recordLlmUsage, type Session } from "./session";
import { formatCost } from "./cost";
import { captureActivations } from "./crawler/activation_test";
import { captureKeyboardNav } from "./crawler/keyboard_nav";
import { captureFocusIndicators } from "./crawler/focus_indicator";
import { testFocusEscape, isFocusEscapeTarget, type FocusEscapeResult } from "./crawler/focus_escape";
import { checkSub1 } from "./judges/check1";
import { selectCheck2Targets, judgeAccess, judgeEscape } from "./judges/check2";
import { judgeIndicators } from "./judges/check4";
import type { SubResult } from "./judges/finding_utils";
import { enrichFindings } from "./report/fix_advisor";
import { annotateFailures } from "./annotate";
import { getKeyboardRules, getRulesVersion } from "./rules/keyboard_rules";
import type { CheckFinding, InteractiveElement, ScreenReaderOutput } from "./types";

/** 도구 실행 config에서 대화 thread_id를 얻어 세션 키로 사용한다(동시 요청 격리). */
type ToolCfg = { configurable?: { thread_id?: string } };
function threadKey(config?: ToolCfg): string {
  return config?.configurable?.thread_id ?? "default";
}


/** 세부 검사 결과를 LLM이 읽을 한국어 요약으로 (대표 예시 포함) */
function summarize(sub: SubResult, examples = 4): string {
  if (sub.target === 0) return `대상 요소 없음 → 해당 없음(N/A). (${sub.findings[0]?.reasoning ?? ""})`;
  const lines = [`대상 ${sub.target}개 검사 → 통과 ${sub.pass} · 실패 ${sub.fail} · 권고 ${sub.advisory}`];
  const notable = sub.findings.filter((f) => f.verdict === "fail" || f.verdict === "advisory").slice(0, examples);
  for (const f of notable) {
    const label = f.elementName ? `"${f.elementName.slice(0, 30)}"` : `<${f.elementTag}>`;
    lines.push(`  - [${f.verdict}] ${label}: ${f.description}`);
  }
  return lines.join("\n");
}

export const loadKeyboardRules = tool(
  async () => {
    // Skill 참조 문서(협업사 규칙 md) 존재 확인 — "Read Skill" 단계 가시화
    const refDir = path.resolve(process.cwd(), "lib/agents/user/skills/keyboard-diagnosis/references");
    let refNote = "";
    try {
      const refs: string[] = [];
      const walk = (d: string) => {
        for (const e of fs.readdirSync(d, { withFileTypes: true })) {
          if (e.isDirectory()) walk(path.join(d, e.name));
          else refs.push(path.relative(refDir, path.join(d, e.name)));
        }
      };
      walk(refDir);
      refNote = `\n\n참조 규칙 문서(skills/references): ${refs.join(", ")}`;
    } catch { /* references 없으면 카탈로그만 */ }

    const rules = getKeyboardRules(); // 호출 시점 로드 — JSON 편집이 재시작 없이 반영(핫리로드)
    const lines = rules.map(
      (r) => `${r.id} ${r.title}\n  · 대상: ${r.target}\n  · 판정: ${r.criterion}${r.note ? `\n  · 참고: ${r.note}` : ""}`
    );
    return `키보드 접근성 규칙 ${rules.length}개 로드 (SNC Lab 사용자 규칙 · KWCAG 2.2 연계 · 규칙 버전 ${getRulesVersion()})\n\n${lines.join("\n\n")}${refNote}`;
  },
  {
    name: "load_keyboard_rules",
    description: "키보드 접근성 검사 규칙(검사1 조작 / 검사2 접근·이탈 / 검사4 포커스 표시기)을 불러온다. 진단 시작 전 가장 먼저 호출해 판정 기준을 확인한다.",
    schema: z.object({}),
  }
);

export const openPageTool = tool(
  async ({ url }: { url: string }, config?: ToolCfg) => {
    try {
      const { title } = await openPage(threadKey(config), url);
      return `페이지 접속 완료: "${title}" (${url})`;
    } catch (e) {
      return `페이지를 열 수 없습니다: ${e instanceof Error ? e.message : String(e)}`;
    }
  },
  {
    name: "open_page",
    description: "진단 대상 웹페이지를 실제 브라우저(Playwright)로 연다. 규칙 로드 후 호출한다.",
    schema: z.object({ url: z.string().describe("진단할 웹페이지 URL") }),
  }
);

export const scanInteractiveElements = tool(
  async (_input, config?: ToolCfg) => {
    const els = await scanElements(threadKey(config));
    const excluded = els.filter((e) => e.excluded).length;
    const byTag: Record<string, number> = {};
    els.forEach((e) => { byTag[e.tag] = (byTag[e.tag] || 0) + 1; });
    const dist = Object.entries(byTag).sort((a, b) => b[1] - a[1]).slice(0, 6)
      .map(([t, n]) => `${t}:${n}`).join(", ");
    return `검사 대상 후보 ${els.length}개 수집 (태그 분포: ${dist} · 스펙 제외 대상 ${excluded}개). 접근성 트리(ARIA)도 캡처함.`;
  },
  {
    name: "scan_interactive_elements",
    description: "현재 페이지에서 검사 대상 요소(HTML 대화형 콘텐츠·이벤트 핸들러 보유 등)와 접근성 트리를 수집하고 스펙 제외(disabled·미렌더링 등)를 표시한다. open_page 후 호출한다.",
    schema: z.object({}),
  }
);

export const testKeyboardOperation = tool(
  async (_input, config?: ToolCfg) => {
    const key = threadKey(config);
    const s = getSession(key);
    const page = requirePage(key);
    const els = requireElements(key);
    const activations = await captureActivations(page, els, s.baseUrl ?? s.url ?? "");
    const sub = checkSub1(els, activations);
    s.findings.push(...sub.findings);
    return `검사1-① (조작) — 각 기능 요소에 실제 Enter/Space/방향키를 눌러 동작을 측정하고, 자체/선조 키 핸들러·:hover↔:focus를 함께 판정.\n${summarize(sub)}`;
  },
  {
    name: "test_keyboard_operation",
    description: "검사1-①: 마우스 기능(클릭·호버·스크롤·드래그)을 키보드로 조작할 수 있는지, 실제 키 입력(Enter/Space/방향키)과 코드 신호(대응 핸들러·preventDefault·:hover/:focus)로 판정한다.",
    schema: z.object({}),
  }
);

export const testKeyboardAccess = tool(
  async (_input, config?: ToolCfg) => {
    const key = threadKey(config);
    const s = getSession(key);
    const page = requirePage(key);
    const els = requireElements(key);
    const nav = await captureKeyboardNav(page);
    s.nav = nav;
    const targets = selectCheck2Targets(els);
    const sub = judgeAccess(targets, nav);
    s.findings.push(...sub.findings);
    return `검사2-① (접근) — 페이지 최상단부터 실제 Tab 전체 순회(도달 ${nav.totalTabs}개, 종료:${nav.stopReason})로 각 시점의 activeElement를 기록해 판정. 대상 ${targets.length}개.\n${summarize(sub)}`;
  },
  {
    name: "test_keyboard_access",
    description: "검사2-①: 키보드로 조작 가능한 요소에 Tab으로 접근할 수 있는지, 실제 Tab 전체 순회의 document.activeElement 기록으로 판정한다.",
    schema: z.object({}),
  }
);

export const testFocusEscapeTool = tool(
  async (_input, config?: ToolCfg) => {
    const key = threadKey(config);
    const s = getSession(key);
    const page = requirePage(key);
    const els = requireElements(key);
    const nav = s.nav ?? (s.nav = await captureKeyboardNav(page));
    const targets = selectCheck2Targets(els);
    const reachable = new Set(nav.reachableXpaths);
    const accessPassed = targets.filter((el) => reachable.has(el.xpath));
    // 명시 이탈 테스트: 트랩 신호 요소 + 순회 중 고착 요소
    const explicitTargets = els.filter(
      (el) => isFocusEscapeTarget(el) || nav.stuckXpaths.includes(el.xpath)
    );
    const results: FocusEscapeResult[] = [];
    for (const el of explicitTargets) results.push(await testFocusEscape(page, el));
    const sub = judgeEscape(accessPassed, nav, results);
    s.findings.push(...sub.findings);
    return `검사2-② (이탈) — 접근 확인 요소 ${accessPassed.length}개 대상. Tab/Shift+Tab/Esc 명시 이탈 테스트 ${explicitTargets.length}개 수행 + 순회 기록 파생 판정.\n${summarize(sub)}`;
  },
  {
    name: "test_focus_escape",
    description: "검사2-②: 접근한 요소에서 Tab/Shift+Tab/Esc로 이탈할 수 있는지 실제 키 입력으로 측정해 키보드 트랩을 탐지한다. test_keyboard_access 후 호출한다.",
    schema: z.object({}),
  }
);

export const testFocusIndicator = tool(
  async (_input, config?: ToolCfg) => {
    const key = threadKey(config);
    const s = getSession(key);
    const page = requirePage(key);
    const els = requireElements(key);
    const nav = s.nav ?? (s.nav = await captureKeyboardNav(page));
    const results = await captureFocusIndicators(page, nav.reachableXpaths);
    s.indicatorResults = results;
    const sub = judgeIndicators(els, results);
    s.findings.push(...sub.findings);
    return `검사4 (포커스 표시기) — 실제 Tab으로 초점을 이동시키며 초점 전/후 계산 스타일(outline·border·shadow·배경·transform 등)을 비교해 8가지 구분 방식과 변별 기준(명도 대비 3:1·형태 차이 등)을 판정.\n${summarize(sub)}`;
  },
  {
    name: "test_focus_indicator",
    description: "검사4: 키보드 초점이 시각적으로 표시되는지, 실제 Tab 초점 이동 전/후의 계산 스타일 비교로 구분 방식(8종)과 변별 기준을 판정한다.",
    schema: z.object({}),
  }
);

const ROLE_MAP: Record<string, string> = {
  button: "버튼", link: "링크", a: "링크", textbox: "텍스트 상자", checkbox: "체크박스",
  radio: "라디오 버튼", combobox: "콤보박스", menuitem: "메뉴 항목", tab: "탭",
  dialog: "대화 상자", input: "입력", select: "선택 상자",
};

function announce(el: InteractiveElement): ScreenReaderOutput {
  const roleLabel = ROLE_MAP[el.role] || el.role;
  const has = el.name.trim().length > 0;
  return {
    elementIndex: el.index,
    announced: has ? `"${el.name}" ${roleLabel}` : `(이름 없음) ${roleLabel}`,
    hasAccessibleName: has,
    issue: has ? null : "접근 가능한 이름 없음 — 스크린리더가 요소를 설명할 수 없음",
  };
}

export const simulateScreenReader = tool(
  async (_input, config?: ToolCfg) => {
    const key = threadKey(config);
    const s = getSession(key);
    const els = requireElements(key).filter((e) => !e.excluded && !e.isHidden);
    const outputs = els.map(announce);
    s.srOutputs = outputs;
    const issues = outputs.filter((o) => o.issue);
    const sample = outputs.slice(0, 4).map((o) => `  · ${o.announced}`).join("\n");
    return `스크린리더 낭독 시뮬레이션 — 전체 ${outputs.length}개 중 이름 없는 요소 ${issues.length}개(스크린리더로 설명 불가).\n예시 낭독:\n${sample}`;
  },
  {
    name: "simulate_screen_reader",
    description: "각 요소를 스크린리더가 어떻게 읽는지(역할+이름+상태) 재현하고, 접근 가능한 이름이 없는 요소를 찾아낸다.",
    schema: z.object({}),
  }
);

export const captureAnnotatedScreenshot = tool(
  async (_input, config?: ToolCfg) => {
    const key = threadKey(config);
    const s = getSession(key);
    const page = requirePage(key);
    const { buffer, counts, total } = await annotateFailures(page, s.findings);

    // .annotations/{key}.png 로 저장 → /api/annotations/{key} API 라우트로 서빙
    // (프로덕션 next start는 런타임에 public/에 쓴 파일을 서빙하지 않으므로 API 경유)
    const safeKey = key.replace(/[^A-Za-z0-9_-]/g, "_");
    const dir = path.resolve(process.cwd(), ".annotations");
    await fs.promises.mkdir(dir, { recursive: true });
    await fs.promises.writeFile(path.join(dir, `${safeKey}.png`), buffer);
    s.annotatedPath = `/api/annotations/${safeKey}?v=${Date.now()}`;

    if (total === 0) return "주석 스크린샷 생성 — 표시할 실패 지점이 없습니다(모두 통과).";
    const dist = Object.entries(counts)
      .map(([r, n]) => `${r === "검사1" ? "조작 불가" : r === "검사2" ? "접근·이탈 불가" : r === "검사4" ? "표시기 부재" : r} ${n}건`)
      .join(", ");
    return `주석 스크린샷 생성 완료 — 실패 지점 ${total}곳을 실제 페이지에 색상 박스로 표시(${dist}). 보고서 패널 상단에 표시됩니다.`;
  },
  {
    name: "capture_annotated_screenshot",
    description:
      "진단에서 실패로 판정된 요소들을 실제 페이지 위에 색상 박스로 표시한 전체 스크린샷을 캡처한다. " +
      "모든 test_* 도구를 수행한 뒤, write_report 직전에 호출한다. 키보드 접근성 문제의 '위치'를 시각적으로 보여준다.",
    schema: z.object({}),
  }
);

/** expert 에이전트와 동일한 보고서 레코드 계약 (audit-report UI 재사용) */
export interface ReportRecord {
  page_name: string;
  url: string;
  guideline: string;
  error_type: string;
  priority: "상" | "중" | "하";
  fix_required: "수정 필수" | "수정 권장";
  problem_and_solution: string[];
  problematic_code: string | null;
  improved_code: string | null;
  screenshot_path: string | null;
  verdict: "실패" | "권고"; // 우리 규칙엔 중요도가 없으므로 판정값으로 표기
}

const RULE_TITLE: Record<string, string> = {
  "검사1": "모든 기능은 키보드로 조작할 수 있어야 한다",
  "검사2": "키보드로 조작할 수 있는 요소는 키보드로 접근할 수 있어야 한다",
  "검사4": "키보드가 접근했을 때 포커스 표시기가 시각적으로 표시되어야 한다",
};

function toRecord(f: CheckFinding, s: Session): ReportRecord {
  const ruleId = f.subCheckId.split("-")[0];
  const ps: string[] = [`${f.description} — ${f.reasoning}`];
  if (f.fix?.problem) ps.push(`문제: ${f.fix.problem}`);
  if (f.fix?.solution) ps.push(`수정 방법: ${f.fix.solution}`);
  return {
    page_name: s.pageTitle ?? "",
    url: s.url ?? "",
    guideline: `${f.subCheckId} ${RULE_TITLE[ruleId] ?? ""}`.trim(),
    error_type: f.fix?.errorType ?? f.description,
    priority: f.verdict === "fail" ? "상" : "중",
    fix_required: f.verdict === "fail" ? "수정 필수" : "수정 권장",
    problem_and_solution: ps,
    problematic_code: f.elementOuterHTML || null,
    improved_code: f.fix?.improvedCode ?? null,
    screenshot_path: null,
    verdict: f.verdict === "fail" ? "실패" : "권고",
  };
}

export const writeReportTool = tool(
  async (_input, config?: ToolCfg) => {
    const key = threadKey(config);
    const s = getSession(key);
    const all = s.findings;
    const count = (v: CheckFinding["verdict"]) => all.filter((x) => x.verdict === v).length;
    // 실패/권고 항목에 수정 가이드(문제·해결·개선 코드) 부착 후 위반 레코드로 변환
    const fixUsage = await enrichFindings(all);
    if (fixUsage.input || fixUsage.output)
      recordLlmUsage(key, { model: "gpt-4o", inputTokens: fixUsage.input, outputTokens: fixUsage.output });
    const violations = all
      .filter((f) => f.verdict === "fail" || f.verdict === "advisory")
      .map((f) => toRecord(f, s));
    const summary = { pass: count("pass"), fail: count("fail"), advisory: count("advisory"), na: count("na") };
    // 규칙 버전 스탬프(운영 추적성): 진단 시작 시점 버전을 기록하고,
    // 보고 시점 버전과 다르면(핫리로드로 진단 도중 규칙이 바뀐 경우) 경고를 남긴다.
    const ruleVersion = s.ruleVersion ?? getRulesVersion();
    const versionNow = getRulesVersion();
    const versionWarning =
      ruleVersion !== versionNow
        ? `⚠️ 진단 도중 규칙이 변경됨(시작 ${ruleVersion} → 종료 ${versionNow}) — 판정 기준이 혼재할 수 있어 재진단 권장`
        : null;
    const payload = JSON.stringify({
      ok: true, count: violations.length, violations, summary,
      screenshot: s.annotatedPath ?? null, ruleVersion, versionWarning,
    });
    // 진단 완료 → 브라우저(Chromium) 해제. 측정 데이터(findings)는 세션에 남긴다.
    await closeSession(key);
    return payload;
  },
  {
    name: "write_report",
    description:
      "키보드 접근성 진단이 완료된 후 최종 보고서를 제출합니다. " +
      "모든 test_* 도구를 수행한 뒤 마지막에 호출하세요. " +
      "이 툴을 호출하면 UI에 구조화된 보고서 패널이 표시됩니다.",
    schema: z.object({}),
  }
);

export const measureCost = tool(
  async (_input, config?: ToolCfg) => {
    const s = getSession(threadKey(config));
    return formatCost(s.cost);
  },
  {
    name: "measure_cost",
    description:
      "이번 진단에 사용된 도구별 소요 시간과 LLM 토큰/원가를 집계해 보여준다. " +
      "사용자가 '비용 측정', '시간/비용 알려줘', '얼마나 걸렸어' 등을 요청하면 진단을 마친 뒤(가능하면 write_report 전에) 호출한다. " +
      "검사 도구는 결정론적 코드라 LLM 비용이 0이고 시간만 발생함을 함께 설명한다.",
    schema: z.object({}),
  }
);

export const tools = [
  loadKeyboardRules,
  openPageTool,
  scanInteractiveElements,
  testKeyboardOperation,
  testKeyboardAccess,
  testFocusEscapeTool,
  testFocusIndicator,
  simulateScreenReader,
  captureAnnotatedScreenshot,
  measureCost,
  writeReportTool,
];

/**
 * A11y-Agents 자체 스모크 — 기대 판정을 아는 합성 픽스처로 결정론 판정기를 회귀 검증한다.
 * (파이프라인(user-agent 레포)의 스모크를 이식 — LangGraph graph 대신 lib/agents/user 모듈을 직접 호출)
 *
 * 실행: bun scripts/smoke.ts   (또는 npx tsx scripts/smoke.ts)
 * 리팩터(규칙 콘텐츠 외부화) 후에도 이 14개 판정이 유지돼야 회귀 0.
 */
import { writeFileSync } from "node:fs";
import { openPage, scanElements, requirePage, requireElements, closeSession, getSession } from "../lib/agents/user/session";
import { captureActivations } from "../lib/agents/user/crawler/activation_test";
import { captureKeyboardNav } from "../lib/agents/user/crawler/keyboard_nav";
import { captureFocusIndicators } from "../lib/agents/user/crawler/focus_indicator";
import { testFocusEscape, isFocusEscapeTarget, type FocusEscapeResult } from "../lib/agents/user/crawler/focus_escape";
import { checkSub1 } from "../lib/agents/user/judges/check1";
import { selectCheck2Targets, judgeAccess, judgeEscape } from "../lib/agents/user/judges/check2";
import { judgeIndicators } from "../lib/agents/user/judges/check4";
import { getRulesVersion } from "../lib/agents/user/rules/keyboard_rules";
import type { CheckFinding } from "../lib/agents/user/types";

const FIXTURE = "/tmp/a11y-smoke.html";
writeFileSync(FIXTURE, `<!DOCTYPE html>
<html lang="ko">
<head><meta charset="UTF-8"><title>검사 테스트</title></head>
<body>
  <div onclick="alert('클릭')" id="bad-click">메뉴 버튼 (검사1 Fail 예상)</div>
  <button onclick="alert('버튼')" id="good-btn">정상 버튼 (검사1 Pass 예상)</button>
  <div onkeyup="console.log('key')" tabindex="-1" id="bad-keyup">키업 tabindex=-1 (검사2-① Fail)</div>
  <div onkeyup="console.log('key')" tabindex="0" id="advisory-keyup">키업 div tabindex=0 (검사2-① Pass)</div>
  <button onkeyup="console.log('key')" id="good-keyup">키업 버튼 (검사2-① Pass)</button>
  <div id="trap">
    <button id="trap-a" onkeydown="event.key==='Tab'&&event.preventDefault()">트랩 A (검사2-② Fail)</button>
    <button id="trap-b">트랩 B</button>
  </div>
  <div role="dialog" aria-modal="true" aria-label="모달"
       onkeydown="if(event.key==='Escape'){this.hidden=true}" tabindex="0" id="modal">
    <button>모달 내부 버튼</button>
  </div>
  <iframe id="frame" title="내부 프레임" srcdoc="&lt;a href='#a'&gt;안1&lt;/a&gt;&lt;a href='#b'&gt;안2&lt;/a&gt;"></iframe>
  <button id="after-frame">프레임 뒤 버튼 (검사2-① Pass)</button>
  <img src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=="
       width="60" height="30" alt="지도" usemap="#smokemap" id="mapimg">
  <map name="smokemap">
    <area shape="rect" coords="0,0,30,30" href="#r1" alt="구역1" id="area1">
    <area shape="rect" coords="30,0,60,30" href="#r2" alt="구역2" id="area2">
  </map>
  <style>
    #ind-none:focus { outline: none; }
    #ind-none { outline: none; }
    #ind-bg { outline: none; }
    #ind-bg:focus { outline: none; background: #1f5fa6; color: #fff; }
  </style>
  <a href="#d" id="ind-default">기본 표시기 링크 (검사4 Pass)</a>
  <a href="#n" id="ind-none">표시기 제거 링크 (검사4 Fail)</a>
  <a href="#g" id="ind-bg">배경 표시기 링크 (검사4 Pass)</a>
</body>
</html>
`, "utf-8");

const KEY = "smoke";
const findings: CheckFinding[] = [];

// 프로덕션 도구(tools.ts)와 동일한 오케스트레이션을 직접 호출
await openPage(KEY, `file://${FIXTURE}`);
const els = await scanElements(KEY);
const page = requirePage(KEY);
requireElements(KEY);

// 검사2-① 접근 (Tab 전체 순회)
const nav = getSession(KEY).nav ?? (getSession(KEY).nav = await captureKeyboardNav(page));
const targets = selectCheck2Targets(els);
findings.push(...judgeAccess(targets, nav).findings);

// 검사2-② 이탈
const reachable = new Set(nav.reachableXpaths);
const accessPassed = targets.filter((el) => reachable.has(el.xpath));
const explicitTargets = els.filter((el) => isFocusEscapeTarget(el) || nav.stuckXpaths.includes(el.xpath));
const escResults: FocusEscapeResult[] = [];
for (const el of explicitTargets) escResults.push(await testFocusEscape(page, el));
findings.push(...judgeEscape(accessPassed, nav, escResults).findings);

// 검사4 포커스 표시기
const indResults = await captureFocusIndicators(page, nav.reachableXpaths);
findings.push(...judgeIndicators(els, indResults).findings);

// 검사1 조작 (Enter/Space 실측 — 페이지 상태 변경 가능하므로 마지막)
const activations = await captureActivations(page, els, getSession(KEY).baseUrl ?? `file://${FIXTURE}`);
findings.push(...checkSub1(els, activations).findings);

await closeSession(KEY);

const has = (sub: string, verdict: string, needle: string) =>
  findings.some((f) => f.subCheckId === sub && f.verdict === verdict && f.elementOuterHTML.includes(needle));

const checks: Array<[string, boolean]> = [
  ["검사1-① bad-click(대응 키 없음) → fail", has("검사1-①", "fail", "bad-click")],
  ["검사1-① good-btn → pass", has("검사1-①", "pass", "good-btn")],
  ["검사2-① bad-keyup(tabindex=-1) → fail", has("검사2-①", "fail", "bad-keyup")],
  ["검사2-① advisory-keyup(tabindex=0) → pass", has("검사2-①", "pass", "advisory-keyup")],
  ["검사2-① good-keyup → pass", has("검사2-①", "pass", "good-keyup")],
  ["검사2-② trap-a(키보드 트랩) → fail", has("검사2-②", "fail", "trap-a")],
  ["검사2-① modal(트랩 뒤) → pass (순회 계속)", has("검사2-①", "pass", 'id="modal"')],
  ["검사2-① after-frame(iframe 뒤) → pass (중첩 통과)", has("검사2-①", "pass", "after-frame")],
  ["검사2-① area1 → pass", has("검사2-①", "pass", 'id="area1"')],
  ["검사2-① mapimg(usemap) → pass (area 경유)", has("검사2-①", "pass", 'id="mapimg"')],
  ["검사4 ind-default(기본 표시기) → pass", has("검사4-②", "pass", "ind-default")],
  ["검사4 ind-none(표시기 제거) → fail", has("검사4-①", "fail", "ind-none") || has("검사4-②", "fail", "ind-none")],
  ["검사4 ind-bg(배경 생성) → pass", has("검사4-②", "pass", "ind-bg")],
  // 14: 콘텐츠 로더 검증 — 규칙 버전이 JSON에서 로드됨(리팩터 핵심)
  ["규칙 버전 로드(콘텐츠 주도)", /^\d{4}-\d{2}-\d{2}\.\d+$/.test(getRulesVersion())],
];

let allPass = true;
console.log("\n=== A11y-Agents Smoke (콘텐츠 주도 리팩터 회귀) ===");
for (const [label, ok] of checks) {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}`);
  if (!ok) allPass = false;
}
const passed = checks.filter(([, ok]) => ok).length;
console.log(`\n${passed}/${checks.length} passed · 규칙 버전 ${getRulesVersion()}`);

if (!allPass) {
  console.error("\n일부 검증 실패. findings 덤프:");
  for (const f of findings) console.error(`  ${f.subCheckId} [${f.verdict}] ${f.elementOuterHTML.slice(0, 80)}`);
  process.exit(1);
}
console.log("모든 스모크 검증 통과");
process.exit(0);

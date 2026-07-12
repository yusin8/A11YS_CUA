import { ChatOpenAI } from "@langchain/openai";
import type { CheckFinding, FixAdvice } from "../types";

/**
 * 실패/권고 항목에 "개발자가 바로 고칠 수 있는" 수정 가이드를 붙인다.
 *
 * 원칙: 판정은 코드가 결정(이미 끝남). 여기서는 이미 확정된 문제에 대해
 * 문제 설명·해결 방법·근거(결정론적 템플릿) + 요소별 개선 코드(LLM, 없으면 템플릿)를
 * 작성할 뿐이다.
 */

type TypeKey =
  | "op_fail" | "hover_focus" | "timing" | "no_role" | "prevent_default"
  | "tab_unreachable" | "tab_excess" | "focus_trap" | "focus_indicator" | "generic";

function classify(f: CheckFinding): TypeKey {
  const d = f.description;
  if (f.subCheckId.startsWith("검사1")) {
    if (d.includes("기본 동작이 차단")) return "prevent_default";
    if (d.includes(":hover")) return "hover_focus";
    if (d.includes("시간 지연")) return "timing";
    if (d.includes("역할") || d.includes("role")) return "no_role";
    if (d.includes("조작 불가") || d.includes("포커스 불가")) return "op_fail";
  }
  if (f.subCheckId.startsWith("검사2-①")) {
    if (d.includes("과도")) return "tab_excess";
    return "tab_unreachable";
  }
  if (f.subCheckId.startsWith("검사2-②")) return "focus_trap";
  if (f.subCheckId.startsWith("검사4")) return "focus_indicator";
  return "generic";
}

const TEMPLATES: Record<TypeKey, Omit<FixAdvice, "improvedCode"> & { improvedCode: string }> = {
  op_fail: {
    errorType: "키보드 조작 불가",
    problem: "마우스로는 동작하지만 키보드(Tab→Enter/Space)로는 포커스되거나 실행되지 않습니다. 키보드만 쓰는 사용자가 이 기능을 전혀 사용할 수 없습니다.",
    solution: "네이티브 <button>/<a href>를 사용하세요. 불가피하게 div/span을 써야 하면 tabindex=\"0\" + 적절한 role + keydown(Enter/Space) 핸들러를 추가해 키보드로 포커스·실행 가능하게 만드세요.",
    reference: "KWCAG 2.2 · 5.1.1 키보드 사용 보장",
    improvedCode: '<button type="button" onclick="doAction()">메뉴</button>\n<!-- 또는 div 유지 시 -->\n<div role="button" tabindex="0" onclick="doAction()"\n     onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();doAction();}">메뉴</div>',
  },
  hover_focus: {
    errorType: "포커스 시각 피드백 누락",
    problem: "마우스를 올리면(:hover) 시각적으로 강조되지만, 키보드로 포커스(:focus)했을 땐 아무 변화가 없습니다. 키보드 사용자는 현재 포커스 위치를 알 수 없습니다.",
    solution: ":hover에 적용한 강조 스타일을 :focus(가능하면 :focus-visible)에도 동일하게 적용하세요.",
    reference: "KWCAG 2.2 · 5.1.1 / 포커스 시각화",
    improvedCode: '.item:hover,\n.item:focus,\n.item:focus-visible {\n  background: #eef;\n  outline: 2px solid #1f5fa6; /* 키보드 포커스에도 동일 강조 */\n}',
  },
  timing: {
    errorType: "키 입력 시간 제약",
    problem: "키 입력 사이에 시간 지연 조건(setTimeout 등)이 있어, 입력 속도를 맞추기 어려운 사용자는 조작에 실패할 수 있습니다.",
    solution: "키 입력 간 시간 제약을 제거하거나, 사용자가 시간을 조정·연장·해제할 수 있게 하세요.",
    reference: "KWCAG 2.2 · 충분한 시간 제공",
    improvedCode: '// setTimeout 기반 입력 제약 제거\nel.addEventListener("keydown", (e) => {\n  if (e.key === "Enter") doAction(); // 지연 없이 즉시 처리\n});',
  },
  no_role: {
    errorType: "역할(role) 미명시",
    problem: "기능이 있는 요소인데 역할(role)이 명시되지 않아(div/span 등) 보조기술이 '버튼/링크'로 인식하지 못합니다. 키보드 조작도 보장되지 않습니다.",
    solution: "네이티브 요소(<button>/<a>)로 바꾸는 것이 가장 좋습니다. 유지해야 하면 role과 tabindex, 키보드 핸들러를 함께 추가하세요.",
    reference: "KWCAG 2.2 · WAI-ARIA",
    improvedCode: '<button type="button" onclick="select()">옵션</button>\n<!-- 또는 -->\n<div role="button" tabindex="0" onclick="select()"\n     onkeydown="if(event.key===\'Enter\'||event.key===\' \')select()">옵션</div>',
  },
  tab_unreachable: {
    errorType: "키보드 접근 불가",
    problem: "실제 Tab 순회에서 이 요소에 포커스가 전혀 도달하지 못합니다. tabindex=\"-1\", 숨김 처리, 또는 포커스 불가 구조 때문입니다. 보이는 기능인데 키보드로는 닿을 수 없습니다.",
    solution: "tabindex=\"-1\"을 제거하고, 보이는 대화형 요소가 정상 Tab 순서에 포함되도록 하세요. 네이티브 요소를 쓰면 기본적으로 포커스 가능합니다.",
    reference: "KWCAG 2.2 · 5.1.1 키보드 사용 보장",
    improvedCode: '<!-- 변경 전: tabindex="-1"로 Tab 제외 -->\n<a href="/menu" tabindex="-1">메뉴</a>\n<!-- 변경 후 -->\n<a href="/menu">메뉴</a>',
  },
  tab_excess: {
    errorType: "접근 효율 저하",
    problem: "도달은 가능하나 Tab을 과도하게 많이 눌러야 닿습니다. 매 페이지마다 같은 내비게이션을 모두 거쳐야 해 키보드 사용자에게 부담입니다.",
    solution: "본문 바로가기(skip link)를 제공하거나, 주요 기능의 포커스 순서를 논리적으로 앞쪽에 배치하세요.",
    reference: "KWCAG 2.2 · 접근 순서",
    improvedCode: '<!-- 페이지 최상단에 본문 바로가기 추가 -->\n<a class="skip-link" href="#main">본문 바로가기</a>\n...\n<main id="main">...</main>',
  },
  focus_trap: {
    errorType: "포커스 트랩",
    problem: "이 영역에 들어가면 Tab/Esc로 빠져나올 수 없어 키보드 사용자가 갇힙니다.",
    solution: "Tab으로 영역 밖으로 이동 가능하게 하세요. 의도된 모달이라면 Escape로 닫고 포커스를 호출 요소로 복귀시키세요.",
    reference: "KWCAG 2.2 · 5.1.2 초점 이동과 갇힘 방지",
    improvedCode: 'dialog.addEventListener("keydown", (e) => {\n  if (e.key === "Escape") { close(); trigger.focus(); }\n});',
  },
  prevent_default: {
    errorType: "키보드 기본 동작 차단",
    problem: "네이티브 대화형 요소의 키 이벤트 핸들러가 preventDefault/return false로 기본 동작을 막아, Enter/Space 등 표준 키보드 조작이 무력화됩니다.",
    solution: "키 핸들러에서 preventDefault/return false를 제거하거나, 막은 기본 동작과 동일한 기능을 키보드로 직접 수행하도록 처리하세요.",
    reference: "KWCAG 2.2 · 키보드 사용 보장",
    improvedCode: 'el.addEventListener("keydown", (e) => {\n  // e.preventDefault(); ← 제거\n  if (e.key === "Enter") doAction();\n});',
  },
  focus_indicator: {
    errorType: "포커스 표시기 미흡",
    problem: "키보드로 초점이 이동해도 시각적 표시(포커스 링 등)가 없거나, 명도 대비·형태·표시 면적이 기준에 미달해 키보드 사용자가 현재 위치를 알 수 없습니다.",
    solution: "outline: none을 제거하고, :focus-visible에 배경과 3:1 이상 대비되는 2px 이상의 윤곽선을 제공하세요. overflow에 의해 가려지지 않는지 확인하세요.",
    reference: "SNC Lab 검사4 · KWCAG 2.2 연계",
    improvedCode: '.item:focus-visible {\n  outline: 2px solid #1f5fa6; /* 배경 대비 3:1 이상 */\n  outline-offset: 2px;\n}',
  },
  generic: {
    errorType: "접근성 문제",
    problem: "키보드/보조기술 사용자가 이 요소를 정상적으로 사용하기 어렵습니다.",
    solution: "네이티브 대화형 요소 사용 + 적절한 role·키보드 핸들러를 검토하세요.",
    reference: "KWCAG 2.2",
    improvedCode: "<!-- 네이티브 대화형 요소 + role/키보드 핸들러 적용 -->",
  },
};

async function llmImprovedCode(
  items: { i: number; code: string; errorType: string; solution: string }[],
  usage: { input: number; output: number }
): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  if (!process.env.OPENAI_API_KEY || items.length === 0) return out;
  const llm = new ChatOpenAI({ model: process.env.OPENAI_MODEL || "gpt-4o", temperature: 0 });
  const listing = items
    .map((it) => `[#${it.i}] 문제유형: ${it.errorType}\n수정지침: ${it.solution}\n문제코드: ${it.code}`)
    .join("\n\n");
  const sys = `당신은 웹 접근성 수정 전문가입니다. 각 항목의 '문제코드'를 '수정지침'에 따라 고친 코드를 작성하세요.
- 해당 요소에 맞는 구체적이고 최소한의 수정 코드만 제시 (HTML 또는 CSS/JS).
- 설명 없이 코드만. 반드시 아래 JSON 형식으로만 출력:
{"fixes":[{"i":<번호>,"improvedCode":"<수정된 코드>"}]}`;
  try {
    const res = await llm.invoke([
      { role: "system", content: sys },
      { role: "user", content: listing },
    ]);
    const um = (res as { usage_metadata?: { input_tokens?: number; output_tokens?: number } }).usage_metadata;
    if (um) { usage.input += um.input_tokens ?? 0; usage.output += um.output_tokens ?? 0; }
    const raw = typeof res.content === "string" ? res.content : JSON.stringify(res.content);
    const m = raw.match(/\{[\s\S]*\}/);
    if (!m) return out;
    const parsed = JSON.parse(m[0]) as { fixes?: { i: number; improvedCode: string }[] };
    for (const fx of parsed.fixes ?? []) {
      if (typeof fx.i === "number" && typeof fx.improvedCode === "string") out.set(fx.i, fx.improvedCode);
    }
  } catch {
    /* LLM 실패 시 템플릿 improvedCode 사용 */
  }
  return out;
}

// fix(수정 가이드) 생성 상한. 환경변수 A11Y_MAX_FIX_ENRICH로 조정(기본 40).
// LLM 개선 코드 생성 비용·시간과 직결되므로 협업사 요구에 맞춰 늘릴 수 있다.
const MAX_ENRICH = (() => {
  const v = Number(process.env.A11Y_MAX_FIX_ENRICH);
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : 40;
})();

/** 요소를 사람이 읽는 한 줄로 (요소별 맞춤 문구의 주어) */
function elementLabel(f: CheckFinding): string {
  const name = (f.elementName || "").trim().slice(0, 40);
  return name ? `<${f.elementTag}> "${name}"` : `<${f.elementTag}> 요소`;
}

/** 유형×태그별 맞춤 해결 방법 — 템플릿의 일반론 대신 해당 요소에 맞는 지시를 만든다 */
function solutionFor(f: CheckFinding, key: TypeKey, base: string): string {
  const tag = f.elementTag;
  const html = f.elementOuterHTML || "";
  if (key === "tab_unreachable") {
    if (tag === "area" || tag === "img")
      return "이미지맵은 <area href>가 초점을 받습니다. 각 area에 유효한 href가 있는지, <map name>과 이미지의 usemap 연결이 일치하는지, 이미지가 숨김 상태가 아닌지 확인하세요.";
    if (f.reasoning.includes("tabindex"))
      return `이 요소의 tabindex="-1"을 제거해 정상 Tab 순서에 포함시키세요. 프로그램적 초점 이동용이라면 동일 기능의 키보드 대체 수단을 제공해야 합니다.`;
    if (tag === "a")
      return `이 링크가 숨김 컨테이너(display:none·visibility:hidden·off-screen) 안에 있거나 조상에 inert가 있는지 확인하세요. 슬라이더·탭 패널 내부라면 활성 패널의 링크는 Tab으로 도달 가능해야 합니다.${html.includes("javascript:") ? " href=\"javascript:…\" 대신 실제 URL 또는 <button>을 사용하면 의미도 명확해집니다." : ""}`;
    if (tag === "iframe" || tag === "video" || tag === "embed")
      return `<${tag}>이 Tab 순서에 포함되는지 확인하세요. tabindex="-1"이나 숨김 처리(레이어 뒤 배치)가 있으면 키보드 사용자는 내부 콘텐츠에 접근할 수 없습니다.`;
    return base;
  }
  if (key === "op_fail" && (tag === "div" || tag === "span" || tag === "img" || tag === "li"))
    return `<${tag}>에 클릭 핸들러만 있어 키보드로 실행할 수 없습니다. <button>으로 교체하거나, tabindex="0" + role + keydown(Enter/Space) 핸들러를 추가하세요.`;
  if (key === "focus_indicator")
    return `이 ${tag === "a" ? "링크" : `<${tag}>`}의 초점 스타일이 제거되어 있습니다(outline:none 등). :focus-visible에 배경과 3:1 이상 대비되는 2px 이상의 윤곽선을 추가하세요.`;
  return base;
}

/** 실패/권고 findings에 fix 가이드를 채운다 (in-place). gpt-4o 토큰 사용량을 반환(비용 측정). */
export async function enrichFindings(
  findings: CheckFinding[]
): Promise<{ input: number; output: number }> {
  const usage = { input: 0, output: 0 };
  const targets = findings.filter((f) => f.verdict === "fail" || f.verdict === "advisory").slice(0, MAX_ENRICH);

  // 1) 요소별 맞춤 문구 — 템플릿을 기반으로 하되, 문제 상황은 그 요소의 실측 근거로,
  //    해결 방법은 유형×태그에 맞게 조합한다 (모든 항목이 똑같은 문구가 되는 것 방지)
  for (const f of targets) {
    const key = classify(f);
    const t = TEMPLATES[key];
    f.fix = {
      errorType: t.errorType,
      problem: `${elementLabel(f)} — ${f.description}. ${f.reasoning}`,
      solution: solutionFor(f, key, t.solution),
      improvedCode: t.improvedCode,
      reference: t.reference,
    };
  }

  // 2) 실패 항목은 LLM으로 요소별 개선 코드 생성 (8개씩 배치)
  const fails = targets.filter((f) => f.verdict === "fail");
  const items = fails.map((f, i) => ({ i, code: f.elementOuterHTML || `<${f.elementTag}>`, errorType: f.fix!.errorType, solution: f.fix!.solution }));
  for (let off = 0; off < items.length; off += 8) {
    const chunk = items.slice(off, off + 8);
    const codes = await llmImprovedCode(chunk, usage);
    for (const it of chunk) {
      const code = codes.get(it.i);
      if (code && fails[it.i].fix) fails[it.i].fix!.improvedCode = code;
    }
  }
  return usage;
}

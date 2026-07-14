import { ChatOpenAI } from "@langchain/openai";
import { ChatAnthropic } from "@langchain/anthropic";
import type { Runnable } from "@langchain/core/runnables";
import type { Browser, Page } from "playwright";
import { z } from "zod";
import { PRICING } from "../agents/user/cost";
import { installRuntimeInstrumentation } from "../agents/user/transitions/state_capture";
import { DEFAULT_LIMITS, DEFAULT_MODEL, configLabel, type ExperimentConfig, type RunLimits } from "./config";
import { buildObservation } from "./perception";
import { checkOracle, startUrl, type TaskDef, type Variant } from "./tasks";

/** 에이전트 루프: 설정된 지각·행동·심의 조합으로 과업 1회 수행 + 비용/시간/행동 메트릭 수집 */

const pressKeys = ["Tab", "Shift+Tab", "Enter", "Space", "Escape", "ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight"] as const;

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("press"), key: z.enum(pressKeys) }),
  // 스크린리더 H키(빠른 헤딩 탐색) 모사: 다음/이전 제목으로 가상 포커스를 점프시켜 낭독
  z.object({ action: z.literal("jumpHeading"), direction: z.enum(["next", "prev"]) }),
  z.object({ action: z.literal("type"), text: z.string().min(1) }),
  z.object({ action: z.literal("click"), selector: z.string().min(1) }),
  z.object({ action: z.literal("fill"), selector: z.string().min(1), text: z.string() }),
  z.object({ action: z.literal("done"), taskCompleted: z.boolean(), reason: z.string() }),
]);
type AgentAction = z.infer<typeof actionSchema>;

const beliefObjectSchema = z.object({
  location: z.string(),
  progress: z.string(),
  nextPlan: z.string(),
  uncertain: z.string(),
});
/** 모델이 belief를 문자열로 내도 수용 */
const beliefSchema = z.union([
  beliefObjectSchema,
  z.string().transform((s) => ({ location: "", progress: s, nextPlan: "", uncertain: "" })),
]);

const responseSchema = z.object({
  thought: z.string().optional(),
  belief: beliefSchema.optional(),
  expect: z.string().optional(),
  action: actionSchema,
});

/** 모델이 JSON을 중복 출력하거나 뒤에 잡문을 붙여도 첫 번째 완결 객체만 취한다 */
function extractFirstJson(raw: string): string {
  const start = raw.indexOf("{");
  if (start === -1) return raw;
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < raw.length; i++) {
    const ch = raw[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
    } else if (ch === '"') inStr = true;
    else if (ch === "{") depth++;
    else if (ch === "}") { depth--; if (depth === 0) return raw.slice(start, i + 1); }
  }
  return raw.slice(start);
}

/** 평탄형 응답({"action":"press","key":"Tab"})을 중첩형으로 정규화 */
function normalizeResponse(raw: unknown): unknown {
  if (!raw || typeof raw !== "object") return raw;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.action === "string") {
    const { thought, belief, expect, action, ...rest } = obj;
    return { thought, belief, expect, action: { action, ...rest } };
  }
  return raw;
}

export interface StepRecord {
  step: number;
  observation: string;
  /** LLM에 실제로 전달된 user 메시지 전문 — 지각채널 감사(audit)용 */
  userPrompt?: string;
  response: z.infer<typeof responseSchema>;
  actionError?: string;
  announcementsAfter: string[];
}

export interface RunMetrics {
  steps: number;
  wallMs: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  tabPresses: number;
  /** 활성화 액션(Enter/Space/click) 후 알림 0건 횟수 — 무음 전환 신호 */
  silentActivations: number;
  parseRetries: number;
  /** 인간 대조용 행동 지표 (human_profile.py와 동일 정의: type/fill 텍스트는 글자수만큼 키 입력) */
  keyPresses: number;
  navKeyPresses: number;
  shiftTabPresses: number;
  mouseActions: number;
  /** 헤딩 점프(스크린리더 H키) 사용 횟수 — 구조 탐색 전략 관측용 */
  headingJumps: number;
}

export interface RunResult {
  taskId: string;
  variant: Variant;
  label: string;
  config: ExperimentConfig;
  model: string;
  success: boolean;
  claimedSuccess: boolean | null;
  doneReason: string | null;
  stopReason: "done" | "step-limit" | "loop" | "error";
  metrics: RunMetrics;
  trace: StepRecord[];
}

function buildSystemPrompt(config: ExperimentConfig): string {
  const lines = [
    "너는 웹 과업 수행 에이전트다. 아래 [관측]이 페이지에 대해 아는 전부다. 관측에 없는 정보를 추측하지 마라.",
  ];
  if (config.perception === "speech") {
    lines.push(
      "지각: 스크린리더 사용자처럼 '발화'만 듣는다. [발화]는 현재 포커스된 요소 하나의 정보다.",
      "다른 요소를 알려면 Tab/Shift+Tab으로 포커스를 옮겨 들어야 한다. [알림]은 방금 페이지가 알린 내용이다.",
    );
  } else if (config.perception === "tree") {
    lines.push("지각: 페이지의 접근성 트리 전체가 주어진다.");
  } else {
    lines.push("지각: 페이지 요약과 인터랙티브 요소 목록이 주어진다.");
  }
  if (config.keyboardOnly) {
    lines.push(`행동: press(key: ${pressKeys.join("|")}) — 키 입력, jumpHeading(direction: next|prev) — 제목 점프, type(text) — 현재 포커스에 입력, done — 종료 선언. 마우스는 쓸 수 없다.`);
  } else {
    lines.push(
      `행동: press(key), jumpHeading(direction: next|prev), type(text), click(selector), fill(selector, text), done — 종료 선언.`,
      `selector는 CSS(#id, [aria-label="이름"]) 외에 text="보이는 텍스트" 또는 role=button[name="이름"] 형식도 가능하다(id 없는 요소는 이걸 써라).`,
    );
  }
  lines.push(
    "jumpHeading(스크린리더 H키): 제목(헤딩) 단위로 페이지를 빠르게 훑고 원하는 영역(뉴스레터/상품/필터/기능 섹션 등)으로 바로 점프할 때 써라. Tab 연타보다 구조 파악이 빠르다.",
    "목표 요소를 지나쳤거나 못 찾겠으면 Shift+Tab으로 되돌아가 다시 확인하라(백트래킹). 스크린리더 사용자는 앞으로만 가지 않고 자주 되돌아가며 탐색한다 — 한 방향으로만 순회하다 실패하지 말 것.",
  );
  if (config.belief) {
    lines.push(
      "매 응답에 belief(믿음상태)를 갱신하라: location(지금 어디에 있나), progress(지금까지 한 일과 확인된 결과),",
      "nextPlan(다음 계획), uncertain(아직 확인 못 한 것). 관측으로 확인된 것과 추측을 구분하라. 각 필드는 60자 이내로 짧게.",
    );
  }
  if (config.verifier) {
    lines.push(
      "매 행동 전 expect에 '이 행동 후 들릴 것으로 기대하는 발화/알림'을 선언하라.",
      "다음 관측의 [검증] 블록에서 기대와 실제를 대조하라. 알림이 없으면 행동의 효과가 확인되지 않은 것이다.",
    );
  }
  lines.push(
    "같은 키 입력이 연속 2회 관측을 바꾸지 못하면 그 키를 반복하지 말고 다른 키(Tab/Shift+Tab/방향키/Enter/Escape)를 시도하라.",
    "같은 요소들 사이를 계속 순환하고 있다면 탐색만 반복하지 말고 가장 유망한 요소를 활성화(Enter)하라.",
    "쿠키 동의·국가 선택 같은 배너/대화상자가 길을 막으면 먼저 처리(계속/수락/닫기 활성화)한 뒤 과업을 진행하라.",
    "과업을 완료했다고 관측으로 확인되면 done(taskCompleted=true).",
    "주어진 수단으로는 완수가 불가능하다고 판단되면 done(taskCompleted=false)로 선언하고 이유(reason)에 어떤 장벽 때문인지 적어라.",
    "반드시 아래 형식의 JSON 하나만 출력한다. action은 중첩 객체다:",
    '{"thought":"짧은 생각","action":{"action":"press","key":"Tab"}}',
    '{"action":{"action":"jumpHeading","direction":"next"}}',
    '{"action":{"action":"type","text":"김철수"}}',
    config.keyboardOnly ? "" : '{"action":{"action":"click","selector":"#some-id"}} / {"action":{"action":"fill","selector":"#some-id","text":"값"}}',
    '{"action":{"action":"done","taskCompleted":true,"reason":"..."}}',
    config.belief ? '{"belief":{"location":"...","progress":"...","nextPlan":"...","uncertain":"..."},"action":{...}}' : "",
    config.verifier ? '{"expect":"기대 발화","action":{...}}' : "",
  );
  return lines.filter(Boolean).join("\n");
}

function extractUsage(message: { usage_metadata?: { input_tokens?: number; output_tokens?: number } }): { input: number; output: number } {
  return { input: message.usage_metadata?.input_tokens ?? 0, output: message.usage_metadata?.output_tokens ?? 0 };
}

function costOf(model: string, input: number, output: number): number {
  const price = PRICING[model] ?? PRICING["gpt-5.4-mini"];
  return (input / 1e6) * price.in + (output / 1e6) * price.out;
}

/** 페이지 전환(제출 등) 중 evaluate가 죽으면 로드 후 1회 재시도 — 성공적 내비게이션을 크래시로 오인하지 않게 */
async function withNavRetry<T>(page: Page, fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch {
    await page.waitForLoadState("domcontentloaded").catch(() => undefined);
    await page.waitForTimeout(500);
    try { return await fn(); } catch { return fallback; }
  }
}

async function readEvents(page: Page) {
  const events = await page.evaluate(
    `(() => { const r = globalThis.__datcRuntime; const e = r ? r.events() : []; if (r) r.clear(); return e; })()`,
  );
  return events as { type: string; target: string; text?: string; timestamp: number }[];
}

/** 스크린리더 H키 모사: 현재 포커스 기준 다음/이전 제목으로 가상 포커스 이동(비포커스 헤딩엔 tabindex=-1 부여) */
const jumpHeadingJs = (dir: "next" | "prev") => `(() => {
  const dir = ${JSON.stringify(dir)};
  const hs = Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6,[role="heading"]')).filter((el) => el.getClientRects().length > 0);
  if (!hs.length) return false;
  const a = (document.activeElement && document.activeElement !== document.body && document.activeElement !== document.documentElement) ? document.activeElement : null;
  let target = null;
  if (!a) target = dir === 'next' ? hs[0] : hs[hs.length - 1];
  else if (dir === 'next') target = hs.find((h) => a.compareDocumentPosition(h) & Node.DOCUMENT_POSITION_FOLLOWING) || null;
  else { const before = hs.filter((h) => a.compareDocumentPosition(h) & Node.DOCUMENT_POSITION_PRECEDING); target = before.length ? before[before.length - 1] : null; }
  if (!target) return false;
  if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
  target.focus();
  target.scrollIntoView({ block: 'center' });
  return true;
})()`;

async function executeAction(page: Page, action: AgentAction, timeoutMs: number): Promise<string | undefined> {
  try {
    if (action.action === "press") await page.keyboard.press(action.key === "Space" ? "Space" : action.key);
    else if (action.action === "jumpHeading") {
      const moved = (await page.evaluate(jumpHeadingJs(action.direction))) as boolean;
      if (!moved) return action.direction === "next" ? "다음 제목이 없음" : "이전 제목이 없음";
    }
    else if (action.action === "type") await page.keyboard.type(action.text);
    else if (action.action === "click") await page.click(action.selector, { timeout: timeoutMs });
    else if (action.action === "fill") await page.fill(action.selector, action.text, { timeout: timeoutMs });
    await page.waitForTimeout(250); // live-region 반영 대기(간이 quiet window)
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message.split("\n")[0] : String(error);
  }
}

/** 과업 1회 실행 */
export async function runTask(
  browser: Browser,
  task: TaskDef,
  variant: Variant,
  config: ExperimentConfig,
  options: { model?: string; limits?: RunLimits; maxStepsOverride?: number } = {},
): Promise<RunResult> {
  const model = options.model ?? DEFAULT_MODEL;
  const limits = options.limits ?? DEFAULT_LIMITS;
  // Claude(Anthropic)는 ChatAnthropic 사용 — response_format(json_object) 미지원이라 프롬프트+파서에 의존.
  // 신형 OpenAI(gpt-5.6/5.5/o-series)는 temperature=0 미지원(기본값 1만) → 생략. 구형은 재현성 위해 0 유지.
  const isClaude = /^claude/.test(model);
  const forcesDefaultTemp = /^(gpt-5\.6|gpt-5\.5|o\d)/.test(model);
  const llm: Runnable = isClaude
    ? new ChatAnthropic({ model, temperature: 0, maxTokens: 2048 })
    : new ChatOpenAI({
        model,
        maxTokens: 2048,
        ...(forcesDefaultTemp ? {} : { temperature: 0 }),
      }).withConfig({ response_format: { type: "json_object" } });
  const system = buildSystemPrompt(config);

  const locale = task.locale ?? "ko-KR";
  const context = await browser.newContext({
    locale,
    extraHTTPHeaders: { "Accept-Language": `${locale},${locale.split("-")[0]};q=0.9` },
  });
  const page = await context.newPage();
  const maxSteps = options.maxStepsOverride ?? task.maxSteps ?? limits.maxSteps;
  const metrics: RunMetrics = {
    steps: 0, wallMs: 0, inputTokens: 0, outputTokens: 0, costUsd: 0,
    tabPresses: 0, silentActivations: 0, parseRetries: 0,
    keyPresses: 0, navKeyPresses: 0, shiftTabPresses: 0, mouseActions: 0, headingJumps: 0,
  };
  const trace: StepRecord[] = [];
  const history: string[] = [];
  let lastBelief: z.infer<typeof beliefSchema> | undefined;
  let lastAction: AgentAction | undefined;
  let lastExpect: string | undefined;
  let lastActionError: string | undefined;
  let lastObservationText = "";
  let lastUrl = "";
  let repeated = 0;
  let stopReason: RunResult["stopReason"] = "step-limit";
  let claimedSuccess: boolean | null = null;
  let doneReason: string | null = null;
  const startedAt = performance.now();

  try {
    await installRuntimeInstrumentation(page);
    await page.goto(startUrl(task, variant), { waitUntil: "domcontentloaded", timeout: 30_000 });

    while (metrics.steps < maxSteps) {
      metrics.steps += 1;
      const events = await withNavRetry(page, () => readEvents(page), []);
      const observation = await withNavRetry(
        page,
        () => buildObservation(page, config.perception, events),
        { text: "[관측 실패 — 페이지 전환 직후일 수 있음]", announcements: [], focusOnDocument: true },
      );
      // 실제 스크린리더 동작 모사: 페이지 이동 시 새 페이지 제목+본문 첫머리를 낭독
      const currentUrl = page.url();
      if (config.perception === "speech" && lastUrl && currentUrl !== lastUrl) {
        const intro = await withNavRetry(page, () => page.evaluate(
          `(() => { const t = (document.body.innerText || "").replace(/\\s+/g, " ").trim().slice(0, 150); return document.title + (t ? " — " + t : ""); })()`,
        ) as Promise<string>, "");
        observation.announcements = [`페이지 이동: ${intro}`, ...observation.announcements];
        observation.text = `[알림] 페이지 이동: ${intro}\n${observation.text}`;
      }
      lastUrl = currentUrl;
      if (lastAction && (lastAction.action === "press" && ["Enter", "Space"].includes(lastAction.key) || lastAction.action === "click")) {
        if (observation.announcements.length === 0) metrics.silentActivations += 1;
      }

      const userParts = [
        `[과업] ${task.instruction}`,
        history.length ? `[이력]\n${history.slice(-8).join("\n")}` : "[이력] (첫 스텝)",
      ];
      if (config.belief && lastBelief) userParts.push(`[이전 belief]\n${JSON.stringify(lastBelief, null, 0)}`);
      if (config.verifier && lastAction) {
        const actual = observation.announcements.length ? observation.announcements.join(" / ") : "(무음 — 변화 안내 없음)";
        userParts.push(`[검증] 직전 행동: ${JSON.stringify(lastAction)} / 기대: ${lastExpect ?? "(미선언)"} / 실제 알림: ${actual}`);
      }
      if (lastActionError) userParts.push(`[오류] 직전 행동 실패: ${lastActionError}`);
      userParts.push(`[관측]\n${observation.text}`);

      const userPrompt = userParts.join("\n\n");
      const parsed = await invokeWithRetry(llm, system, userPrompt, metrics);
      const response = parsed.response;
      trace.push({ step: metrics.steps, observation: observation.text, userPrompt, response, announcementsAfter: observation.announcements });

      if (!parsed.ok) { stopReason = "error"; doneReason = parsed.error ?? "LLM 응답 파싱 실패"; break; }
      if (config.keyboardOnly && (response.action.action === "click" || response.action.action === "fill")) {
        lastActionError = "이 설정에서는 마우스 행동(click/fill)을 쓸 수 없다";
        history.push(`${metrics.steps}: (거부) ${JSON.stringify(response.action)}`);
        continue;
      }
      if (response.action.action === "done") {
        stopReason = "done";
        claimedSuccess = response.action.taskCompleted;
        doneReason = response.action.reason;
        break;
      }
      // 진짜 멈춤만 잡는다: 같은 액션이라도 관측이 변하면(예: Tab 순회로 포커스 전진) 반복이 아님
      if (JSON.stringify(response.action) === JSON.stringify(lastAction) && observation.text === lastObservationText) {
        repeated += 1;
        if (repeated >= limits.maxRepeatedActions) { stopReason = "loop"; break; }
      } else repeated = 0;
      lastObservationText = observation.text;

      recordActionMetrics(metrics, response.action);
      lastActionError = await executeAction(page, response.action, limits.actionTimeoutMs);
      trace[trace.length - 1].actionError = lastActionError;
      lastAction = response.action;
      lastExpect = response.expect;
      lastBelief = response.belief ?? lastBelief;
      history.push(`${metrics.steps}: ${JSON.stringify(response.action)}${lastActionError ? " → 오류" : ""}`);
    }

    const success = await withNavRetry(page, () => checkOracle(page, task), false);
    metrics.wallMs = Math.round(performance.now() - startedAt);
    metrics.costUsd = costOf(model, metrics.inputTokens, metrics.outputTokens);
    return { taskId: task.id, variant, label: configLabel(config), config, model, success, claimedSuccess, doneReason, stopReason, metrics, trace };
  } finally {
    await context.close();
  }
}

/** 인간 프로파일(human_profile.py)과 동일 정의로 행동을 집계 */
function recordActionMetrics(metrics: RunMetrics, action: AgentAction): void {
  if (action.action === "press") {
    metrics.keyPresses += 1;
    if (action.key.includes("Tab") || action.key.startsWith("Arrow") || action.key === "Escape") {
      metrics.navKeyPresses += 1;
    }
    if (action.key === "Tab") metrics.tabPresses += 1;
    if (action.key === "Shift+Tab") { metrics.tabPresses += 1; metrics.shiftTabPresses += 1; }
  } else if (action.action === "jumpHeading") {
    metrics.keyPresses += 1;
    metrics.navKeyPresses += 1;
    metrics.headingJumps += 1;
  } else if (action.action === "type") {
    metrics.keyPresses += action.text.length;
  } else if (action.action === "click") {
    metrics.mouseActions += 1;
  } else if (action.action === "fill") {
    metrics.mouseActions += 1;
    metrics.keyPresses += action.text.length;
  }
}

async function invokeWithRetry(
  llm: Runnable,
  system: string,
  user: string,
  metrics: RunMetrics,
): Promise<{ ok: boolean; response: z.infer<typeof responseSchema>; error?: string }> {
  const fallback = { action: { action: "done", taskCompleted: false, reason: "응답 파싱 실패" } } as z.infer<typeof responseSchema>;
  let lastError = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    const messages = [
      { role: "system" as const, content: system },
      { role: "user" as const, content: attempt === 0 ? user : `${user}\n\n[형식 오류] ${lastError} — 스키마에 맞는 JSON 하나만 다시 출력하라.` },
    ];
    const result = await llm.invoke(messages);
    const usage = extractUsage(result as { usage_metadata?: { input_tokens?: number; output_tokens?: number } });
    metrics.inputTokens += usage.input;
    metrics.outputTokens += usage.output;
    const raw = typeof result.content === "string" ? result.content : JSON.stringify(result.content);
    try {
      const parsed = responseSchema.safeParse(normalizeResponse(JSON.parse(extractFirstJson(raw))));
      if (parsed.success) return { ok: true, response: parsed.data };
      lastError = parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ");
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      lastError = `${detail} | raw(300)=${raw.slice(0, 300)}`;
    }
    metrics.parseRetries += 1;
  }
  return { ok: false, response: fallback, error: lastError };
}

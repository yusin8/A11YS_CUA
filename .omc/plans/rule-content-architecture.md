# Plan: Rule Content-Driven Architecture + Branch Update

**Created:** 2026-07-12
**Scope:** 커밋/푸시 정리 + 규칙 콘텐츠 외부화 리팩터
**Estimated complexity:** MEDIUM

---

## Context

A11y-Agents의 user-agent 파이프라인은 키보드 접근성 규칙 5종(검사1~5)에 따라 결정론적 판정을 수행한다.
협업사(SNC Lab)가 규칙 문서를 계속 개정/추가할 예정(스크린리더 규칙, 시나리오 규칙 등)이므로,
**규칙이 개정될 때 코드 변경 없이(또는 최소한으로) 반영 가능한 콘텐츠 주도 구조**가 필요하다.

현재 상태:
- 미푸시 커밋 3개 (ada1e07, f63130c, 6ae6788) + 미커밋 파일 다수
- `app/api/annotations/` (untracked) 없이 push하면 6ae6788(주석 스크린샷)이 타 환경에서 404
- 공용 UI 파일(chat.tsx 등)은 선임 expert-agent 영역과 겹침

---

## RALPLAN-DR Summary

### Principles (5)

| # | Principle | Rationale |
|---|-----------|-----------|
| P1 | **결정론적 판정 유지** | 판정은 코드가 수행 -- LLM 판정 금지. 기존 아키텍처 원칙 불변. |
| P2 | **패리티(회귀 제로)** | 리팩터 전후 koref 진단 수치 동일해야 함. A11y-Agents 자체 스모크(`scripts/smoke.ts`) 14/14 통과. |
| P3 | **evaluate 문자열 제약 존중** | dom_analyzer의 브라우저 코드는 문자열 유지. 파라미터 주입은 JSON.stringify 삽입만 허용. |
| P4 | **콘텐츠-알고리즘 경계 명확화** | "무엇을 검사하는가"(대상 목록, 임계값, 라벨)는 콘텐츠. "어떻게 판정하는가"(알고리즘)는 코드. 알고리즘까지 외부화는 과설계. |
| P5 | **선임 영역 최소 침범** | 공용 UI 변경은 분리 커밋으로 리뷰/리버트 가능하게. |

### Decision Drivers (Top 3)

| # | Driver | Weight |
|---|--------|--------|
| D1 | **규칙 개정 시 코드 변경 최소화** | 핵심 목표. 협업사 담당자가 JSON/md 편집만으로 반영 가능해야. |
| D2 | **기존 인터페이스(RuleDef, KEYBOARD_RULES) 호환** | 하위 소비자(tools.ts, judges, prompts.ts)의 import 변경 최소화. |
| D3 | **빌드 안전성** | Next.js 빌드(tsc + next build) 통과, 런타임 fs.readFileSync 안정성. |

### Viable Options

#### Option A: JSON 카탈로그 + 파라미터 파일 분리 (SELECTED)

규칙 카탈로그(RuleDef[])를 `rules/data/keyboard-rules.json`으로, 검사별 파라미터(임계값, 대상 목록)를 `rules/data/check{N}-params.json`으로 분리. TS 로더가 fs.readFileSync + JSON.parse + 인메모리 캐시로 읽어 기존 `KEYBOARD_RULES` 인터페이스를 그대로 노출.

| Pros | Cons |
|------|------|
| JSON은 비개발자도 편집 가능 | 파일 2~3개 추가 |
| 타입 검증을 zod 스키마로 로드 시 수행 가능 | JSON에 주석 불가 (JSONC 또는 별도 문서로 보완) |
| 빌드·재시작 없이 반영 (mtime 핫리로드) | fs 접근이 서버리스 환경에서 제약될 수 있음 (현재 self-host이므로 해당 없음) |
| RuleDef 인터페이스 변경 0 | -- |

#### Option B: Markdown frontmatter 단일 소스

각 검사를 `rules/docs/check{N}.md`로 만들고 YAML frontmatter에 파라미터, 본문에 규칙 설명. gray-matter 파서로 로드.

| Pros | Cons |
|------|------|
| 협업사 규칙 md와 형태 유사 | gray-matter 의존성 추가 |
| 한 파일에 설명+파라미터 공존 | frontmatter 중첩 구조(배열, Set)가 장황 |
| -- | 파싱 오류 디버깅 어려움 |
| -- | 기존 `키보드-규칙-정의.md`와 이중 관리 가능성 |

#### Option C: 현행 유지 + 문서만 보강

TS 코드 그대로 두고 RULES.md에 "어디를 수정하면 되는지" 문서화.

| Pros | Cons |
|------|------|
| 변경량 0 | 규칙 개정 시 매번 TS 코드 수정 + 빌드 필요 |
| -- | 비개발자가 규칙 업데이트 불가 |
| -- | 검사3/5/스크린리더 추가 시 산발적 수정 위치 증가 |

**Invalidation:** Option C는 D1(코드 변경 최소화)을 충족하지 못해 기각. Option B는 SPEC2_NATIVE 같은 Set이나 임계값 배열을 frontmatter로 표현하면 가독성이 떨어지고, gray-matter 의존성 추가 대비 이점이 부족해 기각.

**Decision:** Option A (JSON 카탈로그 + 파라미터 파일)

**Why:** JSON은 구조화된 데이터에 자연스럽고, zod로 로드 시 타입 검증이 가능하며, 기존 RuleDef 인터페이스를 변경 없이 유지할 수 있다. 협업사 담당자가 JSON 편집·저장만으로 반영(핫리로드 — 운영 중 주기 업데이트 전제).

---

## Work Objectives

1. 미커밋/미푸시 코드를 feature/user-agent 브랜치에 안전하게 커밋 + 푸시
2. 규칙 카탈로그와 검사 파라미터를 JSON 파일로 외부화
3. 런타임 로더를 구현하여 기존 인터페이스(KEYBOARD_RULES, SPEC2_NATIVE 등) 호환 유지
4. 미구현 규칙(검사3/5/스크린리더)의 자리표시(placeholder) 구조 확보
5. 규칙 업데이트 절차 문서(RULES.md) 작성

---

## Guardrails

### Must Have
- koref 실측 결과가 리팩터 전과 동일 (회귀 0)
- tsc --noEmit 통과
- npm run build 통과
- A11y-Agents 자체 스모크(`scripts/smoke.ts`) 14/14 통과
- `app/api/annotations/` 라우트가 커밋에 포함
- dom_analyzer.ts의 evaluate 문자열 유지 (JSON.stringify 삽입만)

### Must NOT Have
- RuleDef 인터페이스 필드 변경
- 새 npm 의존성 추가 (zod는 이미 있음)
- LLM 기반 판정 도입
- dom_analyzer evaluate 코드를 TS 함수로 전환
- 판정 알고리즘(contrast 계산, detectMethods 등)을 JSON으로 외부화

---

## Task Flow

### Phase 0: 커밋 + 푸시 정리

### Phase 1: 규칙 콘텐츠 외부화 (JSON 파일 + 로더)

### Phase 2: 파라미터 주입 (judges + crawler)

### Phase 3: 검증 + 문서

---

## Detailed TODOs

### Step 0: 커밋 + 푸시 정리

**0-1. annotations 라우트 커밋** (user-agent 전용)
- `git add app/api/annotations/`
- 커밋 메시지: `feat(user-agent): add annotation screenshot serving route`
- AC: `app/api/annotations/` 디렉토리가 커밋에 포함. 6ae6788 기능이 타 환경에서 404 없이 동작.

**0-2. 공용 UI 파일 분리 커밋** (선임 영역 겹침 -- 리뷰/리버트 가능하게)
- 대상: `components/chat.tsx`, `components/ai-elements/conversation.tsx`, `components/audit-report.tsx` (untracked -- `git add` 필요), `components/chat-history.tsx`
- `git add components/audit-report.tsx` (untracked 파일이므로 명시적 add 필수)
- 커밋 메시지: `feat(user-agent): wire report panel, scroll fix, audit badges, new-chat nav`
- AC: 공용 UI 변경이 단일 커밋으로 분리되어 `git revert <hash>` 한 번으로 롤백 가능.
- push 후 선임에게 공용 UI 변경 커밋 해시를 공유하여 expert-agent 브랜치와의 충돌 가능성을 사전 고지한다.

**0-3. page.tsx force-dynamic 커밋**
- 대상: `app/(main)/user/page.tsx`, `app/(main)/expert/page.tsx`
- 커밋 메시지: `fix: force-dynamic for user/expert pages (new conversation bug)`
- AC: 두 파일의 force-dynamic 설정이 커밋에 포함.

**0-4. .gitignore 커밋**
- `.gstack/` 추가. 별도 chore 커밋으로 분리.
- 커밋 메시지: `chore: add .gstack to .gitignore`

**0-5. 푸시**
- `git push origin feature/user-agent`
- AC: `git log origin/feature/user-agent..HEAD`가 empty.

### Step 1: JSON 데이터 파일 생성

**파일 레이아웃:**
```
lib/agents/user/rules/
  data/
    keyboard-rules.json      # RuleDef[] 카탈로그
    check2-params.json        # SPEC2_NATIVE 목록
    check4-params.json        # 포커스 표시기 임계값
    method-labels.json        # METHOD_LABELS (a~h)
  keyboard_rules.ts           # 로더 (기존 export 시그니처 유지)
```

**keyboard-rules.json 스키마:**
```jsonc
{
  "meta": {
    "version": "2026-07-12.1",   // 운영 규약: 날짜.차수 — 업데이트마다 갱신 (보고서에 스탬프됨)
    "updatedAt": "2026-07-12"
  },
  "rules": [
    {
      "id": "검사1",
      "title": "모든 기능은 키보드로 조작할 수 있어야 한다",
      "reference": "SNC Lab 사용자 규칙 · KWCAG 2.2 연계",
      "target": "기능이 있는 요소 — ...",
      "criterion": "① 마우스 동작을 키보드로 ...",
      "note": "작성 중 — ..."
    }
  ]
}
```
> **운영 보강**: meta.version은 "이 진단이 어떤 규칙 버전으로 판정됐는지"를 보고서에 남기기 위한 필드.
> 주기 업데이트 시 버전 미갱신은 rules:check(Step 3-F)가 경고한다(updatedAt < 파일 mtime 날짜).

**check2-params.json 스키마:**
```jsonc
{
  "nativeInteractiveKinds": [
    "a-href", "area-href", "audio-controls", "button", "summary",
    "embed", "iframe", "img-usemap", "input", "select", "textarea",
    "video-controls", "contenteditable"
  ]
}
```

**check4-params.json 스키마:**
```jsonc
{
  "contrastMin": 3,
  "scaleChangeMin": 2.6,
  "rotationChangeMin": 2,
  "clipSidesMin": 3,
  "effectiveThicknessMin": 2,
  "uaMinThickness": 2
}
```

**method-labels.json 스키마:**
```jsonc
{
  "a": "사용자 에이전트 기본 초점 표시기",
  "b": "단색 윤곽선(outline/border/box-shadow)",
  "c": "텍스트 밑줄",
  "d": "배경 생성",
  "e": "그래디언트",
  "f": "확대/축소",
  "g": "회전",
  "h": "콘텐츠 추가/제거"
}
```

**미구현 규칙 자리표시:**
- keyboard-rules.json에 검사3, 검사5 엔트리는 현재와 동일하게 포함 (note 필드로 "작성 중"/"시작 전" 표시)
- 향후 스크린리더 규칙은 `data/screenreader-rules.json` 파일을 추가하고 로더에 카테고리 분기를 넣는 방식으로 확장

AC:
- 4개 JSON 파일이 `lib/agents/user/rules/data/`에 존재
- 각 파일이 유효한 JSON이고, 기존 TS 하드코딩 값과 1:1 대응

### Step 1.5: A11y-Agents 자체 스모크 스크립트 신설

**배경:** 기존 smoke 14케이스는 별도 파이프라인 레포(`/home/ys/workspace/user-agent/tests/smoke.ts`)에만 존재하며, LangGraph graph를 import하므로 A11y-Agents에서 직접 재사용 불가. 리팩터 패리티 검증을 위해 A11y-Agents 자체 스모크가 필요하다.

**파일:** `scripts/smoke.ts` (신규)

**방식:**
- 파이프라인 smoke의 합성 픽스처 HTML(트랩, iframe, 이미지맵, 검사4 대비케이스 포함)을 `scripts/fixtures/` 디렉토리에 이식
- LangGraph 대신 `lib/agents/user`의 모듈을 직접 호출:
  `analyzeDOM` -> `captureKeyboardNav` -> `judges/check1(checkSub1)` / `judges/check2(selectCheck2Targets, judgeAccess, judgeEscape)` / `judges/check4(judgeIndicators)` -> `captureFocusIndicators`
- 동일한 14개 기대 판정(통과/실패/권고 수)을 assert
- page.evaluate 문자열 제약은 이미 준수되어 tsx 안전

**실행:** `npx tsx scripts/smoke.ts` (tsx v4.23.0 확인됨 -- npx 경유로 devDependency 추가 불필요)

**AC:** `npx tsx scripts/smoke.ts` 실행 시 "14/14 passed" 출력. 1건이라도 실패하면 비제로 exit code.

### Step 2: 로더 구현 + 기존 export 유지

**수정 대상: `lib/agents/user/rules/keyboard_rules.ts`**

변경 전:
```ts
export const KEYBOARD_RULES: RuleDef[] = [ /* 하드코딩 배열 */ ];
export const KEYBOARD_RULE_MAP: Record<string, RuleDef> = ...;
```

변경 후:
```ts
import fs from "fs";
import path from "path";
import { z } from "zod";
import type { RuleDef } from "../types";

// Next 16 Turbopack 번들에서 __dirname은 .next/server를 가리켜 next start에서 크래시.
// 기존 코드베이스 패턴(tools.ts:42,231, annotations route:18)과 동일하게 process.cwd() 사용.
const DATA_DIR = path.resolve(process.cwd(), "lib/agents/user/rules/data");

function loadJson<T>(filename: string, schema: z.ZodType<T>): T {
  const filepath = path.join(DATA_DIR, filename);
  let raw: string;
  try {
    raw = fs.readFileSync(filepath, "utf-8");
  } catch (err: any) {
    if (err.code === "ENOENT") {
      throw new Error(
        `규칙 데이터 파일 누락: ${filepath}\n` +
        `self-host(next start) 전제로 프로젝트 루트 기준 경로를 사용합니다.\n` +
        `배포 형태 변경 시 lib/agents/user/rules/RULES.md 참조.`
      );
    }
    throw err;
  }
  const parsed = JSON.parse(raw);
  const result = schema.safeParse(parsed);
  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `  ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    throw new Error(`규칙 데이터 검증 실패 [${filename}]:\n${issues}`);
  }
  return result.data;
}

// ── zod 스키마 정의 ────────────────────────────────
const RuleDefSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  reference: z.string(),
  target: z.string(),
  criterion: z.string(),
  note: z.string().optional(),
});

const Check2ParamsSchema = z.object({
  nativeInteractiveKinds: z.array(z.string().min(1)).nonempty(),
});

const Check4ParamsSchema = z.object({
  contrastMin: z.number().positive(),
  scaleChangeMin: z.number().positive(),
  rotationChangeMin: z.number().positive(),
  clipSidesMin: z.number().int().positive(),
  effectiveThicknessMin: z.number().positive(),
  uaMinThickness: z.number().positive(),
});

const MethodLabelsSchema = z.record(z.string(), z.string());
```

> **운영 보강 — 핫리로드(무중단 반영)**: 운영 중 주기 업데이트가 전제이므로 "모듈 로드 시점 1회 로드(재시작 필요)"가 아니라
> **mtime 기반 캐시 무효화**를 사용한다. 매 접근 시 `fs.statSync(...).mtimeMs`를 비교해 파일이 바뀌었을 때만 재로드
> (stat 비용은 µs 단위 — 진단 1회당 호출 수십 회 수준이라 무시 가능). **서버 재시작 없이** 다음 진단부터 새 규칙이 적용된다.
> 이에 따라 `KEYBOARD_RULES` const 대신 getter 함수로 전환한다 — Architect 검증 결과 소비자는 tools.ts 1곳(import 1줄)뿐이라 전환 비용 ~0.

**실제 구현 방향:**
```ts
const CatalogSchema = z.object({
  meta: z.object({ version: z.string().min(1), updatedAt: z.string().min(1) }),
  rules: z.array(RuleDefSchema).nonempty(),
});

// mtime 캐시: 파일이 바뀐 경우에만 재로드 (핫리로드 — 재시작 불필요)
const cache = new Map<string, { mtimeMs: number; data: unknown }>();
function loadJsonCached<T>(filename: string, schema: z.ZodType<T>): T {
  const filepath = path.join(DATA_DIR, filename);
  const mtimeMs = fs.statSync(filepath).mtimeMs;
  const hit = cache.get(filename);
  if (hit && hit.mtimeMs === mtimeMs) return hit.data as T;
  const data = loadJson(filename, schema);   // 기존 zod 검증 로더 재사용
  cache.set(filename, { mtimeMs, data });
  return data;
}

export function getKeyboardRules(): RuleDef[] {
  return loadJsonCached("keyboard-rules.json", CatalogSchema).rules;
}
export function getKeyboardRuleMap(): Record<string, RuleDef> {
  return Object.fromEntries(getKeyboardRules().map((r) => [r.id, r]));
}
/** 현재 규칙 버전 — 진단 세션 스탬프·보고서 표기용 */
export function getRulesVersion(): string {
  return loadJsonCached("keyboard-rules.json", CatalogSchema).meta.version;
}
export function getCheck2Params() {
  return loadJsonCached("check2-params.json", Check2ParamsSchema);
}
export function getCheck4Params() {
  return loadJsonCached("check4-params.json", Check4ParamsSchema);
}
export function getMethodLabels() {
  return loadJsonCached("method-labels.json", MethodLabelsSchema);
}
```

주의: 핫리로드로 인해 **잘못된 JSON은 기동 시가 아니라 다음 로드 시점**(다음 진단의 load_keyboard_rules 등)에서 에러가 된다.
이때도 zod 에러(파일·필드 명시)가 도구 결과로 표면화되어 원인 파악이 즉시 가능. 배포 전 차단은 rules:check(Step 3-F)가 담당.

AC:
- tools.ts의 소비 지점 1곳을 `KEYBOARD_RULES` import → `getKeyboardRules()` 호출로 변경 (그 외 소비자 없음 — Architect 검증)
- `loadKeyboardRules` 도구 출력이 기존과 동일
- 로더 경로가 `process.cwd()` 기준 (기존 코드베이스 패턴과 일치)
- JSON 파일 누락 시 명확한 에러 메시지 (ENOENT -> 가이드 포함 에러)
- 잘못된 JSON(음수 임계값, 빈 배열, 필수 필드 누락 등) 주입 시 어떤 파일/어떤 필드가 잘못됐는지 담은 명확한 zod 에러
- **핫리로드**: 서버 재시작 없이 JSON 수정 → 다음 진단에 반영 (Step 4-4에서 실측)

### Step 3: 파라미터 주입 (judges + crawler)

**3-A. check2.ts -- SPEC2_NATIVE 외부화**

변경 전 (check2.ts:8-11):
```ts
const SPEC2_NATIVE = new Set(["a-href", "area-href", ...]);
```

변경 후 (⚠️ 핫리로드 일관성: **모듈 상단 const 금지** — 상단에서 고정하면 프로세스 수명 동안 갱신이 안 돼 핫리로드가 무력화된다. 함수 내부에서 getter 호출):
```ts
import { getCheck2Params } from "../rules/keyboard_rules";

export function selectCheck2Targets(elements: InteractiveElement[]): InteractiveElement[] {
  const SPEC2_NATIVE = new Set(getCheck2Params().nativeInteractiveKinds); // 호출 시점 로드(mtime 캐시라 비용 ~0)
  ...
}
```

`getCheck2Params()`는 Step 2 로더에서 zod 스키마(`Check2ParamsSchema`)와 함께 이미 정의됨.
Step 3-B(crawler/focus_indicator.ts)도 동일 원칙 — `const P = getCheck4Params()`를 모듈 상단이 아니라 **judge()/captureFocusIndicators() 함수 진입부**에서 호출.

AC:
- `selectCheck2Targets()` 출력이 기존과 동일.
- check2-params.json의 nativeInteractiveKinds 목록이 dom_analyzer.ts 문자열 내 nativeKindOf 함수의 반환값 집합과 일치함을 확인 (이중 관리 동기화 검증).

**3-B. focus_indicator.ts -- 임계값 + METHOD_LABELS 외부화**

수정 지점 (총 10곳의 매직넘버 -- contrastMin 5곳 포함):
| 파일:라인 | 현재 값 | JSON 키 | 방식 |
|-----------|---------|---------|------|
| crawler/focus_indicator.ts:254 | `c < 3` | `contrastMin` | a (UA 기본) |
| crawler/focus_indicator.ts:289 | `c < 3` | `contrastMin` | b (윤곽선) |
| crawler/focus_indicator.ts:300-302 | `c >= 3` | `contrastMin` | c (텍스트 밑줄) |
| crawler/focus_indicator.ts:307-309 | `c >= 3` | `contrastMin` | d (배경 생성) |
| crawler/focus_indicator.ts:314 | `contrast(...) >= 3` | `contrastMin` | e (그래디언트) |
| crawler/focus_indicator.ts:324 | `rate >= 2.6` | `scaleChangeMin` | f (확대/축소) |
| crawler/focus_indicator.ts:330 | `d >= 2` | `rotationChangeMin` | g (회전) |
| crawler/focus_indicator.ts:243 | `visibleSides < 3` | `clipSidesMin` | clip 공용 |
| crawler/focus_indicator.ts:245 | `effective < 2` | `effectiveThicknessMin` | area 공용 |
| crawler/focus_indicator.ts:259 | `Math.max(..., 2)` | `uaMinThickness` | a (UA 보정) |

**주의:** contrastMin은 방식 a/b/c/d/e 총 5곳에서 사용된다. 일부만 외부화하면 방식별 임계값 불일치(예: a/b만 4.5, c/d/e는 3)가 발생하므로 반드시 5곳 전부를 P.contrastMin으로 통일해야 한다.

변경 후 (⚠️ 핫리로드 일관성 — 모듈 상단 const 금지, 판정 함수 진입부에서 getter 호출):
```ts
import { getCheck4Params, getMethodLabels } from "../rules/keyboard_rules";

function judge(xp: string, before: Snap | null, after: Snap | null): FocusIndicatorResult {
  const P = getCheck4Params();              // 호출 시점 로드 (mtime 캐시 — 비용 ~0)
  const METHOD_LABELS = getMethodLabels();
  ...
}
```

이후 `judgeMethod2` 내부 (P를 인자로 전달하거나 동일하게 getter 호출):
```ts
if (c < P.contrastMin) return { pass: false, why: `...${c.toFixed(2)}:1 < ${P.contrastMin}:1` };
```

AC:
- 모든 임계값이 JSON에서 읽혀 코드에 매직넘버 0개
- contrastMin이 방식 a/b/c/d/e 5곳 전부에서 P.contrastMin으로 참조됨 (grep 확인: `grep -n "contrastMin\|< 3\|>= 3\|>=3" crawler/focus_indicator.ts` 결과에 하드코딩 0건)
- METHOD_LABELS가 JSON에서 로드
- 기존 판정 결과와 동일 (koref 패리티)

**3-C. dom_analyzer.ts -- 변경 없음 (의도적)**

dom_analyzer의 `nativeKindOf`, `exclusionOf` 함수는 브라우저 evaluate 문자열 내부에 있어 Node.js 모듈 시스템으로 주입이 불가능하다. tsx __name 주입 제약도 있다.

이 부분은 **코드로 유지**하되, RULES.md에 다음을 명시한다:
- dom_analyzer의 대상 선별/제외 로직을 변경하려면 해당 문자열 내 nativeKindOf / exclusionOf 함수를 직접 수정해야 함
- **이중 관리 주의:** SPEC2_NATIVE(check2-params.json의 nativeInteractiveKinds)와 dom_analyzer 문자열 내 nativeKindOf 함수가 동일한 네이티브 대화형 콘텐츠 목록을 각각 관리함 -- 한쪽 수정 시 반드시 다른 쪽도 동기화할 것

향후 필요 시 JSON.stringify로 파라미터 배열을 문자열에 삽입하는 확장이 가능하지만, 현 시점에서는 과설계이므로 보류.

AC: dom_analyzer.ts 변경 0줄.

**3-D. next.config.ts -- standalone 출력 시 JSON 누락 방지 (예방적 하드닝)**

next.config.ts에 `outputFileTracingIncludes` 설정을 추가하여, 향후 standalone 빌드로 전환해도 규칙 JSON 파일이 출력에 포함되도록 한다.

```ts
// next.config.ts
outputFileTracingIncludes: {
  "/api/*": ["./lib/agents/user/rules/data/*"],
},
```

AC: next.config.ts에 해당 설정이 존재. `npm run build` 통과.

**3-E. 진단 세션 규칙 버전 스탬프 (운영 보강 — 추적성)**

주기 업데이트 운영에서는 "이 보고서가 어떤 규칙 버전으로 판정됐는지"가 없으면 시점 간 비교가 불가능하다
(수치 변화가 사이트 변화인지 규칙 변화인지 구분 불가).

- `session.ts`: Session에 `ruleVersion?: string` 추가. `openPage()`(진단 시작)에서 `s.ruleVersion = getRulesVersion()` 스탬프.
- `tools.ts` write_report: payload에 `ruleVersion: s.ruleVersion` 포함. 또한 보고 시점의 `getRulesVersion()`과 비교해
  다르면 결과 텍스트에 `"⚠️ 진단 도중 규칙이 변경됨(시작 vX → 종료 vY) — 재진단 권장"` 명시(핫리로드의 유일한 엣지를 감지 가능하게).
- AC: write_report JSON에 ruleVersion 필드 존재. 진단 중 버전 변경 시 경고 문구 출력(실측: 진단 도중 JSON version 수정으로 재현).

**3-F. rules:check 스크립트 (운영 보강 — 배포 전 검증 게이트)**

- 신규: `scripts/rules-check.ts` — 4개 JSON을 zod 스키마로 전부 검증 + 현재 version/updatedAt 출력 + (검사2 목록이 dom_analyzer 문자열 내 nativeKindOf 반환값들과 일치하는지 문자열 포함 검사로 경고).
- `package.json` scripts에 `"rules:check": "tsx scripts/rules-check.ts"` 추가.
- 운영 업데이트 절차(RULES.md 8장): **JSON 편집 → `npm run rules:check`(통과 확인) → 저장만 하면 끝(핫리로드)** → 다음 진단 보고서의 ruleVersion으로 적용 확인. 실패 시 롤백 = `git revert`(data/ 파일은 git 추적).
- AC: 정상 JSON에서 exit 0 + 버전 출력. 음수 임계값 주입 시 exit 1 + 파일·필드 명시 에러.

### Step 4: 검증

**4-1. 정적 검증**
```bash
npx tsc --noEmit
npm run build
```
AC: 에러 0.

**4-2. A11y-Agents 자체 스모크 (`scripts/smoke.ts`) 14/14**
- `npx tsx scripts/smoke.ts` 실행
- Step 1.5에서 신설한 스크립트가 합성 픽스처 HTML에 대해 analyzeDOM -> judges 파이프라인을 직접 호출하여 14개 기대 판정을 assert
AC: "14/14 passed" 출력, exit code 0.

**4-3. koref 실측 패리티**
- 리팩터 전: koref 사이트에 전체 진단 실행, 결과(통과/실패/권고 수) 기록
- 리팩터 후: 동일 사이트에 동일 진단 실행
AC: 통과/실패/권고 수가 **동일**.

**4-4. 핫리로드 실측 (운영 시나리오 — 재시작 없이)**
- 서버를 **켜둔 채로** check4-params.json의 `contrastMin`을 `4`로, keyboard-rules.json의 `meta.version`을 올려 저장
- `npm run rules:check` 통과 확인 → 새 진단 실행
- 기존에 3:1~4:1 사이로 통과하던 요소가 실패로 나오는지 + 보고서 `ruleVersion`이 새 버전인지 확인
- 값·버전 복원 후 재진단 → 원래 판정·버전으로 복귀 확인
AC: **서버 재시작 없이** JSON 수정만으로 판정 기준·보고서 버전이 변경됨을 실측 확인 (운영 업데이트 절차 전체 리허설).

### Step 5: RULES.md 문서 작성

**위치:** `lib/agents/user/rules/RULES.md`

**목차:**
1. 개요 -- 콘텐츠 주도 구조 설명
2. 파일 레이아웃 (`data/` 디렉토리 구조)
3. 규칙 카탈로그 수정 방법 (keyboard-rules.json 편집 가이드)
4. 검사 파라미터 수정 방법 (check2-params.json, check4-params.json)
5. 새 규칙 범주 추가 방법 (스크린리더 규칙 등)
6. 코드 수정이 필요한 경우 (dom_analyzer 대상 선별/제외는 코드 수정 필요 + SPEC2_NATIVE(check2-params.json)와 dom_analyzer 문자열 내 nativeKindOf가 이중 관리됨 -- 한쪽 수정 시 반드시 동기화할 것, 새 판정 알고리즘)
7. 검증 체크리스트 (tsc, build, `npx tsx scripts/smoke.ts` 14/14, koref 패리티)
8. **운영 업데이트 절차 (주기 업데이트 워크플로)** — 편집 → `npm run rules:check` → 저장(핫리로드, 재시작 불필요) → 다음 진단 ruleVersion으로 확인 · 버전 규약(날짜.차수) · 롤백(`git revert`) · 진단 도중 수정 주의(스탬프가 감지·경고)

AC: 문서가 존재하고, 비개발자가 읽고 JSON 편집으로 규칙 세부 수정 가능한 수준. 운영 절차 8장 포함.

### Step 6: 최종 커밋 + 푸시

- 커밋 메시지: `refactor(user-agent): extract rule catalog & judge params to JSON (content-driven)`
- `git push origin feature/user-agent`
AC: 모든 변경이 원격에 반영.

---

## Risks & Mitigations

| Risk | Impact | Mitigation |
|------|--------|------------|
| **JSON 로드 경로 오류** (Next 16 Turbopack __dirname 변환) | 런타임 crash | `path.resolve(process.cwd(), "lib/agents/user/rules/data")` 확정 -- 기존 코드베이스 패턴(tools.ts:42,231)과 동일. 로더에 ENOENT 방어 체크 포함(가이드 메시지 출력). |
| **공용 UI 커밋이 선임 PR과 충돌** | merge conflict | 분리 커밋(Step 0-2)으로 리버트 가능. push 후 선임에게 커밋 해시 공유. |
| **SPEC2_NATIVE ↔ dom_analyzer nativeKindOf 이중 관리** | 목록 불일치로 대상 선별/판정 결과 괴리 | RULES.md 6장에 동기화 의무 명시. Step 3-A AC에 dom_analyzer와 목록 일치 확인 포함. 향후 dom_analyzer 파라미터화(JSON.stringify 삽입) 검토 시 해소 가능. |
| **koref 패리티 실패** | 회귀 | Step 4-3에서 전/후 비교. 실패 시 JSON 값과 기존 하드코딩 값 diff로 원인 특정. |
| **JSON 편집 오류** (음수 임계값, 빈 배열, 필수 필드 누락 등) | 서버 기동 크래시 또는 판정 왜곡 | Step 2 로더에 zod 스키마 검증 내장(RuleDefSchema, Check2ParamsSchema, Check4ParamsSchema) -- 어떤 파일/어떤 필드가 잘못됐는지 명시적 에러로 서버 기동 즉시 실패. |
| **standalone 빌드 시 JSON 파일 누락** | 런타임 crash | next.config.ts에 outputFileTracingIncludes 설정(Step 3-D). |
| **서버리스 전환 시 fs.readFileSync 불가** | 향후 이슈 | 현재 self-host이므로 해당 없음. 전환 시 JSON import assertion 또는 빌드 타임 번들로 대응 (RULES.md에 기록). |
| **진단 도중 규칙 파일 수정** (핫리로드 엣지) | 한 진단 안에서 신·구 기준 혼재 가능 | 진단 시작 시 ruleVersion 스탬프(3-E) → write_report에서 버전 불일치 감지 시 경고+재진단 권장. RULES.md 8장에 "진단 진행 중 수정 금지" 절차 명시. |
| **핫리로드로 인한 검증 시점 이동** (기동 시 → 다음 로드 시) | 잘못된 JSON이 기동을 막지 않음 | 배포 전 게이트는 `npm run rules:check`(3-F)가 담당. 로드 시 zod 에러는 도구 결과로 즉시 표면화. |

---

## ADR (Architectural Decision Record)

**Decision:** 규칙 카탈로그와 검사 파라미터를 JSON 파일로 외부화하고, TS 로더로 기존 인터페이스를 유지한다.

**Drivers:** D1(규칙 개정 시 코드 변경 최소화), D2(기존 인터페이스 호환), D3(빌드 안전성).

**Alternatives considered:**
- Option B (md frontmatter): 복합 데이터 구조 표현이 장황하고 파서 의존성 추가 필요.
- Option C (현행 유지): 규칙 개정 때마다 TS 수정 + 빌드 필수로, 핵심 목표 D1을 충족하지 못함.

**Why chosen:** JSON은 구조화된 파라미터에 자연스럽고, zod 검증이 가능하며, RuleDef 인터페이스 변경이 0이다. 비개발자도 편집 가능.

**Consequences:**
- 규칙 세부 수정(제목, 대상, 임계값 등)은 JSON 편집만으로 반영 — **핫리로드(mtime 캐시), 서버 재시작 불필요** (운영 보강)
- 모든 보고서에 규칙 버전(ruleVersion) 스탬프 — 시점 간 진단 비교 가능, 진단 중 변경은 감지·경고 (운영 보강)
- 업데이트 절차 = 편집 → `npm run rules:check` → 저장. 롤백 = git revert (운영 보강)
- 새 판정 알고리즘(검사3/5) 추가는 여전히 TS 코드 작성 필요 (의도적 경계)
- dom_analyzer 내 대상 선별 로직은 코드로 남음 (evaluate 문자열 제약)

**Follow-ups:**
- 검사3/5 규칙 확정 시 `data/keyboard-rules.json` 업데이트 + 신규 judge 파일 생성
- 스크린리더 규칙 추가 시 `data/screenreader-rules.json` + 로더 확장
- dom_analyzer 파라미터 주입이 필요해지면 JSON.stringify 삽입 방식 검토

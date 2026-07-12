import fs from "fs";
import path from "path";
import { z } from "zod";
import type { RuleDef } from "../types";

/**
 * 키보드 접근성 규칙 카탈로그 · 판정 파라미터 로더 (콘텐츠 주도 구조).
 *
 * 규칙의 "내용"(카탈로그 문구, 대상 목록, 임계값, 라벨)은 data/*.json 에 있고,
 * 협업사 규칙 개정 시 JSON 편집·저장만으로 반영된다 — mtime 기반 캐시라
 * 서버 재시작 없이 다음 로드부터 적용(핫리로드). 판정 "알고리즘"은 코드에 남는다.
 * 절차·스키마는 rules/RULES.md 참조. 배포 전 검증: `npm run rules:check`.
 */

// Next 번들에서 __dirname은 .next/server를 가리키므로 process.cwd() 기준 고정
// (기존 패턴: tools.ts의 skills 경로, annotations 라우트와 동일)
const DATA_DIR = path.resolve(process.cwd(), "lib/agents/user/rules/data");

function loadJson<T>(filename: string, schema: z.ZodType<T>): T {
  const filepath = path.join(DATA_DIR, filename);
  let raw: string;
  try {
    raw = fs.readFileSync(filepath, "utf-8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      throw new Error(
        `규칙 데이터 파일 누락: ${filepath}\n` +
          `self-host(next start) 전제로 프로젝트 루트 기준 경로를 사용합니다. ` +
          `배포 형태 변경 시 lib/agents/user/rules/RULES.md 참조.`
      );
    }
    throw err;
  }
  const result = schema.safeParse(JSON.parse(raw));
  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `  ${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("\n");
    throw new Error(`규칙 데이터 검증 실패 [${filename}]:\n${issues}`);
  }
  return result.data;
}

// mtime 캐시: 파일이 바뀐 경우에만 재로드 → 서버 재시작 없이 규칙 업데이트 반영
const cache = new Map<string, { mtimeMs: number; data: unknown }>();
function loadJsonCached<T>(filename: string, schema: z.ZodType<T>): T {
  const mtimeMs = fs.statSync(path.join(DATA_DIR, filename)).mtimeMs;
  const hit = cache.get(filename);
  if (hit && hit.mtimeMs === mtimeMs) return hit.data as T;
  const data = loadJson(filename, schema);
  cache.set(filename, { mtimeMs, data });
  return data;
}

// ── zod 스키마 ───────────────────────────────────────────────────────────────
const RuleDefSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  reference: z.string(),
  target: z.string(),
  criterion: z.string(),
  note: z.string().optional(),
});

const CatalogSchema = z.object({
  meta: z.object({ version: z.string().min(1), updatedAt: z.string().min(1) }),
  rules: z.array(RuleDefSchema).nonempty(),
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

export type Check2Params = z.infer<typeof Check2ParamsSchema>;
export type Check4Params = z.infer<typeof Check4ParamsSchema>;

// ── 공개 getter (호출 시점 로드 — 핫리로드 일관성 위해 모듈 상단 const 금지) ──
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

export function getCheck2Params(): Check2Params {
  return loadJsonCached("check2-params.json", Check2ParamsSchema);
}

export function getCheck4Params(): Check4Params {
  return loadJsonCached("check4-params.json", Check4ParamsSchema);
}

export function getMethodLabels(): Record<string, string> {
  return loadJsonCached("method-labels.json", MethodLabelsSchema);
}

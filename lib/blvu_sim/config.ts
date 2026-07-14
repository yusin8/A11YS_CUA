/**
 * BLVU 시뮬레이션 ablation 실험 설정.
 * 축: 지각채널(P) × 행동제한(K) × 믿음상태(B) × 발화검증자(V) — 각 기능 on/off 조합 비교.
 */

export type PerceptionChannel = "full" | "tree" | "speech";

export interface ExperimentConfig {
  /** 지각채널: full=화면 전체(DOM 요약), tree=접근성 트리, speech=스크린리더 발화만 */
  perception: PerceptionChannel;
  /** true면 키보드 행동만 허용(Tab/Enter/…), false면 click/fill(마우스) 추가 허용 */
  keyboardOnly: boolean;
  /** 믿음상태(belief-state) 추적: 매 스텝 위치·진행·불확실성을 명시적으로 갱신 */
  belief: boolean;
  /** AT 발화=환경 검증자: 행동 전 기대 발화 선언 → 다음 관측에서 실제 발화와 대조 */
  verifier: boolean;
}

/** 누적 프리셋: baseline → 기능을 한 층씩 추가 (A, A+B, A+B+C … 비교용) */
export const PRESETS: Record<string, ExperimentConfig> = {
  /** 오늘날 CUA: 화면 전체를 보고 마우스도 씀 */
  "baseline": { perception: "full", keyboardOnly: false, belief: false, verifier: false },
  /** A11y-CUA 논문의 SR-CUA 재현: 행동만 키보드로 제한, 지각은 그대로 */
  "sr-cua": { perception: "full", keyboardOnly: true, belief: false, verifier: false },
  /** 접근성 트리만 지각 */
  "tree": { perception: "tree", keyboardOnly: true, belief: false, verifier: false },
  /** 스크린리더 발화만 지각(핵심 조건) */
  "speech": { perception: "speech", keyboardOnly: true, belief: false, verifier: false },
  /** + 믿음상태 추적 */
  "speech-b": { perception: "speech", keyboardOnly: true, belief: true, verifier: false },
  /** + 발화 검증자(전체 조합) */
  "speech-bv": { perception: "speech", keyboardOnly: true, belief: true, verifier: true },
};

export function resolvePreset(name: string): ExperimentConfig {
  const preset = PRESETS[name];
  if (!preset) {
    throw new Error(`Unknown preset: ${name} (available: ${Object.keys(PRESETS).join(", ")})`);
  }
  return { ...preset };
}

/** 로그·표에 쓰는 짧은 조합 라벨 (예: "speech+K+B+V") */
export function configLabel(config: ExperimentConfig): string {
  const parts: string[] = [config.perception];
  if (config.keyboardOnly) parts.push("K");
  if (config.belief) parts.push("B");
  if (config.verifier) parts.push("V");
  return parts.join("+");
}

export interface RunLimits {
  maxSteps: number;
  /** 동일 액션 연속 반복 시 강제 중단 임계값 */
  maxRepeatedActions: number;
  actionTimeoutMs: number;
}

export const DEFAULT_LIMITS: RunLimits = {
  maxSteps: 25,
  maxRepeatedActions: 5,
  actionTimeoutMs: 3_000,
};

export const DEFAULT_MODEL = process.env.OPENAI_MODEL || "gpt-5.4-mini";

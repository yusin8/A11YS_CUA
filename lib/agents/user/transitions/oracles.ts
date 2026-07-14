import type { EffectSpec, FocusContractSpec, TargetRef } from "./schema";
import { fingerprint, type CapturedState } from "./state_capture";

export type ContractVerdict = "PASS" | "FAIL" | "INCONCLUSIVE";

export interface OracleResult {
  verdict: ContractVerdict;
  code: string;
  reasoning: string;
  evidence?: Record<string, unknown>;
}

export interface BranchEvidence {
  before: CapturedState;
  after: CapturedState;
}

export interface FocusEvidence {
  containmentMaintained?: boolean;
  destinationFocused?: boolean;
  entryInside?: boolean;
  escapeAvailable?: boolean;
  focusConnected: boolean;
  restored?: boolean;
}

export interface EffectEvaluation {
  passed: boolean;
  values: unknown[];
  assertionResults: boolean[];
}

/** Evaluate only the approved observable effects, never arbitrary page similarity. */
export function evaluateEffect(spec: EffectSpec, branch: BranchEvidence): EffectEvaluation {
  const assertionResults: boolean[] = [];
  const values: unknown[] = [];
  for (const assertion of spec.assertions) {
    const before = readAssertionValue(assertion, branch.before);
    const after = readAssertionValue(assertion, branch.after);
    values.push(after);
    if (assertion.operator === "changed") {
      assertionResults.push(fingerprint(before) !== fingerprint(after));
    } else if (assertion.operator === "includes") {
      assertionResults.push(String(after ?? "").includes(String(assertion.expected ?? "")));
    } else {
      assertionResults.push(after === assertion.expected);
    }
  }
  return {
    passed: spec.mode === "all" ? assertionResults.every(Boolean) : assertionResults.some(Boolean),
    values,
    assertionResults,
  };
}

/** Pointer outcome is the reference; keyboard must produce the same approved effect values. */
export function inputEquivalenceOracle(
  expected: EffectSpec,
  pointer: BranchEvidence | undefined,
  keyboard: BranchEvidence,
): OracleResult {
  if (!pointer) {
    return inconclusive("POINTER_REFERENCE_MISSING", "Input equivalence requires a pointer reference branch.");
  }
  const pointerEffect = evaluateEffect(expected, pointer);
  if (!pointerEffect.passed) {
    return inconclusive("POINTER_REFERENCE_FAILED", "The pointer branch did not establish the approved reference effect.", {
      assertionResults: pointerEffect.assertionResults,
    });
  }
  const keyboardEffect = evaluateEffect(expected, keyboard);
  const equivalent = fingerprint(pointerEffect.values) === fingerprint(keyboardEffect.values);
  if (!keyboardEffect.passed || !equivalent) {
    return failure("INPUT_EFFECT_MISMATCH", "Keyboard activation did not reproduce the approved pointer effect.", {
      keyboardValues: keyboardEffect.values,
      pointerValues: pointerEffect.values,
    });
  }
  return pass("INPUT_EQUIVALENT", "Keyboard and pointer activation produced the same approved effect.");
}

/** A meaningful state change must be represented through AX, live regions, or task-relevant focus. */
export function perceptionEquivalenceOracle(expected: EffectSpec, branch: BranchEvidence): OracleResult {
  const effect = evaluateEffect(expected, branch);
  if (!effect.passed) {
    return inconclusive("EXPECTED_EFFECT_ABSENT", "The approved visual effect did not occur, so exposure cannot be assessed.", {
      assertionResults: effect.assertionResults,
    });
  }
  const ariaChanged = branch.before.ariaSnapshot !== branch.after.ariaSnapshot;
  const liveEvents = branch.after.events.filter((event) => event.type === "live-region" && Boolean(event.text));
  const focusSignal = branch.after.targets.some((target, index) =>
    target.containsFocus && branch.before.targets[index]?.containsFocus !== true,
  );
  if (!ariaChanged && liveEvents.length === 0 && !focusSignal) {
    return failure(
      "SILENT_TRANSITION",
      "The state changed without an accessibility-tree, live-region, or focus signal (programmatic exposure absent).",
    );
  }
  return pass("PROGRAMMATICALLY_EXPOSED", "The state change produced a programmatic accessibility signal.", {
    ariaChanged,
    focusSignal,
    liveEventCount: liveEvents.length,
  });
}

/** Evaluate dialog and dynamic-update focus obligations from measured browser relations. */
export function focusContinuityOracle(
  contract: FocusContractSpec,
  evidence: FocusEvidence,
): OracleResult {
  if (!evidence.focusConnected) {
    return failure("FOCUS_DETACHED", "Focus is no longer connected to the document after the transition.");
  }
  if (contract.kind === "dialog" && evidence.entryInside !== true) {
    return failure("FOCUS_ENTRY_FAILED", "Focus did not enter the opened dialog container.");
  }
  if (contract.requireContainment && evidence.containmentMaintained !== true) {
    return failure("MODAL_CONTAINMENT_FAILED", "Tab focus escaped the active dialog into the background.");
  }
  if (contract.requireEscape && evidence.escapeAvailable !== true) {
    return failure("FOCUS_ESCAPE_FAILED", "Escape did not dismiss or leave the active transition container.");
  }
  if (contract.destination && evidence.destinationFocused !== true) {
    return failure("FOCUS_DESTINATION_FAILED", "Focus did not reach the approved transition destination.");
  }
  if (contract.requireRestore && evidence.restored !== true) {
    return failure("FOCUS_RESTORE_FAILED", "Closing the transition did not restore focus to its trigger.");
  }
  return pass("FOCUS_CONTINUOUS", "The measured focus relations satisfy the approved transition contract.");
}

function readAssertionValue(assertion: EffectSpec["assertions"][number], state: CapturedState): unknown {
  if (assertion.kind === "page") return state[assertion.property];
  const target = findTarget(state, assertion.target);
  if (assertion.property === "visible") return target?.visible ?? false;
  if (assertion.property === "text") return target?.text ?? "";
  if (assertion.property === "attribute") return target?.attributes[assertion.attribute ?? ""] ?? null;
  return target?.state[assertion.property] ?? null;
}

function findTarget(state: CapturedState, target: TargetRef) {
  const key = fingerprint(target);
  return state.targets.find((candidate) => fingerprint(candidate.target) === key);
}

function pass(code: string, reasoning: string, evidence?: Record<string, unknown>): OracleResult {
  return { verdict: "PASS", code, reasoning, evidence };
}

function failure(code: string, reasoning: string, evidence?: Record<string, unknown>): OracleResult {
  return { verdict: "FAIL", code, reasoning, evidence };
}

function inconclusive(code: string, reasoning: string, evidence?: Record<string, unknown>): OracleResult {
  return { verdict: "INCONCLUSIVE", code, reasoning, evidence };
}

import type { Page } from "playwright";
import type { TargetRef } from "./schema";
import { resolveTarget } from "./targets";

export type RecoveryDirection = "forward" | "backward";

export interface RecoveryDirectionResult {
  direction: RecoveryDirection;
  elapsedMs: number;
  keystrokes: number | null;
  reached: boolean;
  stopReason: "reached" | "cap" | "target-missing" | "target-ambiguous";
}

export interface RecoveryCost {
  backward: RecoveryDirectionResult;
  forward: RecoveryDirectionResult;
  minimumKeystrokes: number | "unreachable";
}

export interface RecoveryReplay {
  page: Page;
  dispose(): Promise<void>;
}

/** Replay callbacks must reconstruct the same failed post-transition state independently. */
export async function measureRecoveryCost(
  replay: (direction: RecoveryDirection) => Promise<RecoveryReplay>,
  target: TargetRef,
  maxKeystrokes = 300,
): Promise<RecoveryCost> {
  const forward = await measureWithReplay(replay, target, "forward", maxKeystrokes);
  const backward = await measureWithReplay(replay, target, "backward", maxKeystrokes);
  const reached = [forward, backward]
    .filter((result) => result.reached)
    .map((result) => result.keystrokes as number);
  return {
    forward,
    backward,
    minimumKeystrokes: reached.length > 0 ? Math.min(...reached) : "unreachable",
  };
}

/** Count real Tab presses from the current failed state to the approved recovery target. */
export async function measureRecoveryDirection(
  page: Page,
  target: TargetRef,
  direction: RecoveryDirection,
  maxKeystrokes = 300,
): Promise<RecoveryDirectionResult> {
  const startedAt = performance.now();
  const locator = resolveTarget(page, target);
  const count = await locator.count();
  if (count !== 1) {
    return {
      direction,
      elapsedMs: performance.now() - startedAt,
      keystrokes: null,
      reached: false,
      stopReason: count === 0 ? "target-missing" : "target-ambiguous",
    };
  }
  if (await containsActiveElement(locator)) {
    return { direction, elapsedMs: performance.now() - startedAt, keystrokes: 0, reached: true, stopReason: "reached" };
  }
  const key = direction === "forward" ? "Tab" : "Shift+Tab";
  for (let presses = 1; presses <= maxKeystrokes; presses++) {
    await page.keyboard.press(key);
    if (await containsActiveElement(locator)) {
      return {
        direction,
        elapsedMs: performance.now() - startedAt,
        keystrokes: presses,
        reached: true,
        stopReason: "reached",
      };
    }
  }
  return {
    direction,
    elapsedMs: performance.now() - startedAt,
    keystrokes: null,
    reached: false,
    stopReason: "cap",
  };
}

async function measureWithReplay(
  replay: (direction: RecoveryDirection) => Promise<RecoveryReplay>,
  target: TargetRef,
  direction: RecoveryDirection,
  maxKeystrokes: number,
): Promise<RecoveryDirectionResult> {
  const run = await replay(direction);
  try {
    return await measureRecoveryDirection(run.page, target, direction, maxKeystrokes);
  } finally {
    await run.dispose();
  }
}

async function containsActiveElement(locator: ReturnType<typeof resolveTarget>): Promise<boolean> {
  return locator.evaluate((element) => element === document.activeElement || element.contains(document.activeElement));
}

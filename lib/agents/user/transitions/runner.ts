import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { executeAction, type ActionOptions, TransitionActionError } from "./actions";
import { verifyScenarioApproval } from "./manifest";
import {
  focusContinuityOracle,
  inputEquivalenceOracle,
  perceptionEquivalenceOracle,
  type BranchEvidence,
  type FocusEvidence,
  type OracleResult,
} from "./oracles";
import { measureRecoveryCost, type RecoveryCost, type RecoveryDirection, type RecoveryReplay } from "./recovery";
import type { FocusContractSpec, TargetRef, TransitionAction, TransitionScenario } from "./schema";
import {
  captureState,
  clearRuntimeEvents,
  RUNTIME_INSTRUMENTATION,
  type CapturedState,
} from "./state_capture";
import { resolveTarget } from "./targets";

export interface TransitionRunnerOptions extends ActionOptions {
  artifactsDir?: string;
  headless?: boolean;
  maxRecoveryKeystrokes?: number;
}
export interface ActionTrace {
  action: TransitionAction;
  after: CapturedState;
  before: CapturedState;
  durationMs: number;
}
export interface BranchResult extends BranchEvidence {
  branch: "keyboard" | "pointer";
  screenshot?: string;
  traces: ActionTrace[];
}
export interface TransitionRunResult {
  contract: TransitionScenario["primaryContract"];
  durationMs: number;
  error?: { code: string; message: string };
  keyboard?: BranchResult;
  oracle: OracleResult;
  pointer?: BranchResult;
  recovery?: RecoveryCost;
  scenarioHash: string;
  scenarioId: string;
  startedAt: string;
}
interface LiveBranch {
  context: BrowserContext;
  page: Page;
  result: BranchResult;
}
/** Launch a browser for one scenario while retaining fresh contexts per branch. */
export async function runTransitionScenarioStandalone(
  scenario: TransitionScenario,
  options: TransitionRunnerOptions = {},
): Promise<TransitionRunResult> {
  const browser = await chromium.launch({ headless: options.headless ?? true });
  try {
    return await runTransitionScenario(browser, scenario, options);
  } finally {
    await browser.close();
  }
}

/** Execute approved pointer/keyboard branches and apply the scenario's deterministic oracle. */
export async function runTransitionScenario(
  browser: Browser,
  scenario: TransitionScenario,
  options: TransitionRunnerOptions = {},
): Promise<TransitionRunResult> {
  if (!verifyScenarioApproval(scenario)) {
    throw new Error("Scenario is unapproved or its content hash is stale");
  }
  const startedAt = new Date().toISOString();
  const started = performance.now();
  let pointer: LiveBranch | undefined;
  let keyboard: LiveBranch | undefined;
  try {
    if (scenario.boundary.pointerAction) {
      pointer = await prepareBranch(browser, scenario, "pointer", options);
    }
    keyboard = await prepareBranch(browser, scenario, "keyboard", options);

    if (pointer && !prestatesMatch(pointer.result.before, keyboard.result.before)) {
      return finish(scenario, startedAt, started, {
        pointer: pointer.result,
        keyboard: keyboard.result,
        oracle: {
          verdict: "INCONCLUSIVE",
          code: "PRESTATE_DIVERGED",
          reasoning: "Fresh pointer and keyboard contexts did not reach the same normalized pre-state.",
          evidence: {
            keyboard: keyboard.result.before.fingerprint,
            pointer: pointer.result.before.fingerprint,
          },
        },
      });
    }

    if (pointer) {
      pointer.result.traces.push(await traceAction(pointer.page, scenario.boundary.pointerAction!, scenario, options));
      pointer.result.after = pointer.result.traces.at(-1)!.after;
      pointer.result.screenshot = await saveScreenshot(pointer.page, scenario.id, "pointer", options.artifactsDir);
    }
    keyboard.result.traces.push(await traceAction(keyboard.page, scenario.boundary.keyboardAction, scenario, options));
    keyboard.result.after = keyboard.result.traces.at(-1)!.after;
    keyboard.result.screenshot = await saveScreenshot(keyboard.page, scenario.id, "keyboard", options.artifactsDir);

    const focusEvidence = scenario.focusContract
      ? await collectFocusEvidence(keyboard, scenario.focusContract, scenario, options)
      : undefined;
    const oracle = selectOracle(scenario, pointer?.result, keyboard.result, focusEvidence);
    const recovery = oracle.verdict === "FAIL" && scenario.recoveryTarget
      ? await measureRecoveryCost(
          (direction) => replayFailedState(browser, scenario, oracle.code, direction, options),
          scenario.recoveryTarget,
          options.maxRecoveryKeystrokes ?? 300,
        )
      : undefined;

    return finish(scenario, startedAt, started, {
      pointer: pointer?.result,
      keyboard: keyboard.result,
      oracle,
      recovery,
    });
  } catch (error) {
    const normalized = normalizeError(error);
    return finish(scenario, startedAt, started, {
      pointer: pointer?.result,
      keyboard: keyboard?.result,
      error: normalized,
      oracle: {
        verdict: "INCONCLUSIVE",
        code: normalized.code,
        reasoning: normalized.message,
      },
    });
  } finally {
    await Promise.allSettled([pointer?.context.close(), keyboard?.context.close()].filter(Boolean));
  }
}

/** Compare normalized branch pre-states before any cross-modality judgment. */
export function prestatesMatch(pointer: CapturedState, keyboard: CapturedState): boolean {
  return pointer.fingerprint === keyboard.fingerprint;
}

async function prepareBranch(
  browser: Browser,
  scenario: TransitionScenario,
  branch: BranchResult["branch"],
  options: TransitionRunnerOptions,
): Promise<LiveBranch> {
  const context = await browser.newContext({ locale: "ko-KR", extraHTTPHeaders: { "Accept-Language": "ko-KR,ko;q=0.9" } });
  await context.addInitScript(RUNTIME_INSTRUMENTATION);
  const page = await context.newPage();
  page.on("dialog", (dialog) => dialog.dismiss().catch(() => undefined));
  const traces: ActionTrace[] = [];
  try {
    for (const action of scenario.setup) traces.push(await traceAction(page, action, scenario, options));
    const before = await captureState(page, scenario.observationTargets);
    return { context, page, result: { branch, before, after: before, traces } };
  } catch (error) {
    await context.close();
    throw error;
  }
}

async function traceAction(
  page: Page,
  action: TransitionAction,
  scenario: TransitionScenario,
  options: TransitionRunnerOptions,
): Promise<ActionTrace> {
  const before = await captureState(page, scenario.observationTargets);
  await clearRuntimeEvents(page);
  const started = performance.now();
  await executeAction(page, action, options);
  const after = await captureState(page, scenario.observationTargets);
  return { action, before, after, durationMs: performance.now() - started };
}

function selectOracle(
  scenario: TransitionScenario,
  pointer: BranchResult | undefined,
  keyboard: BranchResult,
  focusEvidence?: FocusEvidence,
): OracleResult {
  if (scenario.primaryContract === "input") {
    return inputEquivalenceOracle(scenario.expectedEffect, pointer, keyboard);
  }
  if (scenario.primaryContract === "perception") {
    return perceptionEquivalenceOracle(scenario.expectedEffect, keyboard);
  }
  return focusContinuityOracle(scenario.focusContract!, focusEvidence!);
}

async function collectFocusEvidence(
  branch: LiveBranch,
  contract: FocusContractSpec,
  scenario: TransitionScenario,
  options: TransitionRunnerOptions,
): Promise<FocusEvidence> {
  const evidence: FocusEvidence = {
    focusConnected: branch.result.after.activeElement.connected && branch.result.after.activeElement.selector !== null,
    entryInside: contract.container ? await targetContainsFocus(branch.page, contract.container) : undefined,
    destinationFocused: contract.destination ? await targetContainsFocus(branch.page, contract.destination) : undefined,
  };
  if (contract.requireContainment && contract.container) {
    evidence.containmentMaintained = await testContainment(branch.page, contract.container);
  }
  if (contract.requireEscape && contract.container) {
    evidence.escapeAvailable = await testEscape(branch.page, contract.container);
  }
  if (contract.requireRestore && contract.closeAction && contract.trigger) {
    branch.result.traces.push(await traceAction(branch.page, contract.closeAction, scenario, options));
    evidence.restored = await targetContainsFocus(branch.page, contract.trigger);
  }
  return evidence;
}

async function testEscape(page: Page, container: TargetRef): Promise<boolean> {
  const locator = resolveTarget(page, container);
  if (await locator.count() !== 1 || !await targetContainsFocus(page, container)) return false;
  await page.keyboard.press("Escape");
  return !await locator.isVisible() || !await targetContainsFocus(page, container);
}

async function testContainment(page: Page, container: TargetRef): Promise<boolean> {
  const locator = resolveTarget(page, container);
  if (await locator.count() !== 1 || !await targetContainsFocus(page, container)) return false;
  const focusableCount = await locator.locator("a[href],button,input,select,textarea,[tabindex]:not([tabindex='-1'])").count();
  const presses = Math.min(Math.max(focusableCount + 1, 2), 50);
  for (let index = 0; index < presses; index++) {
    await page.keyboard.press("Tab");
    if (!await targetContainsFocus(page, container)) return false;
  }
  return true;
}

async function targetContainsFocus(page: Page, target: TargetRef): Promise<boolean> {
  const locator = resolveTarget(page, target);
  if (await locator.count() !== 1) return false;
  return locator.evaluate((element) => element === document.activeElement || element.contains(document.activeElement));
}

async function replayFailedState(
  browser: Browser,
  scenario: TransitionScenario,
  oracleCode: string,
  _direction: RecoveryDirection,
  options: TransitionRunnerOptions,
): Promise<RecoveryReplay> {
  const branch = await prepareBranch(browser, scenario, "keyboard", options);
  await executeAction(branch.page, scenario.boundary.keyboardAction, options);
  if (oracleCode === "FOCUS_RESTORE_FAILED" && scenario.focusContract?.closeAction) {
    await executeAction(branch.page, scenario.focusContract.closeAction, options);
  }
  return { page: branch.page, dispose: () => branch.context.close() };
}

async function saveScreenshot(
  page: Page,
  scenarioId: string,
  branch: BranchResult["branch"],
  artifactsDir?: string,
): Promise<string | undefined> {
  if (!artifactsDir) return undefined;
  await mkdir(artifactsDir, { recursive: true });
  const path = join(artifactsDir, `${scenarioId}-${branch}.png`);
  await page.screenshot({ path, fullPage: true });
  return path;
}

function normalizeError(error: unknown): { code: string; message: string } {
  if (error instanceof TransitionActionError) return { code: error.code, message: error.message };
  return { code: "RUNNER_ERROR", message: error instanceof Error ? error.message : String(error) };
}

function finish(
  scenario: TransitionScenario,
  startedAt: string,
  started: number,
  result: Omit<TransitionRunResult, "contract" | "durationMs" | "scenarioHash" | "scenarioId" | "startedAt">,
): TransitionRunResult {
  return {
    contract: scenario.primaryContract,
    durationMs: performance.now() - started,
    scenarioHash: scenario.approval.contentHash,
    scenarioId: scenario.id,
    startedAt,
    ...result,
  };
}

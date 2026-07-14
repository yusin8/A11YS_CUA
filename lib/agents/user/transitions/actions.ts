import type { Locator, Page } from "playwright";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { TargetRef, TransitionAction } from "./schema";
import { waitForMutationQuiet } from "./state_capture";
import { describeTarget, resolveTarget } from "./targets";

export { describeTarget, resolveTarget } from "./targets";

export type ActionErrorCode = "ACTION_FAILED" | "LOCATOR_AMBIGUOUS" | "LOCATOR_MISSING" | "STATE_TIMEOUT";

export class TransitionActionError extends Error {
  constructor(
    public readonly code: ActionErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "TransitionActionError";
  }
}

export interface ActionOptions {
  actionTimeoutMs?: number;
  quietMs?: number;
  stateTimeoutMs?: number;
}

/** Resolve a target and enforce the scenario's one-target invariant. */
export async function requireUniqueTarget(page: Page, target: TargetRef): Promise<Locator> {
  const locator = resolveTarget(page, target);
  const count = await locator.count();
  if (count === 0) {
    throw new TransitionActionError("LOCATOR_MISSING", `Target did not resolve: ${describeTarget(target)}`);
  }
  if (count !== 1) {
    throw new TransitionActionError(
      "LOCATOR_AMBIGUOUS",
      `Target resolved to ${count} elements: ${describeTarget(target)}`,
    );
  }
  return locator.first();
}

/** Execute one approved scenario action and wait for a stable post-state. */
export async function executeAction(
  page: Page,
  action: TransitionAction,
  options: ActionOptions = {},
): Promise<void> {
  const actionTimeoutMs = options.actionTimeoutMs ?? 3_000;
  const stateTimeoutMs = options.stateTimeoutMs ?? 3_000;
  try {
    switch (action.type) {
      case "goto":
        await page.goto(resolveNavigationUrl(action.url), { waitUntil: "domcontentloaded", timeout: actionTimeoutMs });
        break;
      case "pointerClick": {
        const locator = await requireUniqueTarget(page, action.target);
        await locator.click({ timeout: actionTimeoutMs });
        break;
      }
      case "press":
        if (action.target) {
          const locator = await requireUniqueTarget(page, action.target);
          await locator.focus({ timeout: actionTimeoutMs });
        }
        await page.keyboard.press(action.key);
        break;
      case "type": {
        const locator = await requireUniqueTarget(page, action.target);
        await locator.fill(action.value, { timeout: actionTimeoutMs });
        break;
      }
      case "waitFor": {
        const locator = resolveTarget(page, action.target);
        await locator.waitFor({ state: action.state, timeout: stateTimeoutMs });
        break;
      }
    }
    await waitForMutationQuiet(page, options.quietMs ?? 300, stateTimeoutMs);
  } catch (error) {
    if (error instanceof TransitionActionError) throw error;
    const message = error instanceof Error ? error.message : String(error);
    const timeout = /timeout/i.test(message);
    throw new TransitionActionError(
      timeout ? "STATE_TIMEOUT" : "ACTION_FAILED",
      `${action.type} failed: ${message}`,
      { cause: error },
    );
  }
}

function resolveNavigationUrl(url: string): string {
  if (!url.startsWith("repo://")) return url;
  const repositoryPath = url.slice("repo://".length).replace(/^\/+/, "");
  const suffixAt = repositoryPath.search(/[?#]/);
  const relative = suffixAt === -1 ? repositoryPath : repositoryPath.slice(0, suffixAt);
  const suffix = suffixAt === -1 ? "" : repositoryPath.slice(suffixAt);
  return `${pathToFileURL(path.resolve(process.cwd(), relative)).href}${suffix}`;
}

/** Run a dependent action sequence in declaration order. */
export async function executeActions(
  page: Page,
  actions: TransitionAction[],
  options: ActionOptions = {},
): Promise<void> {
  for (const action of actions) await executeAction(page, action, options);
}

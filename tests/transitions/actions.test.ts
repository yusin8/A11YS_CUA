import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chromium, type Browser, type Page } from "playwright";
import { executeAction, TransitionActionError } from "../../lib/agents/user/transitions/actions";
import { prestatesMatch } from "../../lib/agents/user/transitions/runner";
import { fingerprint, type CapturedState } from "../../lib/agents/user/transitions/state_capture";

let browser: Browser;
let page: Page;

beforeAll(async () => {
  browser = await chromium.launch({ headless: true });
  page = await browser.newPage();
});
afterAll(async () => { await browser.close(); });

describe("DATC failure boundaries", () => {
  test("reports ambiguous action targets", async () => {
    await page.setContent("<button class='same'>A</button><button class='same'>B</button>");
    const error = await captureError(() => executeAction(page, {
      type: "pointerClick",
      target: { by: "css", selector: ".same" },
    }, { quietMs: 0, stateTimeoutMs: 50 }));
    expect(error?.code).toBe("LOCATOR_AMBIGUOUS");
  });

  test("reports waitFor timeouts", async () => {
    await page.setContent("<main>fixture</main>");
    const error = await captureError(() => executeAction(page, {
      type: "waitFor",
      target: { by: "id", id: "never-created" },
      state: "visible",
    }, { stateTimeoutMs: 20 }));
    expect(error?.code).toBe("STATE_TIMEOUT");
  });

  test("detects divergent pre-state fingerprints", () => {
    const left = captured("left");
    const right = captured("right");
    expect(prestatesMatch(left, left)).toBe(true);
    expect(prestatesMatch(left, right)).toBe(false);
  });
});

async function captureError(run: () => Promise<void>): Promise<TransitionActionError | null> {
  try {
    await run();
    return null;
  } catch (error) {
    return error instanceof TransitionActionError ? error : null;
  }
}

function captured(label: string): CapturedState {
  const base = {
    activeElement: { connected: true, id: null, name: "", role: "document", selector: null, tag: null },
    ariaSnapshot: label,
    targets: [],
    title: "fixture",
    url: "file:///fixture",
  };
  return { ...base, events: [], fingerprint: fingerprint(base) };
}

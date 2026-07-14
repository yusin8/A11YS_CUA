import { describe, expect, test } from "bun:test";
import {
  focusContinuityOracle,
  inputEquivalenceOracle,
  perceptionEquivalenceOracle,
  type BranchEvidence,
} from "../../lib/agents/user/transitions/oracles";
import type { EffectSpec } from "../../lib/agents/user/transitions/schema";
import { fingerprint, type CapturedState } from "../../lib/agents/user/transitions/state_capture";

const effectTarget = { by: "id", id: "effect" } as const;
const effectSpec: EffectSpec = {
  mode: "all",
  assertions: [{
    kind: "target",
    target: effectTarget,
    property: "attribute",
    attribute: "data-state",
    operator: "equals",
    expected: "complete",
  }],
};

describe("DATC deterministic oracles", () => {
  test("detects keyboard and pointer effect mismatch", () => {
    const pointer = branch("idle", "complete");
    const keyboard = branch("idle", "idle");
    expect(inputEquivalenceOracle(effectSpec, pointer, keyboard).code).toBe("INPUT_EFFECT_MISMATCH");
    expect(inputEquivalenceOracle(effectSpec, pointer, pointer).verdict).toBe("PASS");
  });

  test("requires a programmatic exposure signal", () => {
    const silent = branch("idle", "complete");
    expect(perceptionEquivalenceOracle(effectSpec, silent).code).toBe("SILENT_TRANSITION");
    const exposed = branch("idle", "complete", {
      afterAria: "- status: complete",
      events: [{ type: "live-region", target: "#status", text: "complete", timestamp: 1 }],
    });
    expect(perceptionEquivalenceOracle(effectSpec, exposed).verdict).toBe("PASS");
  });

  test("distinguishes focus continuity and detached focus", () => {
    const contract = {
      kind: "dialog" as const,
      container: { by: "id", id: "dialog" } as const,
      requireContainment: true,
      requireEscape: false,
      requireRestore: false,
    };
    expect(focusContinuityOracle(contract, {
      focusConnected: true,
      entryInside: true,
      containmentMaintained: true,
    }).verdict).toBe("PASS");
    expect(focusContinuityOracle(contract, {
      focusConnected: false,
      entryInside: false,
    }).code).toBe("FOCUS_DETACHED");
  });
});

function branch(
  beforeValue: string,
  afterValue: string,
  options: { afterAria?: string; events?: CapturedState["events"] } = {},
): BranchEvidence {
  return {
    before: state(beforeValue, "", []),
    after: state(afterValue, options.afterAria ?? "", options.events ?? []),
  };
}

function state(value: string, ariaSnapshot: string, events: CapturedState["events"]): CapturedState {
  const normalized = {
    activeElement: { connected: true, id: "trigger", name: "Trigger", role: "button", selector: "#trigger", tag: "button" },
    ariaSnapshot,
    targets: [{
      target: effectTarget,
      attributes: { "data-state": value },
      containsFocus: false,
      count: 1,
      html: `<p id="effect" data-state="${value}"></p>`,
      state: {},
      text: "",
      visible: true,
    }],
    title: "fixture",
    url: "file:///fixture",
  };
  return { ...normalized, events, fingerprint: fingerprint(normalized) };
}

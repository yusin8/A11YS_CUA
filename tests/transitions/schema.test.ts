import { describe, expect, test } from "bun:test";
import {
  approveScenario,
  createTransitionManifest,
  parseApprovedManifest,
  verifyScenarioApproval,
} from "../../lib/agents/user/transitions/manifest";
import {
  transitionScenarioDraftSchema,
  type TransitionScenarioDraft,
} from "../../lib/agents/user/transitions/schema";

const draft: TransitionScenarioDraft = {
  schemaVersion: "1",
  id: "input-example",
  primaryContract: "input",
  setup: [{ type: "goto", url: "repo://fixture.html" }],
  boundary: {
    pointerAction: { type: "pointerClick", target: { by: "id", id: "trigger" } },
    keyboardAction: { type: "press", target: { by: "id", id: "trigger" }, key: "Enter" },
  },
  observationTargets: [{ by: "id", id: "effect" }],
  expectedEffect: {
    mode: "all",
    assertions: [{
      kind: "target",
      target: { by: "id", id: "effect" },
      property: "text",
      operator: "equals",
      expected: "complete",
    }],
  },
  expectedVerdict: "PASS",
};

describe("DATC scenario approvals", () => {
  test("requires a pointer reference for input contracts", () => {
    const invalid = structuredClone(draft);
    delete invalid.boundary.pointerAction;
    expect(() => transitionScenarioDraftSchema.parse(invalid)).toThrow();
  });

  test("rejects scenario changes after approval", () => {
    const approved = approveScenario(draft, approval());
    expect(verifyScenarioApproval(approved)).toBe(true);
    const changed = { ...approved, description: "changed after approval" };
    expect(verifyScenarioApproval(changed)).toBe(false);
  });

  test("seals and verifies the complete manifest", () => {
    const approved = approveScenario(draft, approval());
    const manifest = createTransitionManifest({
      id: "test-manifest",
      benchmarkVersion: "1.0.0",
      createdAt: "2026-01-01T00:00:00.000Z",
      scenarios: [approved],
    });
    expect(parseApprovedManifest(manifest).contentHash).toBe(manifest.contentHash);
    expect(() => parseApprovedManifest({ ...manifest, benchmarkVersion: "2.0.0" })).toThrow();
  });
});

function approval() {
  return { reviewer: "test", promptVersion: "test-v1", model: "none" };
}

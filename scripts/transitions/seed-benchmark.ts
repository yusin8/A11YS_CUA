import fs from "node:fs/promises";
import path from "node:path";
import vm from "node:vm";
import { createHash } from "node:crypto";
import type {
  FocusContractSpec,
  TransitionScenarioDraft,
} from "../../lib/agents/user/transitions/schema";
import { writeJson } from "./cli";

interface FixtureCase {
  id: string;
  contract: "input" | "perception" | "focus";
  split: "development" | "held-out";
  pattern: string;
  label: string;
}

const fixtureDir = path.resolve("benchmarks/transition-contracts");
const cases = await loadFixtureCases(path.join(fixtureDir, "fixture-cases.js"));
const fixtureHash = await hashFixtureFiles(fixtureDir);
const scenarios = cases.flatMap((fixture) => ["broken", "fixed"].map((variant) =>
  makeScenario(fixture, variant as "broken" | "fixed", fixtureHash)
));
const output = path.resolve(".omx/drafts/datc-benchmark-v1.json");
await writeJson(output, {
  generatedAt: new Date().toISOString(),
  model: "fixture-authoring/manual-reviewed",
  promptVersion: "datc-benchmark-v1",
  scenarios,
});
console.log(`Wrote ${scenarios.length} benchmark drafts to ${output}`);

function makeScenario(
  fixture: FixtureCase,
  variant: "broken" | "fixed",
  fixtureHash: string,
): TransitionScenarioDraft {
  const url = `repo://benchmarks/transition-contracts/fixture.html?case=${fixture.id}&variant=${variant}&fixture=${fixtureHash}`;
  const trigger = { by: "id", id: "trigger" } as const;
  const effect = { by: "id", id: "effect" } as const;
  const scenario: TransitionScenarioDraft = {
    schemaVersion: "1",
    id: `${fixture.id}--${variant}`,
    description: `${fixture.split}:${fixture.pattern}:${variant}:fixture=${fixtureHash}`,
    primaryContract: fixture.contract,
    setup: [{ type: "goto", url }],
    boundary: {
      pointerAction: fixture.contract === "input" ? { type: "pointerClick", target: trigger } : undefined,
      keyboardAction: { type: "press", target: trigger, key: "Enter" },
    },
    observationTargets: [effect, { by: "id", id: "status" }],
    expectedEffect: {
      mode: "all",
      assertions: [{
        kind: "target",
        target: fixture.contract === "focus" && !["update", "route"].includes(fixture.pattern)
          ? { by: "id", id: "dialog" }
          : effect,
        property: fixture.contract === "focus" && !["update", "route"].includes(fixture.pattern)
          ? "visible"
          : "attribute",
        attribute: fixture.contract === "focus" && !["update", "route"].includes(fixture.pattern)
          ? undefined
          : "data-state",
        operator: "equals",
        expected: fixture.contract === "focus" && !["update", "route"].includes(fixture.pattern)
          ? true
          : fixture.contract === "input" ? "active" : "complete",
      }],
    },
    focusContract: fixture.contract === "focus" ? focusContract(fixture.pattern) : undefined,
    recoveryTarget: fixture.contract === "focus" ? { by: "id", id: "recovery" } : undefined,
    expectedVerdict: variant === "broken" ? "FAIL" : "PASS",
  };
  if (fixture.contract !== "perception") {
    scenario.observationTargets = scenario.observationTargets.filter((target) => !(target.by === "id" && target.id === "status"));
  }
  return scenario;
}

async function hashFixtureFiles(directory: string): Promise<string> {
  const names = ["fixture.html", "fixture-cases.js", "fixture-runtime.js"];
  const hash = createHash("sha256");
  for (const name of names) hash.update(name).update(await fs.readFile(path.join(directory, name)));
  return hash.digest("hex");
}

function focusContract(pattern: string): FocusContractSpec {
  if (["update", "route"].includes(pattern)) {
    return {
      kind: pattern === "route" ? "route" : "update",
      destination: { by: "id", id: "recovery" },
      requireContainment: false,
      requireEscape: false,
      requireRestore: false,
    };
  }
  if (pattern === "trap") {
    return {
      kind: "dialog",
      trigger: { by: "id", id: "trigger" },
      destination: { by: "id", id: "dialog-first" },
      container: { by: "id", id: "dialog" },
      requireContainment: false,
      requireEscape: true,
      requireRestore: false,
    };
  }
  return {
    kind: "dialog",
    trigger: { by: "id", id: "trigger" },
    destination: { by: "id", id: "dialog-first" },
    container: { by: "id", id: "dialog" },
    closeAction: { type: "pointerClick", target: { by: "id", id: "close" } },
    requireContainment: pattern !== "modal-close",
    requireEscape: false,
    requireRestore: true,
  };
}

async function loadFixtureCases(file: string): Promise<FixtureCase[]> {
  const source = await fs.readFile(file, "utf8");
  const sandbox = { DATC_CASES: undefined as FixtureCase[] | undefined };
  vm.runInNewContext(source.replace("globalThis.DATC_CASES", "DATC_CASES"), sandbox, { filename: file });
  if (!Array.isArray(sandbox.DATC_CASES) || sandbox.DATC_CASES.length !== 30) {
    throw new Error("Expected exactly 30 DATC fixture definitions");
  }
  return sandbox.DATC_CASES;
}

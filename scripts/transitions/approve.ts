import path from "node:path";
import {
  approveScenario,
  createTransitionManifest,
} from "../../lib/agents/user/transitions/manifest";
import {
  transitionScenarioDraftSchema,
  type TransitionScenarioDraft,
} from "../../lib/agents/user/transitions/schema";
import { parseOptions, readJson, requiredOption, writeJson } from "./cli";

const options = parseOptions();
const inputFile = requiredOption(options, "input");
const reviewer = requiredOption(options, "reviewer");
const raw = await readJson(inputFile);
const envelope = raw as { model?: unknown; promptVersion?: unknown; scenario?: unknown; scenarios?: unknown };
const drafts = parseDrafts(envelope.scenarios ?? envelope.scenario ?? raw);
const scenarios = drafts.map((draft) => approveScenario(draft, {
  reviewer,
  model: options.get("model") ?? stringValue(envelope.model, "gpt-5.4-mini"),
  promptVersion: options.get("prompt-version") ?? stringValue(envelope.promptVersion, "manual-v1"),
}));
const manifest = createTransitionManifest({
  id: options.get("manifest-id") ?? "datc-transition-contracts",
  benchmarkVersion: options.get("benchmark-version") ?? "1.0.0",
  scenarios,
});
const output = options.get("out") ?? path.join("benchmarks", "transition-contracts", "manifest.v1.json");
console.log(`Approved ${scenarios.length} DATC scenario(s): ${await writeJson(output, manifest)}`);

function parseDrafts(value: unknown): TransitionScenarioDraft[] {
  const items = Array.isArray(value) ? value : [value];
  return items.map((item) => transitionScenarioDraftSchema.parse(item));
}

function stringValue(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value : fallback;
}

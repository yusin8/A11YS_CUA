import fs from "node:fs/promises";
import path from "node:path";
import {
  generateTransitionScenarioDraft,
  TRANSITION_AUTHORING_MODEL,
  TRANSITION_AUTHORING_PROMPT_VERSION,
} from "../../lib/agents/user/transitions/generator";
import { parseOptions, writeJson } from "./cli";

const options = parseOptions();
const request = await loadRequest(options);
const draft = await generateTransitionScenarioDraft(request, { model: options.get("model") });
const output = options.get("out") ?? path.join(".omx", "drafts", `${draft.id}.json`);
const resolved = await writeJson(output, {
  generatedAt: new Date().toISOString(),
  model: options.get("model") ?? TRANSITION_AUTHORING_MODEL,
  promptVersion: TRANSITION_AUTHORING_PROMPT_VERSION,
  scenario: draft,
});
console.log(`DATC draft generated: ${resolved}`);

async function loadRequest(values: Map<string, string>): Promise<string> {
  const inline = values.get("request");
  const requestFile = values.get("request-file");
  if (Boolean(inline) === Boolean(requestFile)) {
    throw new Error("Provide exactly one of --request or --request-file");
  }
  return inline ?? fs.readFile(path.resolve(requestFile!), "utf8");
}

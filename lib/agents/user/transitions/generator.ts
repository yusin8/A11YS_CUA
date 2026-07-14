import { ChatOpenAI } from "@langchain/openai";
import { z } from "zod";
import {
  transitionScenarioDraftSchema,
  type TransitionScenarioDraft,
} from "./schema";

export const TRANSITION_AUTHORING_MODEL = "gpt-5.4-mini";
export const TRANSITION_AUTHORING_PROMPT_VERSION = "datc-author-v1";

const AUTHORING_PROMPT = `You author deterministic web accessibility transition scenarios.
Return exactly one scenario matching the supplied JSON schema. Do not add an approval object.

Rules:
- Describe one observable transition boundary, not an entire exploratory test.
- Prefer targets by role and exact accessible name. Use an id only when role/name is impossible, and CSS only as a last resort.
- Setup actions must reproduce the same pre-state in independent browser contexts.
- Input contracts require equivalent pointerClick and keyboard press boundary actions.
- Expected effects must be directly observable target or page properties; never ask an LLM to interpret them.
- Perception contracts identify a meaningful visual effect whose programmatic exposure will be checked separately.
- Focus contracts explicitly name their container, trigger, destination, close action, containment, and restoration obligations when applicable.
- Do not navigate to purchases, submit real payments, bypass authentication, or cause irreversible side effects.
- Do not infer PASS or FAIL unless the request supplies ground truth.
- This is authoring only. The deterministic runner and oracle perform all judgments.`;

export interface GenerateTransitionDraftOptions {
  model?: string;
}

/** Generates and validates an unapproved transition scenario draft. */
export async function generateTransitionScenarioDraft(
  request: string,
  options: GenerateTransitionDraftOptions = {},
): Promise<TransitionScenarioDraft> {
  if (!process.env.OPENAI_API_KEY) {
    throw new Error("OPENAI_API_KEY is required to generate a transition scenario draft");
  }
  if (!request.trim()) throw new Error("A non-empty scenario request is required");

  const llm = new ChatOpenAI({
    model: options.model ?? TRANSITION_AUTHORING_MODEL,
    temperature: 0,
  }).withConfig({ response_format: { type: "json_object" } });

  const result = await llm.invoke([
    { role: "system", content: AUTHORING_PROMPT },
    {
      role: "user",
      content: `${request}\n\nJSON Schema:\n${JSON.stringify(z.toJSONSchema(transitionScenarioDraftSchema))}`,
    },
  ]);
  const content: unknown = result.content;
  const raw = typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content.map(readTextBlock).join("")
      : "";
  if (!raw) throw new Error("The authoring model returned no JSON content");
  return transitionScenarioDraftSchema.parse(JSON.parse(raw));
}

function readTextBlock(block: unknown): string {
  if (typeof block === "string") return block;
  if (block && typeof block === "object" && "text" in block) {
    const text = (block as { text?: unknown }).text;
    return typeof text === "string" ? text : "";
  }
  return "";
}

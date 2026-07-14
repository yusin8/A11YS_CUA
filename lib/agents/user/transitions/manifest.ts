import { createHash } from "node:crypto";
import {
  transitionManifestSchema,
  transitionScenarioDraftSchema,
  transitionScenarioSchema,
  type TransitionManifest,
  type TransitionScenario,
  type TransitionScenarioDraft,
} from "./schema";

export interface ApprovalInput {
  reviewer: string;
  promptVersion: string;
  model: string;
}

/** Serializes JSON data with recursively sorted object keys. */
export function canonicalize(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([left], [right]) => left.localeCompare(right));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalize(item)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/** Computes the stable SHA-256 hash of an unapproved scenario body. */
export function hashScenarioContent(input: TransitionScenarioDraft | TransitionScenario): string {
  const body: Record<string, unknown> = { ...input };
  delete body.approval;
  const draft = transitionScenarioDraftSchema.parse(body);
  return createHash("sha256").update(canonicalize(draft)).digest("hex");
}

/** Computes the stable SHA-256 hash of a manifest excluding its own hash. */
export function hashManifestContent(
  input: Omit<TransitionManifest, "contentHash"> | TransitionManifest,
): string {
  const body: Record<string, unknown> = { ...input };
  delete body.contentHash;
  return createHash("sha256").update(canonicalize(body)).digest("hex");
}

/** Validates and seals a draft scenario with reviewer metadata and a content hash. */
export function approveScenario(
  input: TransitionScenarioDraft,
  approval: ApprovalInput,
): TransitionScenario {
  const draft = transitionScenarioDraftSchema.parse(input);
  return transitionScenarioSchema.parse({
    ...draft,
    approval: {
      status: "approved",
      reviewer: approval.reviewer,
      promptVersion: approval.promptVersion,
      model: approval.model,
      contentHash: hashScenarioContent(draft),
    },
  });
}

/** Returns whether a scenario is approved and unchanged since approval. */
export function verifyScenarioApproval(input: unknown): input is TransitionScenario {
  const parsed = transitionScenarioSchema.safeParse(input);
  return parsed.success && hashScenarioContent(parsed.data) === parsed.data.approval.contentHash;
}

/** Creates a validated manifest from already approved scenarios. */
export function createTransitionManifest(input: {
  id: string;
  benchmarkVersion: string;
  createdAt?: string;
  scenarios: TransitionScenario[];
}): TransitionManifest {
  if (!input.scenarios.every(verifyScenarioApproval)) {
    throw new Error("Manifest contains an unapproved or modified scenario");
  }
  const body = {
    schemaVersion: "1",
    id: input.id,
    benchmarkVersion: input.benchmarkVersion,
    createdAt: input.createdAt ?? new Date().toISOString(),
    scenarios: input.scenarios,
  } as const;
  return transitionManifestSchema.parse({
    ...body,
    contentHash: hashManifestContent(body),
  });
}

/** Parses a manifest and rejects stale or missing scenario approvals. */
export function parseApprovedManifest(input: unknown): TransitionManifest {
  const manifest = transitionManifestSchema.parse(input);
  if (hashManifestContent(manifest) !== manifest.contentHash) {
    throw new Error("Manifest content has changed since approval");
  }
  if (!manifest.scenarios.every(verifyScenarioApproval)) {
    throw new Error("Manifest contains an unapproved or modified scenario");
  }
  return manifest;
}

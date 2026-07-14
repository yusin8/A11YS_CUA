import { z } from "zod";

const nonEmpty = z.string().trim().min(1);

export const targetRefSchema = z.discriminatedUnion("by", [
  z.object({
    by: z.literal("role"),
    role: nonEmpty,
    name: nonEmpty,
    exact: z.boolean().default(true),
  }),
  z.object({ by: z.literal("id"), id: nonEmpty }),
  z.object({ by: z.literal("css"), selector: nonEmpty }),
]);

export type TargetRef = z.infer<typeof targetRefSchema>;

const gotoActionSchema = z.object({ type: z.literal("goto"), url: nonEmpty });
const pointerClickActionSchema = z.object({
  type: z.literal("pointerClick"),
  target: targetRefSchema,
});
const pressActionSchema = z.object({
  type: z.literal("press"),
  target: targetRefSchema.optional(),
  key: nonEmpty,
});
const typeActionSchema = z.object({
  type: z.literal("type"),
  target: targetRefSchema,
  value: z.string(),
});
const waitForActionSchema = z.object({
  type: z.literal("waitFor"),
  target: targetRefSchema,
  state: z.enum(["visible", "hidden", "attached", "detached"]),
});

export const transitionActionSchema = z.discriminatedUnion("type", [
  gotoActionSchema,
  pointerClickActionSchema,
  pressActionSchema,
  typeActionSchema,
  waitForActionSchema,
]);

export type TransitionAction = z.infer<typeof transitionActionSchema>;

const comparableValueSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);

const targetEffectSchema = z.object({
  kind: z.literal("target"),
  target: targetRefSchema,
  property: z.enum([
    "visible",
    "text",
    "value",
    "checked",
    "selected",
    "expanded",
    "attribute",
  ]),
  attribute: nonEmpty.optional(),
  operator: z.enum(["equals", "includes", "changed"]),
  expected: comparableValueSchema.optional(),
}).superRefine((effect, context) => {
  if (effect.property === "attribute" && !effect.attribute) {
    context.addIssue({ code: "custom", message: "attribute is required for an attribute effect" });
  }
  if (effect.operator !== "changed" && effect.expected === undefined) {
    context.addIssue({ code: "custom", message: "expected is required unless operator is changed" });
  }
});

const pageEffectSchema = z.object({
  kind: z.literal("page"),
  property: z.enum(["url", "title"]),
  operator: z.enum(["equals", "includes", "changed"]),
  expected: comparableValueSchema.optional(),
}).superRefine((effect, context) => {
  if (effect.operator !== "changed" && effect.expected === undefined) {
    context.addIssue({ code: "custom", message: "expected is required unless operator is changed" });
  }
});

export const effectAssertionSchema = z.union([targetEffectSchema, pageEffectSchema]);

export const effectSpecSchema = z.object({
  mode: z.enum(["all", "any"]).default("all"),
  assertions: z.array(effectAssertionSchema).min(1),
});

export type EffectSpec = z.infer<typeof effectSpecSchema>;

export const focusContractSpecSchema = z.object({
  kind: z.enum(["dialog", "update", "route"]),
  trigger: targetRefSchema.optional(),
  destination: targetRefSchema.optional(),
  container: targetRefSchema.optional(),
  closeAction: transitionActionSchema.optional(),
  requireContainment: z.boolean().default(false),
  requireEscape: z.boolean().default(false),
  requireRestore: z.boolean().default(false),
}).superRefine((contract, context) => {
  if (contract.kind === "dialog" && !contract.container) {
    context.addIssue({ code: "custom", message: "dialog focus contracts require a container" });
  }
  if (contract.requireRestore && (!contract.trigger || !contract.closeAction)) {
    context.addIssue({
      code: "custom",
      message: "focus restoration requires both trigger and closeAction",
    });
  }
  if (contract.requireEscape && !contract.container) {
    context.addIssue({ code: "custom", message: "focus escape checks require a container" });
  }
});

export type FocusContractSpec = z.infer<typeof focusContractSpecSchema>;

export const transitionScenarioDraftSchema = z.object({
  schemaVersion: z.literal("1"),
  id: z.string().trim().regex(/^[a-z0-9][a-z0-9._-]*$/),
  description: nonEmpty.optional(),
  primaryContract: z.enum(["input", "perception", "focus"]),
  setup: z.array(transitionActionSchema),
  boundary: z.object({
    pointerAction: transitionActionSchema.optional(),
    keyboardAction: transitionActionSchema,
  }),
  observationTargets: z.array(targetRefSchema),
  expectedEffect: effectSpecSchema,
  focusContract: focusContractSpecSchema.optional(),
  recoveryTarget: targetRefSchema.optional(),
  expectedVerdict: z.enum(["PASS", "FAIL"]).optional(),
}).superRefine((scenario, context) => {
  if (scenario.boundary.pointerAction?.type !== "pointerClick" && scenario.boundary.pointerAction) {
    context.addIssue({ code: "custom", message: "pointerAction must be pointerClick" });
  }
  if (!["press", "type"].includes(scenario.boundary.keyboardAction.type)) {
    context.addIssue({ code: "custom", message: "keyboardAction must be press or type" });
  }
  if (scenario.primaryContract === "input" && !scenario.boundary.pointerAction) {
    context.addIssue({ code: "custom", message: "input contracts require a pointerAction" });
  }
  if (scenario.primaryContract === "focus" && !scenario.focusContract) {
    context.addIssue({ code: "custom", message: "focus contracts require focusContract" });
  }
});

export type TransitionScenarioDraft = z.infer<typeof transitionScenarioDraftSchema>;

export const approvalSchema = z.object({
  status: z.literal("approved"),
  reviewer: nonEmpty,
  promptVersion: nonEmpty,
  model: nonEmpty,
  contentHash: z.string().regex(/^[a-f0-9]{64}$/),
});

export const transitionScenarioSchema = transitionScenarioDraftSchema.safeExtend({
  approval: approvalSchema,
});

export type TransitionScenario = z.infer<typeof transitionScenarioSchema>;

export const transitionManifestSchema = z.object({
  schemaVersion: z.literal("1"),
  id: z.string().trim().regex(/^[a-z0-9][a-z0-9._-]*$/),
  benchmarkVersion: nonEmpty,
  createdAt: z.string().datetime(),
  scenarios: z.array(transitionScenarioSchema).min(1),
  contentHash: z.string().regex(/^[a-f0-9]{64}$/),
});

export type TransitionManifest = z.infer<typeof transitionManifestSchema>;

import { createHash } from "node:crypto";
import type { Page } from "playwright";
import type { TargetRef } from "./schema";
import { resolveTarget } from "./targets";

export interface ActiveElementState {
  connected: boolean;
  id: string | null;
  name: string;
  role: string;
  selector: string | null;
  tag: string | null;
}

export interface TargetState {
  target: TargetRef;
  attributes: Record<string, string>;
  count: number;
  containsFocus: boolean;
  html: string | null;
  state: Record<string, string | boolean | null>;
  text: string;
  visible: boolean;
}

export interface RuntimeEvent {
  type: string;
  target: string;
  key?: string;
  text?: string;
  timestamp: number;
}

export interface CapturedState {
  activeElement: ActiveElementState;
  ariaSnapshot: string;
  events: RuntimeEvent[];
  fingerprint: string;
  targets: TargetState[];
  title: string;
  url: string;
}

/** Browser-side instrumentation installed before scenario navigation. */
export const RUNTIME_INSTRUMENTATION = `(() => {
  const root = globalThis;
  if (root.__datcRuntime) return;
  const events = [];
  let lastMutationAt = Date.now();
  const selector = (node) => {
    if (!(node instanceof Element)) return "document";
    if (node.id) return "#" + CSS.escape(node.id);
    const parts = [];
    let current = node;
    while (current && current !== document.documentElement && parts.length < 5) {
      let part = current.tagName.toLowerCase();
      if (current.parentElement) {
        const siblings = Array.from(current.parentElement.children).filter((item) => item.tagName === current.tagName);
        if (siblings.length > 1) part += ":nth-of-type(" + (siblings.indexOf(current) + 1) + ")";
      }
      parts.unshift(part);
      current = current.parentElement;
    }
    return parts.join(" > ");
  };
  const record = (event) => {
    const item = { type: event.type, target: selector(event.target), timestamp: Date.now() };
    if (event instanceof KeyboardEvent) item.key = event.key;
    events.push(item);
  };
  ["click", "focusin", "focusout", "input", "keydown", "submit"].forEach((type) => {
    document.addEventListener(type, record, true);
  });
  const observe = () => {
    if (!document.documentElement) return;
    const observer = new MutationObserver((mutations) => {
      lastMutationAt = Date.now();
      for (const mutation of mutations) {
        const node = mutation.target instanceof Element ? mutation.target : mutation.target.parentElement;
        const live = node && node.closest('[aria-live], [role="alert"], [role="status"]');
        if (!live) continue;
        events.push({
          type: "live-region",
          target: selector(live),
          text: (live.textContent || "").replace(/\\s+/g, " ").trim().slice(0, 500),
          timestamp: Date.now(),
        });
      }
    });
    observer.observe(document.documentElement, { attributes: true, childList: true, characterData: true, subtree: true });
  };
  if (document.documentElement) observe(); else document.addEventListener("DOMContentLoaded", observe, { once: true });
  root.__datcRuntime = {
    clear: () => { events.length = 0; },
    events: () => events.slice(),
    lastMutationAt: () => lastMutationAt,
  };
})();`;

/** Install runtime evidence collection on the current document and future navigations. */
export async function installRuntimeInstrumentation(page: Page): Promise<void> {
  await page.addInitScript(RUNTIME_INSTRUMENTATION);
  await page.evaluate(RUNTIME_INSTRUMENTATION).catch(() => undefined);
}

/** Clear action-scoped events without removing the mutation observer. */
export async function clearRuntimeEvents(page: Page): Promise<void> {
  await page.evaluate(() => {
    const runtime = (globalThis as typeof globalThis & { __datcRuntime?: { clear(): void } }).__datcRuntime;
    runtime?.clear();
  });
}

/** Wait until DOM mutations have been quiet for the requested interval. */
export async function waitForMutationQuiet(
  page: Page,
  quietMs = 300,
  timeoutMs = 3_000,
): Promise<void> {
  await page.waitForFunction(
    ({ quiet }) => {
      const runtime = (globalThis as typeof globalThis & {
        __datcRuntime?: { lastMutationAt(): number };
      }).__datcRuntime;
      return !runtime || Date.now() - runtime.lastMutationAt() >= quiet;
    },
    { quiet: quietMs },
    { timeout: timeoutMs, polling: Math.min(quietMs, 100) },
  );
}

/** Capture the normalized evidence used by deterministic transition oracles. */
export async function captureState(page: Page, targets: TargetRef[] = []): Promise<CapturedState> {
  const [url, title, activeElement, ariaSnapshot, events] = await Promise.all([
    Promise.resolve(page.url()),
    page.title(),
    captureActiveElement(page),
    page.locator("body").ariaSnapshot().catch(() => ""),
    readEvents(page),
  ]);
  const targetStates = await Promise.all(targets.map((target) => captureTarget(page, target)));
  const normalized = { url, title, activeElement, ariaSnapshot: normalizeText(ariaSnapshot), targets: targetStates };
  return {
    ...normalized,
    events,
    fingerprint: fingerprint(normalized),
  };
}

/** Stable SHA-256 for manifests, pre-states, and normalized evidence. */
export function fingerprint(value: unknown): string {
  return createHash("sha256").update(stableStringify(value)).digest("hex");
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function normalizeText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

async function readEvents(page: Page): Promise<RuntimeEvent[]> {
  return page.evaluate(() => {
    const runtime = (globalThis as typeof globalThis & {
      __datcRuntime?: { events(): RuntimeEvent[] };
    }).__datcRuntime;
    return runtime?.events() ?? [];
  });
}

async function captureActiveElement(page: Page): Promise<ActiveElementState> {
  return page.evaluate(() => {
    const element = document.activeElement;
    if (!(element instanceof HTMLElement) || element === document.body || element === document.documentElement) {
      return { connected: Boolean(element?.isConnected), id: null, name: "", role: "document", selector: null, tag: null };
    }
    const labelledBy = element.getAttribute("aria-labelledby");
    const label = labelledBy ? document.getElementById(labelledBy)?.textContent : null;
    return {
      connected: element.isConnected,
      id: element.id || null,
      name: normalizeBrowserText(element.getAttribute("aria-label") || label || element.textContent || ""),
      role: element.getAttribute("role") || element.tagName.toLowerCase(),
      selector: element.id ? `#${CSS.escape(element.id)}` : browserSelector(element),
      tag: element.tagName.toLowerCase(),
    };
    function normalizeBrowserText(value: string): string { return value.replace(/\s+/g, " ").trim().slice(0, 200); }
    function browserSelector(node: Element): string {
      const parts: string[] = [];
      let current: Element | null = node;
      while (current && current !== document.documentElement && parts.length < 5) {
        let part = current.tagName.toLowerCase();
        const parent: Element | null = current.parentElement;
        if (parent) {
          const siblings = Array.from(parent.children).filter((item) => item.tagName === current?.tagName);
          if (siblings.length > 1) part += `:nth-of-type(${siblings.indexOf(current) + 1})`;
        }
        parts.unshift(part);
        current = parent;
      }
      return parts.join(" > ");
    }
  });
}

async function captureTarget(page: Page, target: TargetRef): Promise<TargetState> {
  const locator = resolveTarget(page, target);
  const count = await locator.count();
  if (count !== 1) {
    return { target, attributes: {}, count, containsFocus: false, html: null, state: {}, text: "", visible: false };
  }
  const element = locator.first();
  const [html, visible, details] = await Promise.all([
    element.evaluate((node) => node.outerHTML.replace(/\s+/g, " ").trim()),
    element.isVisible(),
    element.evaluate((node) => ({
      attributes: Object.fromEntries(Array.from(node.attributes).map((attribute) => [attribute.name, attribute.value])),
      containsFocus: node === document.activeElement || node.contains(document.activeElement),
      text: (node.textContent || "").replace(/\s+/g, " ").trim().slice(0, 1_000),
      state: {
        checked: node.getAttribute("aria-checked") ?? ("checked" in node ? Boolean((node as HTMLInputElement).checked) : null),
        disabled: node.getAttribute("aria-disabled") ?? ("disabled" in node ? Boolean((node as HTMLButtonElement).disabled) : null),
        expanded: node.getAttribute("aria-expanded"),
        hidden: node.getAttribute("aria-hidden"),
        invalid: node.getAttribute("aria-invalid"),
        pressed: node.getAttribute("aria-pressed"),
        selected: node.getAttribute("aria-selected") ?? ("selected" in node ? Boolean((node as HTMLOptionElement).selected) : null),
        value: "value" in node ? String((node as HTMLInputElement).value) : null,
      },
    })),
  ]);
  return { target, count, html, visible, ...details };
}

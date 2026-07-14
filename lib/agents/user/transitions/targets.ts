import type { Locator, Page } from "playwright";
import type { TargetRef } from "./schema";

/** Resolve a target using accessible role/name first, with ID and CSS fallbacks. */
export function resolveTarget(page: Page, target: TargetRef): Locator {
  switch (target.by) {
    case "role":
      return page.getByRole(target.role as Parameters<Page["getByRole"]>[0], {
        name: target.name,
        exact: target.exact,
      });
    case "id":
      return page.locator(`[id=${quoteCssString(target.id)}]`);
    case "css":
      return page.locator(target.selector);
  }
}

export function describeTarget(target: TargetRef): string {
  if (target.by === "role") return `role=${target.role}, name=${JSON.stringify(target.name)}`;
  if (target.by === "id") return `id=${JSON.stringify(target.id)}`;
  return `css=${JSON.stringify(target.selector)}`;
}

function quoteCssString(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\a ")}"`;
}

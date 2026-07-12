import type { Page } from "playwright";

/**
 * Capture the page's ARIA accessibility tree as a YAML-like snapshot string.
 * Falls back to a textual summary if the snapshot API is unavailable.
 */
export async function captureAriaSnapshot(page: Page): Promise<string> {
  try {
    const snapshot = await page.locator("body").ariaSnapshot();
    if (snapshot && snapshot.trim().length > 0) return snapshot;
  } catch {
    // fall through to fallback
  }

  try {
    const title = await page.title();
    const rawHeadings = await page.evaluate(
      `JSON.stringify(Array.from(document.querySelectorAll("h1,h2,h3"))
        .map(function(h){return h.textContent?h.textContent.trim():"";})
        .filter(Boolean).slice(0,20))`
    ) as string | undefined;
    const headings: string[] = rawHeadings ? JSON.parse(rawHeadings) : [];
    return `title: ${title}\nheadings:\n${headings.map((h) => `  - ${h}`).join("\n")}`;
  } catch {
    return "";
  }
}

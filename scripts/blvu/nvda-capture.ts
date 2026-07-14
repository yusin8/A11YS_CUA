import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";
import { fixtureUrl } from "../../lib/blvu_sim/tasks";
import { synthesizeUtterance } from "../../lib/blvu_sim/speech";
import { parseOptions } from "../transitions/cli";

/**
 * 주장 B(발화 충실도) PoC — 우리 쪽 합성 발화 시퀀스 캡처.
 * fixture(shop.html)를 실제 NVDA 사용자처럼 Tab으로 전순회하며,
 * 각 포커스 정지점의 raw(role/name/states) + 합성 발화 1줄을 순서대로 기록한다.
 * NVDA + Speech Logger로 뜬 실제 발화 로그와 요소별 대조하기 위한 "우리 채널" 기준 산출물.
 *
 * 사용: node --import tsx scripts/blvu/nvda-capture.ts [--variant fixed] [--out <경로>] [--max 60]
 * (Windows: bun은 Playwright 파이프 미지원 → Node+tsx. WINDOWS_NOTES.md 참조)
 */

// speech.ts의 FOCUS_SNAPSHOT_JS와 동일 로직 + 순회 사이클 감지용 data-nvda-seen 마킹.
const SNAPSHOT_JS = `(() => {
  let el = document.activeElement;
  if (!el || el === document.body || el === document.documentElement) {
    return { seen: false, onDocument: true, raw: { role: "document", name: document.title || "", states: [], value: null, level: null } };
  }
  const adId = el.getAttribute("aria-activedescendant");
  if (adId) { const ad = document.getElementById(adId); if (ad) el = ad; }
  const seen = el.hasAttribute("data-nvda-seen");
  el.setAttribute("data-nvda-seen", "1");
  const attr = (n) => el.getAttribute(n);
  const tag = el.tagName.toLowerCase();
  const type = (attr("type") || "").toLowerCase();
  let role = attr("role");
  if (!role) {
    if (tag === "a" && el.hasAttribute("href")) role = "link";
    else if (tag === "button" || (tag === "input" && ["button", "submit", "reset"].includes(type))) role = "button";
    else if (tag === "input" && type === "checkbox") role = "checkbox";
    else if (tag === "input" && type === "radio") role = "radio";
    else if (tag === "input" || tag === "textarea") role = "textbox";
    else if (tag === "select") role = "combobox";
    else if (/^h[1-6]$/.test(tag)) role = "heading";
    else if (tag === "dialog") role = "dialog";
    else role = tag;
  }
  let name = attr("aria-label") || "";
  if (!name && attr("aria-labelledby")) {
    name = attr("aria-labelledby").split(/\\s+/)
      .map((id) => { const t = document.getElementById(id); return t ? t.textContent : ""; })
      .join(" ").trim();
  }
  if (!name && el.labels && el.labels.length) name = el.labels[0].textContent.trim();
  if (!name) name = (el.textContent || "").replace(/\\s+/g, " ").trim().slice(0, 80);
  if (!name) name = attr("placeholder") || attr("alt") || attr("title") || "";
  const states = [];
  if (el.disabled || attr("aria-disabled") === "true") states.push("disabled");
  if (attr("aria-expanded") === "true") states.push("expanded");
  if (attr("aria-expanded") === "false") states.push("collapsed");
  if (el.checked === true || attr("aria-checked") === "true") states.push("checked");
  if (el.checked === false && (role === "checkbox" || role === "radio")) states.push("unchecked");
  if (el.required || attr("aria-required") === "true") states.push("required");
  const value = ("value" in el && role === "textbox") ? String(el.value) : null;
  const level = /^h[1-6]$/.test(tag) ? Number(tag[1]) : null;
  return { seen, onDocument: false, raw: { role, name, states, value, level } };
})()`;

const options = parseOptions();
const variant = (options.get("variant") ?? "fixed") as "fixed" | "broken";
const maxTabs = Number(options.get("max") ?? "60");
const outPath = options.get("out") ?? `docs/results/nvda-our-utterances-${variant}.json`;

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  await page.goto(fixtureUrl(variant), { waitUntil: "domcontentloaded", timeout: 30_000 });
  await page.evaluate("document.body.focus && document.body.focus()");

  const seq: { index: number; role: string; name: string; states: string[]; utterance: string }[] = [];
  for (let i = 0; i < maxTabs; i++) {
    await page.keyboard.press("Tab");
    const snap = (await page.evaluate(SNAPSHOT_JS)) as {
      seen: boolean; onDocument: boolean;
      raw: { role: string; name: string; states: string[]; value: string | null; level: number | null };
    };
    if (snap.onDocument) continue;
    if (snap.seen) break; // 순회가 처음 본 요소로 되돌아옴 = 한 바퀴 완료
    const { utterance } = synthesizeUtterance(snap.raw);
    seq.push({ index: seq.length, role: snap.raw.role, name: snap.raw.name, states: snap.raw.states, utterance });
  }

  const out = path.resolve(process.cwd(), outPath);
  await fs.mkdir(path.dirname(out), { recursive: true });
  await fs.writeFile(out, JSON.stringify({ variant, capturedAt: null, count: seq.length, sequence: seq }, null, 2), "utf8");
  console.log(`우리 발화 시퀀스 ${seq.length}개 캡처 (variant=${variant}) → ${outPath}`);
  for (const s of seq) console.log(`  [${s.index}] ${s.utterance}`);
} finally {
  await browser.close();
}

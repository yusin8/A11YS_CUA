import fs from "node:fs/promises";
import path from "node:path";
import { chromium, type Page } from "playwright";

/**
 * 사이트 드리프트 검사: A11y-CUA 녹화 시점(2025-08~09)의 DOM 스냅샷 vs 오늘의 실제 페이지.
 * 동일 추출기(가시 인터랙티브 요소의 접근 가능한 라벨)를 양쪽에 돌려 겹침률로 변화량을 잰다.
 * 사용: bun scripts/blvu/site-drift.ts
 */

const ROOT = path.resolve(process.cwd());
const REC = (p: string) => path.join(ROOT, "datasets/a11y-cua/reduced", p);

/** 과업별 (녹화 스냅샷 선택 규칙, 라이브 URL) */
const CHECKS: { task: string; urlPattern: RegExp; liveUrl: string }[] = [
  { task: "1 구글 검색결과", urlPattern: /google\.com\/search\?q=how\+to/, liveUrl: "https://www.google.com/search?q=how+to+do+literature+review" },
  { task: "3 애플 맥북에어", urlPattern: /apple\.com\/macbook-air/, liveUrl: "https://www.apple.com/macbook-air/" },
  { task: "7 구글 폼", urlPattern: /docs\.google\.com\/forms/, liveUrl: "" }, // liveUrl은 녹화 json의 url 사용
  { task: "11 익스피디아 랜딩", urlPattern: /^https:\/\/www\.expedia\.com\/$/, liveUrl: "https://www.expedia.com/" },
  { task: "57 유튜브 시청페이지", urlPattern: /youtube\.com\/watch\?v=figrl0aOULs/, liveUrl: "https://www.youtube.com/watch?v=figrl0aOULs" },
];

const EXTRACT_JS = `(() => {
  const labels = new Set();
  const nodes = document.querySelectorAll("a, button, input, select, textarea, [role='button'], [role='link'], [role='checkbox'], [role='radio'], [role='tab'], [role='menuitem']");
  for (const el of nodes) {
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) continue;
    let t = el.getAttribute("aria-label") || el.textContent || el.getAttribute("placeholder") || el.getAttribute("title") || "";
    t = t.replace(/\\s+/g, " ").trim().toLowerCase().slice(0, 60);
    if (t.length >= 2) labels.add(t);
    if (labels.size >= 120) break;
  }
  return { title: document.title, labels: [...labels] };
})()`;

interface Snapshot { title: string; labels: string[] }

async function findRecorded(taskDirId: string, pattern: RegExp): Promise<{ html: string; url: string } | null> {
  const dir = REC(`BLVU/BLVU1/${taskDirId}/web_logs`);
  for (const file of (await fs.readdir(dir)).sort()) {
    if (!file.endsWith(".json") || file.includes("a11y_tree")) continue;
    const meta = JSON.parse(await fs.readFile(path.join(dir, file), "utf8")) as { url?: string };
    if (!meta.url || !pattern.test(meta.url)) continue;
    const htmlFile = path.join(dir, file.replace(/\.json$/, ".html"));
    try {
      return { html: await fs.readFile(htmlFile, "utf8"), url: meta.url };
    } catch { continue; } // 짝 html 없으면 다음 후보
  }
  return null;
}

function botWall(snapshot: Snapshot): boolean {
  const t = snapshot.title.toLowerCase();
  return /robot|captcha|denied|unusual traffic|access to this page|verify/.test(t) || snapshot.labels.length < 3;
}

const browser = await chromium.launch({ headless: true });
console.log("과업 | 녹화 title | 라이브 title | 라벨 겹침(녹화∩라이브/녹화) | 판정");
console.log("---|---|---|---|---");
for (const check of CHECKS) {
  const taskDirId = check.task.split(" ")[0];
  const recorded = await findRecorded(taskDirId, check.urlPattern);
  if (!recorded) { console.log(`${check.task} | (스냅샷 못 찾음) | - | - | ⚠️ 수동확인`); continue; }
  const liveUrl = check.liveUrl || recorded.url;

  // 녹화 DOM: JS 끔 + 네트워크 차단 → 스냅샷 그대로 측정
  const recCtx = await browser.newContext({ javaScriptEnabled: false });
  const recPage = await recCtx.newPage();
  await recPage.route("**/*", (route) => route.abort());
  await recPage.setContent(recorded.html, { waitUntil: "domcontentloaded", timeout: 15000 }).catch(() => undefined);
  const recSnap = (await recPage.evaluate(EXTRACT_JS)) as Snapshot;
  await recCtx.close();

  // 라이브 페이지
  const liveCtx = await browser.newContext({ locale: "en-US" });
  const livePage: Page = await liveCtx.newPage();
  let liveSnap: Snapshot = { title: "(로드 실패)", labels: [] };
  try {
    await livePage.goto(liveUrl, { waitUntil: "domcontentloaded", timeout: 25000 });
    await livePage.waitForTimeout(3000);
    liveSnap = (await livePage.evaluate(EXTRACT_JS)) as Snapshot;
  } catch { /* 로드 실패도 결과 */ }
  await liveCtx.close();

  const recSet = new Set(recSnap.labels);
  const overlap = [...recSet].filter((l) => liveSnap.labels.includes(l)).length;
  const ratio = recSet.size ? overlap / recSet.size : 0;
  const wall = botWall(liveSnap);
  const verdict = wall ? "🚫 봇월/로드실패" : ratio >= 0.5 ? "✅ 유지" : ratio >= 0.25 ? "⚠️ 부분 변화" : "❌ 큰 변화";
  console.log(`${check.task} | ${recSnap.title.slice(0, 30)} | ${liveSnap.title.slice(0, 30)} | ${overlap}/${recSet.size} (${Math.round(ratio * 100)}%) | ${verdict}`);
}
await browser.close();

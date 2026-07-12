import type { Page } from "playwright";
import { skipPastJS } from "./keyboard_nav";
import { getCheck4Params, getMethodLabels, type Check4Params } from "../rules/keyboard_rules";

/**
 * 검사4: 키보드 포커스 표시기 실측 모듈.
 *
 * 스펙("사용자 에이전트 규칙 정의: 키보드" 검사4)의 ① 구분 방식 8종(a~h) 감지와
 * ② 변별 기준(명도 대비 3:1, 형태 차이, 클리핑 3변, 면적)을 코드 기준으로 판정한다.
 *
 * 중요: UA 기본 표시기는 :focus-visible에 걸려 프로그램적 focus()로는 나타나지
 * 않는 경우가 있어, "실제 Tab 키 순회"로 초점을 이동시키며 전/후 계산 스타일을
 * 비교한다 (초점 전 스냅샷은 순회 시작 전 일괄 캡처).
 */

export interface FocusIndicatorResult {
  xpath: string;
  focused: boolean;            // 이번 순회에서 실제 초점 도달 여부
  methods: string[];           // ①에서 감지된 구분 방식 (a~h 코드)
  methodLabels: string[];      // 사람이 읽는 방식 이름
  passedMethod: string | null; // ②를 통과한 방식
  verdict: "pass" | "fail" | "advisory";
  detail: string;              // 판정 근거
}

// 방식 라벨(a~h)·판정 임계값은 rules/data/*.json 에서 호출 시점 로드(핫리로드) — RULES.md 참조

// ── 브라우저 측 스냅샷 코드 (문자열 evaluate — __name 주입 회피) ──────────────
const SNAP_FN = `function snap(el){
  if(!el) return null;
  var s=getComputedStyle(el);
  function ps(p){ try{ var q=getComputedStyle(el,p);
    return {content:q.content,display:q.display,visibility:q.visibility,opacity:q.opacity,
      outlineWidth:q.outlineWidth,outlineStyle:q.outlineStyle,
      borderWidth:[q.borderTopWidth,q.borderRightWidth,q.borderBottomWidth,q.borderLeftWidth].join(" "),
      boxShadow:q.boxShadow,bgImage:q.backgroundImage};
  }catch(e){return null;} }
  var r=el.getBoundingClientRect();
  var clips=[],node=el.parentElement,d=0;
  while(node&&node.nodeType===1&&d<12){
    var cs=getComputedStyle(node);
    if(cs.overflow!=="visible"||cs.overflowX!=="visible"||cs.overflowY!=="visible"||cs.clipPath!=="none"){
      var cr=node.getBoundingClientRect();
      clips.push({x:cr.x,y:cr.y,w:cr.width,h:cr.height});
    }
    node=node.parentElement;d++;
  }
  var bgNode=el.parentElement,adjBg="rgb(255, 255, 255)",d2=0;
  while(bgNode&&bgNode.nodeType===1&&d2<15){
    var bs=getComputedStyle(bgNode).backgroundColor;
    var m=bs.match(/rgba?\\(([^)]+)\\)/);
    var alpha=m&&m[1].split(",").length===4?parseFloat(m[1].split(",")[3]):1;
    if(m&&alpha>=0.1){adjBg=bs;break;}
    bgNode=bgNode.parentElement;d2++;
  }
  return {
    rect:{x:r.x,y:r.y,w:r.width,h:r.height},
    outline:{style:s.outlineStyle,width:s.outlineWidth,color:s.outlineColor,offset:s.outlineOffset},
    borders:{
      top:s.borderTopWidth+"|"+s.borderTopStyle+"|"+s.borderTopColor,
      right:s.borderRightWidth+"|"+s.borderRightStyle+"|"+s.borderRightColor,
      bottom:s.borderBottomWidth+"|"+s.borderBottomStyle+"|"+s.borderBottomColor,
      left:s.borderLeftWidth+"|"+s.borderLeftStyle+"|"+s.borderLeftColor},
    boxShadow:s.boxShadow,tdl:s.textDecorationLine,tdc:s.textDecorationColor,color:s.color,
    bg:s.backgroundColor,bgImage:s.backgroundImage,transform:s.transform,
    display:s.display,visibility:s.visibility,opacity:s.opacity,
    childCount:el.childNodes.length,
    pseudoBefore:ps("::before"),pseudoAfter:ps("::after"),
    clips:clips,adjBg:adjBg
  };
}`;

function snapAllJS(xpaths: string[]): string {
  return `(function(){
    ${SNAP_FN}
    var xps=${JSON.stringify(xpaths)},out={};
    for(var i=0;i<xps.length;i++){
      try{
        var el=document.evaluate(xps[i],document,null,XPathResult.FIRST_ORDERED_NODE_TYPE,null).singleNodeValue;
        out[xps[i]]=snap(el);
      }catch(e){out[xps[i]]=null;}
    }
    return JSON.stringify(out); // 프로토타입 오염 사이트 대응
  })()`;
}

const ACTIVE_XPATH_JS = `(function(){
  var el=document.activeElement;
  if(!el||el===document.body||el===document.documentElement)return null;
  if(el.id)return'//*[@id="'+el.id+'"]';
  var parts=[],node=el;
  while(node&&node.nodeType===1&&node!==document.documentElement){
    var idx=1,sib=node.previousElementSibling;
    while(sib){if(sib.tagName===node.tagName)idx++;sib=sib.previousElementSibling;}
    parts.unshift(node.tagName.toLowerCase()+"["+idx+"]");
    node=node.parentElement;
  }
  return"/html/"+parts.join("/");
})()`;

function snapOneJS(xpath: string): string {
  return `(function(){
    ${SNAP_FN}
    try{
      var el=document.evaluate(${JSON.stringify(xpath)},document,null,XPathResult.FIRST_ORDERED_NODE_TYPE,null).singleNodeValue;
      return JSON.stringify(snap(el)); // 프로토타입 오염 사이트 대응
    }catch(e){return null;}
  })()`;
}

/** JSON 문자열 evaluate 결과 파싱 헬퍼 */
function parseJson<T>(raw: unknown): T | null {
  if (typeof raw !== "string") return null;
  try { return JSON.parse(raw) as T; } catch { return null; }
}

// ── 색/수치 유틸 ────────────────────────────────────────────────────────────
type RGBA = { r: number; g: number; b: number; a: number };

function parseColor(str: string | undefined): RGBA | null {
  if (!str) return null;
  const s = str.trim().toLowerCase();
  if (s === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  let m = s.match(/rgba?\(([^)]+)\)/);
  if (m) {
    const p = m[1].split(",").map((v) => parseFloat(v));
    return { r: p[0], g: p[1], b: p[2], a: p.length === 4 ? p[3] : 1 };
  }
  m = s.match(/^#([0-9a-f]{6})$/);
  if (m) {
    const n = parseInt(m[1], 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: 1 };
  }
  return null;
}

function luminance(c: RGBA): number {
  const f = (v: number) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
}

function contrast(c1: string | undefined, c2: string | undefined): number {
  const a = parseColor(c1), b = parseColor(c2);
  if (!a || !b) return 0;
  const l1 = luminance(a), l2 = luminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

const alphaOf = (s: string | undefined) => parseColor(s)?.a ?? 0;
const px = (s: string | undefined) => (s ? parseFloat(s) || 0 : 0);

function matrixScale(t: string | undefined): number {
  if (!t || t === "none") return 1;
  const m = t.match(/matrix\(([^)]+)\)/);
  if (!m) return 1;
  const p = m[1].split(",").map(Number);
  return Math.sqrt(p[0] * p[0] + p[1] * p[1]);
}

function matrixAngle(t: string | undefined): number {
  if (!t || t === "none") return 0;
  const m = t.match(/matrix\(([^)]+)\)/);
  if (!m) return 0;
  const p = m[1].split(",").map(Number);
  return (Math.atan2(p[1], p[0]) * 180) / Math.PI;
}

// ── 판정 ────────────────────────────────────────────────────────────────────
type Snap = any;

function detectMethods(b: Snap, a: Snap): string[] {
  const methods: string[] = [];
  // a. UA 기본: outline-style auto + width>0 + 불투명
  if (a.outline.style === "auto" && px(a.outline.width) > 0 && alphaOf(a.outline.color) > 0) methods.push("a");
  // b. 단색 윤곽선: outline/border/box-shadow 변화
  const outlineOn =
    b.outline.style !== a.outline.style && a.outline.style !== "none" && a.outline.style !== "auto" && px(a.outline.width) > 0;
  const borderChanged = ["top", "right", "bottom", "left"].some((side) => {
    if (b.borders[side] === a.borders[side]) return false;
    return px(a.borders[side].split("|")[0]) > 0;
  });
  const shadowChanged = b.boxShadow !== a.boxShadow && a.boxShadow !== "none";
  const pseudoBorder = ["pseudoBefore", "pseudoAfter"].some((k) => {
    const pb = b[k], pa = a[k];
    if (!pb || !pa) return false;
    return pb.outlineWidth !== pa.outlineWidth || pb.borderWidth !== pa.borderWidth ||
      (pb.boxShadow !== pa.boxShadow && pa.boxShadow !== "none");
  });
  if (outlineOn || borderChanged || shadowChanged || pseudoBorder) methods.push("b");
  // c. 텍스트 밑줄 토글
  if ((b.tdl.includes("underline")) !== (a.tdl.includes("underline"))) methods.push("c");
  // d. 배경 생성 (alpha <0.1 → ≥0.1)
  if (alphaOf(b.bg) < 0.1 && alphaOf(a.bg) >= 0.1) methods.push("d");
  // e. 그래디언트 추가/색 정지점 변화
  const bg1 = b.bgImage || "", bg2 = a.bgImage || "";
  if ((!bg1.includes("gradient(") && bg2.includes("gradient(")) ||
      (bg1.includes("gradient(") && bg2.includes("gradient(") && bg1 !== bg2)) methods.push("e");
  // f. 확대/축소
  if (Math.abs(matrixScale(b.transform) - matrixScale(a.transform)) > 0.001 ||
      Math.abs(b.rect.w - a.rect.w) > 0.5 || Math.abs(b.rect.h - a.rect.h) > 0.5) methods.push("f");
  // g. 회전
  if (Math.abs(matrixAngle(b.transform) - matrixAngle(a.transform)) > 0.05) methods.push("g");
  // h. 콘텐츠 추가/제거
  const toggled = (x: string, y: string, off: string) => (x === off) !== (y === off);
  const pseudoContent = ["pseudoBefore", "pseudoAfter"].some((k) => {
    const pb = b[k], pa = a[k];
    if (!pb || !pa) return false;
    return (pb.content === "none") !== (pa.content === "none") ||
      toggled(pb.display, pa.display, "none") || toggled(pb.visibility, pa.visibility, "hidden") ||
      (parseFloat(pb.opacity) === 0) !== (parseFloat(pa.opacity) === 0);
  });
  if (b.childCount !== a.childCount || pseudoContent ||
      toggled(b.display, a.display, "none") || toggled(b.visibility, a.visibility, "hidden") ||
      (parseFloat(b.opacity) === 0) !== (parseFloat(a.opacity) === 0)) methods.push("h");
  return methods;
}

/** ②의 클리핑(P.clipSidesMin변 이상)·면적 근사 검사 — a/b 방식 공용 */
function clipAndArea(b: Snap, a: Snap, thickness: number, P: Check4Params): { ok: boolean; why: string } {
  const r = a.rect;
  const off = px(a.outline.offset);
  const ind = { x: r.x - off - thickness, y: r.y - off - thickness, w: r.w + 2 * (off + thickness), h: r.h + 2 * (off + thickness) };
  let visibleSides = 4;
  for (const c of a.clips as { x: number; y: number; w: number; h: number }[]) {
    let sides = 0;
    if (ind.y >= c.y) sides++;                       // top
    if (ind.y + ind.h <= c.y + c.h) sides++;          // bottom
    if (ind.x >= c.x) sides++;                        // left
    if (ind.x + ind.w <= c.x + c.w) sides++;          // right
    visibleSides = Math.min(visibleSides, sides);
  }
  if (visibleSides < P.clipSidesMin) return { ok: false, why: `클리핑으로 표시기 변이 ${visibleSides}개만 표시(${P.clipSidesMin}변 미만)` };
  const effective = thickness * (visibleSides / 4);
  if (effective < P.effectiveThicknessMin) return { ok: false, why: `표시기 면적 부족 — 두께 ${thickness}px(유효 ${effective.toFixed(1)}px) < 기준 ${P.effectiveThicknessMin}px 둘레` };
  return { ok: true, why: "" };
}

function judgeMethod2(method: string, b: Snap, a: Snap, P: Check4Params): { pass: boolean; why: string } {
  const adjBg = a.adjBg;
  switch (method) {
    case "a": {
      const c = contrast(a.outline.color, adjBg);
      if (c < P.contrastMin) return { pass: false, why: `표시기-배경 명도 대비 ${c.toFixed(2)}:1 < ${P.contrastMin}:1` };
      if (px(a.outline.width) === px(b.outline.width))
        return { pass: false, why: "outline-width 형태 변화 없음 (색상 변화만으로는 불충족)" };
      // 보정: outline-style:auto(UA 렌더)는 계산값 width가 실제 그려지는 링 두께보다
      // 작게 보고됨(크로뮴은 2톤 ≥2px 링을 그림) → 실효 두께 최소 P.uaMinThickness로 판정
      const uaThickness = Math.max(px(a.outline.width), P.uaMinThickness);
      const ca = clipAndArea(b, a, uaThickness, P);
      return ca.ok
        ? { pass: true, why: `UA 기본 표시기 — 대비 ${c.toFixed(2)}:1, 형태 변화·표시 면적 충족 (UA 렌더 두께 보정)` }
        : { pass: false, why: ca.why };
    }
    case "b": {
      // 표시기 후보: outline > border(변화 변) > box-shadow
      let color = "", thickness = 0, shape = false;
      if (b.outline.style !== a.outline.style && a.outline.style !== "none" && px(a.outline.width) > 0) {
        color = a.outline.color; thickness = px(a.outline.width);
        shape = px(a.outline.width) !== px(b.outline.width);
      } else {
        for (const side of ["top", "right", "bottom", "left"]) {
          if (b.borders[side] !== a.borders[side]) {
            const [w, , c] = a.borders[side].split("|");
            if (px(w) > 0) { color = c; thickness = Math.max(thickness, px(w)); shape = shape || px(w) !== px(b.borders[side].split("|")[0]); }
          }
        }
        if (!color && b.boxShadow !== a.boxShadow && a.boxShadow !== "none") {
          const m = a.boxShadow.match(/rgba?\([^)]+\)/);
          color = m ? m[0] : "";
          const nums = (a.boxShadow.match(/-?\d+(\.\d+)?px/g) || []).map(px);
          thickness = nums.length >= 4 ? Math.abs(nums[3]) + Math.abs(nums[2]) / 2 : (nums[2] ? Math.abs(nums[2]) / 2 : 1);
          const numsB = (b.boxShadow.match(/-?\d+(\.\d+)?px/g) || []).map(px);
          shape = JSON.stringify(nums) !== JSON.stringify(numsB);
        }
      }
      if (!color) return { pass: false, why: "표시기 색·형태를 산출하지 못함" };
      const c = contrast(color, adjBg);
      if (c < P.contrastMin) return { pass: false, why: `표시기-배경 명도 대비 ${c.toFixed(2)}:1 < ${P.contrastMin}:1` };
      if (!shape) return { pass: false, why: "두께·확산 등 형태 변화 없이 색상만 변화 — 스펙상 불충족" };
      const ca = clipAndArea(b, a, thickness, P);
      return ca.ok
        ? { pass: true, why: `윤곽선 표시기 — 대비 ${c.toFixed(2)}:1, 두께 ${thickness}px, 형태 변화 충족` }
        : { pass: false, why: ca.why };
    }
    case "c": {
      const deco = a.tdc && a.tdc !== "currentcolor" ? a.tdc : a.color;
      const bg = alphaOf(a.bg) >= 0.1 ? a.bg : adjBg;
      const c = contrast(deco, bg);
      return c >= P.contrastMin
        ? { pass: true, why: `밑줄-배경 명도 대비 ${c.toFixed(2)}:1 충족` }
        : { pass: false, why: `밑줄-배경 명도 대비 ${c.toFixed(2)}:1 < ${P.contrastMin}:1` };
    }
    case "d": {
      const before = alphaOf(b.bg) >= 0.1 ? b.bg : adjBg;
      const c = contrast(a.bg, before);
      return c >= P.contrastMin
        ? { pass: true, why: `배경 생성 — 전/후 명도 대비 ${c.toFixed(2)}:1 충족` }
        : { pass: false, why: `배경 전/후 명도 대비 ${c.toFixed(2)}:1 < ${P.contrastMin}:1` };
    }
    case "e": {
      const stops = (a.bgImage.match(/rgba?\([^)]+\)|#[0-9a-fA-F]{6}/g) || []) as string[];
      const before = alphaOf(b.bg) >= 0.1 ? b.bg : adjBg;
      for (const s of stops) if (contrast(s, before) >= P.contrastMin)
        return { pass: true, why: `그래디언트 색 정지점 대비 ${contrast(s, before).toFixed(2)}:1 충족` };
      return { pass: false, why: `그래디언트 모든 색 정지점이 배경과 명도 대비 ${P.contrastMin}:1 미만` };
    }
    case "f": {
      const s1 = matrixScale(b.transform), s2 = matrixScale(a.transform);
      const scaleRate = s1 > 0 ? Math.abs(s2 - s1) / s1 : 0;
      const wRate = b.rect.w > 0 ? Math.abs(a.rect.w - b.rect.w) / b.rect.w : 0;
      const hRate = b.rect.h > 0 ? Math.abs(a.rect.h - b.rect.h) / b.rect.h : 0;
      const rate = Math.max(scaleRate, wRate, hRate) * 100;
      return rate >= P.scaleChangeMin
        ? { pass: true, why: `확대/축소 변화율 ${rate.toFixed(1)}% ≥ ${P.scaleChangeMin}%` }
        : { pass: false, why: `확대/축소 변화율 ${rate.toFixed(1)}% < ${P.scaleChangeMin}%` };
    }
    case "g": {
      const d = Math.abs(matrixAngle(a.transform) - matrixAngle(b.transform));
      return d >= P.rotationChangeMin
        ? { pass: true, why: `회전 각도 변화 ${d.toFixed(1)}° ≥ ${P.rotationChangeMin}°` }
        : { pass: false, why: `회전 각도 변화 ${d.toFixed(1)}° < ${P.rotationChangeMin}°` };
    }
    case "h":
      return { pass: true, why: "콘텐츠 추가/제거 방식 — 스펙상 추가 조건 없음" };
    default:
      return { pass: false, why: "알 수 없는 방식" };
  }
}

function judge(xpath: string, b: Snap | null, a: Snap | null): FocusIndicatorResult {
  // 판정 임계값·라벨을 호출 시점에 로드 — JSON 편집이 재시작 없이 다음 진단에 반영(핫리로드)
  const P = getCheck4Params();
  const METHOD_LABELS = getMethodLabels();
  if (!b || !a) {
    return { xpath, focused: !!a, methods: [], methodLabels: [], passedMethod: null,
      verdict: "advisory", detail: "초점 전/후 상태를 캡처하지 못해 판정 보류" };
  }
  let methods: string[];
  try { methods = detectMethods(b, a); } catch {
    return { xpath, focused: true, methods: [], methodLabels: [], passedMethod: null,
      verdict: "advisory", detail: "스타일 비교 중 오류 — 판정 보류" };
  }
  const labels = methods.map((m) => METHOD_LABELS[m]);
  if (methods.length === 0) {
    return { xpath, focused: true, methods, methodLabels: labels, passedMethod: null,
      verdict: "fail",
      detail: "① 초점 전/후 시각 변화 없음 — 8가지 구분 방식(표시기·밑줄·배경·확대 등) 어느 것도 감지되지 않음" };
  }
  const reasons: string[] = [];
  for (const m of methods) {
    try {
      const r = judgeMethod2(m, b, a, P);
      if (r.pass) {
        return { xpath, focused: true, methods, methodLabels: labels, passedMethod: m,
          verdict: "pass", detail: `[${METHOD_LABELS[m]}] ${r.why}` };
      }
      reasons.push(`[${METHOD_LABELS[m]}] ${r.why}`);
    } catch { reasons.push(`[${METHOD_LABELS[m]}] 판정 오류`); }
  }
  return { xpath, focused: true, methods, methodLabels: labels, passedMethod: null,
    verdict: "fail", detail: `① 구분 방식은 감지됐으나 ② 변별 기준 미충족: ${reasons.join(" / ")}` };
}

// ── 캡처 드라이버 ───────────────────────────────────────────────────────────
export async function captureFocusIndicators(
  page: Page,
  expectedXpaths: string[],
  maxTabs = 300
): Promise<FocusIndicatorResult[]> {
  const targets = expectedXpaths.slice(0, 120); // 성능 상한
  if (targets.length === 0) return [];

  // 1) 초점 전(before) 상태 일괄 캡처
  await page.evaluate(`(function(){var el=document.activeElement;if(el&&el.blur)el.blur();})()`);
  const before = parseJson<Record<string, Snap | null>>(await page.evaluate(snapAllJS(targets))) ?? {};

  // 2) 실제 Tab 순회로 각 요소에 초점을 주며 after 캡처 (:focus-visible 정상 발동)
  const after: Record<string, Snap | null> = {};
  const seen = new Set<string>();
  let consecutiveBody = 0;
  let prev: string | null = null;
  let skipTabOnce = false;

  for (let i = 0; i < maxTabs && Object.keys(after).length < targets.length; i++) {
    if (skipTabOnce) skipTabOnce = false;
    else await page.keyboard.press("Tab");
    const xp = (await page.evaluate(ACTIVE_XPATH_JS)) as string | null;
    if (!xp) { if (++consecutiveBody > 30) break; continue; }
    consecutiveBody = 0;
    if (prev !== null && xp === prev) {
      // 포커스 정지(iframe 내부 순회·트랩) — 측정 커버리지를 위해 다음 요소로 건너뛰고 계속
      const res = (await page.evaluate(skipPastJS(xp))) as string;
      if (res !== "moved") break; // end/fail — 더 진행 불가
      skipTabOnce = true;
      prev = null;
      continue;
    }
    if (seen.has(xp)) break;                 // 순환 완료
    seen.add(xp);
    prev = xp;
    if (targets.includes(xp) && !(xp in after)) {
      after[xp] = parseJson<Snap>(await page.evaluate(snapOneJS(xp)));
    }
  }

  return targets.map((xp) => judge(xp, before[xp] ?? null, (xp in after ? after[xp] : null)));
}

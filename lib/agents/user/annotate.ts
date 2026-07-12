import type { Page } from "playwright";
import type { CheckFinding } from "./types";

/**
 * 진단에서 실패(fail)로 판정된 요소들을 실제 페이지 위에 색상 박스로 표시하고
 * 전체 페이지 스크린샷을 캡처한다. 키보드 접근성은 "어디가" 문제인지 시각적으로
 * 보여줄 때 설득력이 크므로, 정적 목록 대신 실측 지점을 화면에 오버레이한다.
 */

// 검사별 색상 (조작=주황 / 접근·이탈=빨강 / 표시기=파랑)
const RULE_COLORS: Record<string, string> = {
  "검사1": "#f59e0b",
  "검사2": "#ef4444",
  "검사4": "#3b82f6",
};
const RULE_LABELS: Record<string, string> = {
  "검사1": "검사1 조작 불가",
  "검사2": "검사2 접근·이탈 불가",
  "검사4": "검사4 표시기 부재",
};

export interface AnnotateResult {
  buffer: Buffer;
  counts: Record<string, number>; // 검사별 실제 표시된 박스 수
  total: number;
}

/** 브라우저에 주입해 오버레이 박스+범례를 그린다. (tsx __name 회피 위해 문자열) */
function overlayJS(items: { xpath: string; color: string; rule: string }[]): string {
  return `(function(items){
    // 기존 오버레이 제거(재실행 대비)
    Array.prototype.slice.call(document.querySelectorAll('[data-a11y-anno]')).forEach(function(n){n.remove();});
    var counts = {};
    items.forEach(function(it){
      var el;
      try { el = document.evaluate(it.xpath, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue; } catch(e){ return; }
      if(!el) return;
      var r = el.getBoundingClientRect();
      if(r.width===0 && r.height===0) return;
      counts[it.rule] = (counts[it.rule]||0)+1;
      var big = (r.width*r.height) > 90000; // 큰 컨테이너는 테두리만, 작은 컨트롤은 옅은 채우기
      var box = document.createElement('div');
      box.setAttribute('data-a11y-anno','1');
      box.style.cssText = 'position:absolute;z-index:2147483000;pointer-events:none;box-sizing:border-box;'
        + 'border:3px solid '+it.color+';border-radius:2px;'
        + (big ? '' : 'background:'+it.color+'22;')
        + 'left:'+(r.left+window.scrollX)+'px;top:'+(r.top+window.scrollY)+'px;'
        + 'width:'+Math.max(r.width,8)+'px;height:'+Math.max(r.height,8)+'px;';
      document.body.appendChild(box);
    });
    return JSON.stringify(counts);
  })(${JSON.stringify(items)})`;
}

function legendJS(legend: { color: string; label: string; count: number }[]): string {
  return `(function(legend){
    var box = document.createElement('div');
    box.setAttribute('data-a11y-anno','1');
    box.style.cssText='position:absolute;z-index:2147483600;top:12px;left:12px;background:rgba(17,24,39,0.93);color:#fff;'
      +'font:600 13px/1.5 -apple-system,sans-serif;padding:12px 14px;border-radius:8px;box-shadow:0 4px 14px rgba(0,0,0,.3);';
    var html='<div style="font-size:14px;margin-bottom:6px">⌨️ 키보드 접근성 실패 지점</div>';
    legend.forEach(function(l){
      html+='<div style="display:flex;align-items:center;gap:8px;margin:3px 0">'
        +'<span style="width:14px;height:14px;border:3px solid '+l.color+';border-radius:2px;display:inline-block"></span>'
        +'<span>'+l.label+' — '+l.count+'건</span></div>';
    });
    box.innerHTML=html;
    document.body.appendChild(box);
  })(${JSON.stringify(legend)})`;
}

/** 실패 finding들을 페이지에 표시하고 전체 스크린샷 버퍼를 반환한다. */
export async function annotateFailures(
  page: Page,
  findings: CheckFinding[]
): Promise<AnnotateResult> {
  const items = findings
    .filter((f) => f.verdict === "fail" && f.xpath)
    .map((f) => {
      const rule = f.subCheckId.split("-")[0];
      return { xpath: f.xpath, color: RULE_COLORS[rule] ?? "#ef4444", rule };
    });

  if (items.length === 0) {
    const buffer = await page.screenshot({ fullPage: true });
    return { buffer, counts: {}, total: 0 };
  }

  const countsRaw = (await page.evaluate(overlayJS(items))) as string;
  const counts = JSON.parse(countsRaw || "{}") as Record<string, number>;
  const legend = Object.entries(counts).map(([rule, count]) => ({
    color: RULE_COLORS[rule] ?? "#ef4444",
    label: RULE_LABELS[rule] ?? rule,
    count,
  }));
  await page.evaluate(legendJS(legend));

  const buffer = await page.screenshot({ fullPage: true });
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  return { buffer, counts, total };
}

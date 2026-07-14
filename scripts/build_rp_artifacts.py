#!/usr/bin/env python3
"""Build the RP demo report (HTML) and the RP slide deck (PPTX) from a real DATC run.

Reads a completed transition run's results.jsonl + evidence screenshots, maps the
J-scenario failures to actual fixture verdicts, copies evidence into docs/demo/assets/,
and emits:
  - docs/demo/datc-demo.html   (openable demo: scene -> DATC verdict + recovery + screenshot)
  - docs/0713 사용자 에이전트 RP.pptx  (the RP as real slides, incl. a demo slide)

Usage: python3 scripts/build_rp_artifacts.py --run rp-demo
"""
import argparse, json, os, shutil, html
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FONT = "Malgun Gothic"  # Korean-capable; PowerPoint substitutes if absent

# J-scenario (J씨) failure -> real fixture pair
DEMO = [
    {"scene": "① 날짜 필터 적용 후 '바뀐 결과 수'가 보조기술에 노출되지 않음",
     "broken": "perception-result-count--broken", "fixed": "perception-result-count--fixed",
     "contract": "Perception equivalence"},
    {"scene": "② 모달을 닫자 포커스가 결과가 아닌 페이지 최상단으로 유실",
     "broken": "focus-modal-close--broken", "fixed": "focus-modal-close--fixed",
     "contract": "Focus continuity"},
    {"scene": "③ 결제 필수입력 누락 오류가 낭독되지 않음",
     "broken": "perception-validation--broken", "fixed": "perception-validation--fixed",
     "contract": "Perception equivalence"},
    {"scene": "④ 확인 모달에서 키보드로 빠져나올 수 없음(트랩)",
     "broken": "focus-trap--broken", "fixed": "focus-trap--fixed",
     "contract": "Focus continuity"},
]

def load_results(run_dir: Path):
    recs = {}
    with open(run_dir / "results.jsonl", encoding="utf8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            r = json.loads(line)
            recs[r["result"]["scenarioId"]] = r
    return recs

def recovery_text(rec):
    rc = rec["result"].get("recovery")
    if not rc:
        return None
    m = rc.get("minimumKeystrokes")
    if m == "unreachable":
        return "복구 불가 (300회 내 미도달)"
    return f"복구에 최소 {m}회 키 입력"

def build(run_id: str):
    run_dir = ROOT / ".omx" / "state" / "transition-runs" / run_id
    evidence = run_dir / "evidence" / "repeat-1"
    recs = load_results(run_dir)

    # overall real metrics from this run
    total = len(recs)
    fails_expected = sum(1 for r in recs.values() if r.get("expectedVerdict") == "FAIL")
    caught = sum(1 for r in recs.values()
                 if r.get("expectedVerdict") == "FAIL" and r["result"]["oracle"]["verdict"] == "FAIL")
    fp = sum(1 for r in recs.values()
             if r.get("expectedVerdict") == "PASS" and r["result"]["oracle"]["verdict"] == "FAIL")

    assets = ROOT / "docs" / "demo" / "assets"
    assets.mkdir(parents=True, exist_ok=True)

    demo_rows = []
    for d in DEMO:
        b, fx = recs.get(d["broken"]), recs.get(d["fixed"])
        if not b or not fx:
            print(f"WARN missing scenario {d['broken']} / {d['fixed']}")
            continue
        shot_src = evidence / f"{d['broken']}-keyboard.png"
        shot_rel = None
        if shot_src.exists():
            dest = assets / f"{d['broken']}-keyboard.png"
            shutil.copy(shot_src, dest)
            shot_rel = f"assets/{dest.name}"
        demo_rows.append({
            "scene": d["scene"], "contract": d["contract"],
            "broken_verdict": b["result"]["oracle"]["verdict"],
            "broken_code": b["result"]["oracle"]["code"],
            "reasoning": b["result"]["oracle"].get("reasoning", ""),
            "recovery": recovery_text(b),
            "fixed_verdict": fx["result"]["oracle"]["verdict"],
            "fixed_code": fx["result"]["oracle"]["code"],
            "shot": shot_rel, "shot_abs": str(shot_src) if shot_src.exists() else None,
        })

    metrics = {"total": total, "fails_expected": fails_expected, "caught": caught, "fp": fp}
    write_html(demo_rows, metrics)
    write_pptx(demo_rows, metrics)
    print(f"OK · demo rows={len(demo_rows)} · run total={total} caught={caught}/{fails_expected} FP={fp}")

# ---------- HTML demo ----------
def write_html(rows, m):
    out = ROOT / "docs" / "demo" / "datc-demo.html"
    css = """
    body{font-family:'Malgun Gothic','Apple SD Gothic Neo',sans-serif;max-width:1000px;margin:0 auto;padding:32px;color:#1a1a1a;line-height:1.5}
    h1{border-bottom:3px:solid #1f3b73;border-bottom:3px solid #1f3b73;padding-bottom:8px}
    .kpi{display:flex;gap:16px;margin:16px 0}
    .kpi div{background:#f0f4fb;border:1px solid #d3ddef;border-radius:8px;padding:12px 18px}
    .kpi b{font-size:26px;color:#1f3b73;display:block}
    .card{border:1px solid #d8d8d8;border-radius:10px;padding:18px;margin:18px 0;box-shadow:0 1px 3px rgba(0,0,0,.06)}
    .scene{font-weight:700;font-size:17px;margin-bottom:10px}
    .grid{display:grid;grid-template-columns:1fr 1fr;gap:14px}
    .broken{background:#fdecec;border:1px solid #f0b3b3;border-radius:8px;padding:12px}
    .fixed{background:#eafaf0;border:1px solid #a9dcc0;border-radius:8px;padding:12px}
    .tag{display:inline-block;font-weight:700;padding:2px 10px;border-radius:12px;font-size:13px}
    .fail{background:#c0392b;color:#fff}.pass{background:#1e8449;color:#fff}
    code{background:#eef;border-radius:4px;padding:1px 6px;font-size:13px}
    .rec{margin-top:8px;color:#a04000;font-weight:600}
    img{max-width:100%;border:1px solid #ccc;border-radius:6px;margin-top:10px}
    .reason{color:#444;font-size:13px;margin-top:6px}
    .contract{color:#1f3b73;font-size:13px;font-weight:600}
    """
    cards = []
    for r in rows:
        shot = f'<img src="{html.escape(r["shot"])}" alt="evidence">' if r["shot"] else ""
        rec = f'<div class="rec">↳ 복구비용: {html.escape(r["recovery"])}</div>' if r["recovery"] else ""
        cards.append(f"""
        <div class="card">
          <div class="scene">{html.escape(r['scene'])}</div>
          <div class="contract">검사 계약: {html.escape(r['contract'])}</div>
          <div class="grid">
            <div class="broken">
              <span class="tag fail">DATC 판정: {r['broken_verdict']}</span>
              <div style="margin-top:8px">코드: <code>{html.escape(r['broken_code'])}</code></div>
              <div class="reason">{html.escape(r['reasoning'])}</div>
              {rec}
              {shot}
            </div>
            <div class="fixed">
              <span class="tag pass">DATC 판정: {r['fixed_verdict']}</span>
              <div style="margin-top:8px">코드: <code>{html.escape(r['fixed_code'])}</code></div>
              <div class="reason">동일 전환의 접근성 수정본은 통과. 같은 오라클, 코드 변경 없이 판정만 달라짐.</div>
            </div>
          </div>
        </div>""")
    doc = f"""<!doctype html><html lang="ko"><head><meta charset="utf-8">
    <title>DATC 프로토타입 데모 — J씨 시나리오</title><style>{css}</style></head><body>
    <h1>DATC 프로토타입 데모 — 프로토타입이 실제로 잡는가</h1>
    <p>전맹 사용자 J씨의 항공 예약 실패 4장면을, 접근성 broken/fixed로 만든 통제 전환에 대해
    <b>DATC 사용자 에이전트가 실제로 키를 눌러 판정</b>한 결과입니다. 판정은 LLM이 아니라 결정론적 코드가 수행합니다.</p>
    <div class="kpi">
      <div><b>{m['caught']}/{m['fails_expected']}</b>broken 전환 탐지 (검사 전체)</div>
      <div><b>{m['fp']}</b>정상(fixed) 오탐</div>
      <div><b>{m['total']}</b>전환 실행 (이번 런)</div>
    </div>
    {''.join(cards)}
    <p style="color:#666;font-size:13px;margin-top:24px">
    ※ 통제 fixture(engineering validation). 실사이트·전문가 GT 평가는 별도. 재현:
    <code>bun scripts/transitions/run.ts --manifest benchmarks/transition-contracts/manifest.v1.json</code></p>
    </body></html>"""
    out.write_text(doc, encoding="utf8")
    print("wrote", out)

# ---------- PPTX deck ----------
def write_pptx(demo_rows, m):
    from pptx import Presentation
    from pptx.util import Inches, Pt, Emu
    from pptx.dml.color import RGBColor
    from pptx.enum.text import PP_ALIGN, MSO_ANCHOR

    NAVY = RGBColor(0x1F, 0x3B, 0x73); RED = RGBColor(0xC0, 0x39, 0x2B)
    GREEN = RGBColor(0x1E, 0x84, 0x49); GRAY = RGBColor(0x55, 0x55, 0x55)
    LIGHT = RGBColor(0xF0, 0xF4, 0xFB)

    prs = Presentation()
    prs.slide_width = Inches(13.333); prs.slide_height = Inches(7.5)
    blank = prs.slide_layouts[6]
    SW, SH = prs.slide_width, prs.slide_height

    def slide():
        return prs.slides.add_slide(blank)

    def setfont(run, size=None, bold=None, color=None):
        run.font.name = FONT
        run.font._rPr.set('{http://schemas.openxmlformats.org/drawingml/2006/main}altLang', 'ko-KR')
        # east asian font
        rPr = run.font._rPr
        ea = rPr.makeelement('{http://schemas.openxmlformats.org/drawingml/2006/main}ea', {'typeface': FONT})
        rPr.append(ea)
        if size is not None: run.font.size = Pt(size)
        if bold is not None: run.font.bold = bold
        if color is not None: run.font.color.rgb = color

    def add_text(sld, left, top, width, height, lines, align=PP_ALIGN.LEFT, anchor=MSO_ANCHOR.TOP):
        tb = sld.shapes.add_textbox(left, top, width, height); tf = tb.text_frame
        tf.word_wrap = True; tf.vertical_anchor = anchor
        for i, ln in enumerate(lines):
            text, size, bold, color, indent = (ln + (0,))[:5] if isinstance(ln, tuple) else (ln, 16, False, None, 0)
            p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
            p.alignment = align; p.level = indent
            r = p.add_run(); r.text = text; setfont(r, size, bold, color)
        return tb

    def title_bar(sld, title, page=None):
        bar = sld.shapes.add_shape(1, 0, 0, SW, Inches(0.12))
        bar.fill.solid(); bar.fill.fore_color.rgb = NAVY; bar.line.fill.background()
        add_text(sld, Inches(0.5), Inches(0.28), Inches(11.5), Inches(0.9),
                 [(title, 28, True, NAVY)])
        if page:
            add_text(sld, Inches(12.3), Inches(6.95), Inches(0.9), Inches(0.4),
                     [(page, 11, False, GRAY)])

    def add_table(sld, left, top, width, headers, rows, col_ratios=None, fontsize=12,
                  header_color=NAVY, height=None):
        nrows, ncols = len(rows) + 1, len(headers)
        height = height or Inches(0.4 * nrows)
        gt = sld.shapes.add_table(nrows, ncols, left, top, width, height).table
        if col_ratios:
            tot = sum(col_ratios)
            for c, ratio in enumerate(col_ratios):
                gt.columns[c].width = Emu(int(width * ratio / tot))
        for c, h in enumerate(headers):
            cell = gt.cell(0, c); cell.fill.solid(); cell.fill.fore_color.rgb = header_color
            tf = cell.text_frame; tf.word_wrap = True
            r = tf.paragraphs[0].add_run(); r.text = h
            setfont(r, fontsize, True, RGBColor(0xFF, 0xFF, 0xFF))
        for ri, row in enumerate(rows, start=1):
            for c, val in enumerate(row):
                cell = gt.cell(ri, c)
                cell.fill.solid(); cell.fill.fore_color.rgb = RGBColor(0xFF, 0xFF, 0xFF) if ri % 2 else LIGHT
                tf = cell.text_frame; tf.word_wrap = True
                txt = val; color = None; bold = False
                if isinstance(val, tuple): txt, color, bold = val
                r = tf.paragraphs[0].add_run(); r.text = str(txt)
                setfont(r, fontsize, bold, color)
        return gt

    # ---- Slide 1: title
    s = slide()
    band = s.shapes.add_shape(1, 0, Inches(2.4), SW, Inches(2.7))
    band.fill.solid(); band.fill.fore_color.rgb = LIGHT; band.line.fill.background()
    add_text(s, Inches(0.9), Inches(2.7), Inches(11.5), Inches(1.4),
             [("(사용자 에이전트) Research Proposal", 40, True, NAVY),
              ("상태 전환 접근성 장벽의 재현 가능한 결정론적 탐지 (DATC)", 20, False, GRAY)])
    add_text(s, Inches(0.9), Inches(4.2), Inches(11), Inches(1.2),
             [("2026.07.13 · HAI LAB", 16, True, None),
              ("Dongyub Lee (dy_lee@seoultech.ac.kr) · Yushin Kim (yusinkim@seoultech.ac.kr)", 14, False, GRAY)])

    # ---- Slide 2: chapter
    s = slide(); title_bar(s, "Chapter", "2")
    add_text(s, Inches(0.9), Inches(1.4), Inches(11), Inches(5),
             [("1.  Introduction — Motivation (누가·무엇·왜)", 20, False, None),
              ("2.  Related Work — 실행 기반 선행연구와 남은 공백", 20, False, None),
              ("3.  Our System — DATC (Deterministic Accessibility Transition Contracts)", 20, False, None),
              ("4.  Methods & Results — 통제 fixture 검증 + 평가 설계", 20, False, None),
              ("5.  Discussion — Implications / Limitations / Future Work", 20, False, None),
              ("6.  Conclusion", 20, False, None)])

    # ---- Slide 3: 개요 (feedback)
    s = slide(); title_bar(s, "개요 — 교수님 피드백에 대한 답", "3")
    add_text(s, Inches(0.7), Inches(1.3), Inches(12), Inches(1.6),
             [("07.09 피드백", 16, True, NAVY),
              ("(1) SNC LAB에서 뭘 만들지 구체화  (2) 뭐가 특별한지/기존보다 나은 점(high-fidelity prototype)  (3) 무슨 연구를 할지", 14, False, GRAY)])
    add_text(s, Inches(0.7), Inches(2.7), Inches(12), Inches(1.7),
             [("이번 RP의 답 (한 줄)", 16, True, NAVY),
              ("우리가 만드는 것 = '페이지'가 아니라 과업의 단계와 단계 '사이(상태 전환)'의 접근성 장벽을,", 17, True, None),
              ("실제 키를 눌러 재현 가능하게(결정론적으로) 탐지하는 사용자 에이전트.", 17, True, None)])
    add_table(s, Inches(0.7), Inches(4.5), Inches(12),
              ["교수님 질문", "이번 RP의 답"],
              [["(1) 무엇을 만드나", "Locatability·Actionability + '전환' 장벽(포커스 유실·미노출·트랩) 탐지"],
               ["(2) 무엇이 특별한가", "판정을 LLM이 아닌 '코드'가 수행 → 재현성 + 복구비용 측정"],
               ["(3) 무슨 연구", "결정론 vs LLM 판정의 정확도·재현성·비용 비교 (Study A~D)"]],
              col_ratios=[3, 9], fontsize=14)

    # ---- Slide 4: motivation 1
    s = slide(); title_bar(s, "Motivation (1) — 누가, 어떤 상황에서", "4")
    add_text(s, Inches(0.7), Inches(1.25), Inches(12), Inches(1.5),
             [("누가 — 마우스·터치를 못 쓰고 키보드+스크린리더(NVDA/JAWS)만으로 웹을 쓰는 전맹·저시력 사용자", 15, True, None),
              ("어떤 상황 — 브라우징이 아니라 '다단계 과업을 끝내려' 할 때 (항공예약·입사지원·이체)", 15, True, None)])
    box = s.shapes.add_shape(1, Inches(0.7), Inches(2.7), Inches(12), Inches(2.6))
    box.fill.solid(); box.fill.fore_color.rgb = LIGHT; box.line.color.rgb = NAVY
    add_text(s, Inches(0.95), Inches(2.85), Inches(11.5), Inches(2.4),
             [("한 장면 — 전맹 사용자 J씨, 키보드+NVDA로 항공권 예약", 15, True, NAVY),
              ("1. 검색 → 결과 목록 (정상)", 14, False, None),
              ("2. 날짜 필터 모달을 닫자 포커스가 결과가 아닌 페이지 최상단으로 떨어짐 → 목록까지 Tab 반복", 14, False, None),
              ("3. 결제 실패 — 필수입력 누락인데 오류가 낭독되지 않음 → '왜 안 되지'만 반복", 14, False, None),
              ("4. 확인 모달이 키보드로 안 빠져나옴(트랩) → 예약 포기", 14, False, RED)])
    add_text(s, Inches(0.7), Inches(5.5), Inches(12), Inches(1.6),
             [("핵심 명제: 각 페이지를 따로 검사하면 전부 '정상'이다. 실패는 페이지 '안'이 아니라 단계 '사이(이음새)'에 있다.", 16, True, RED),
              ("계단 비유: 칸 하나씩 보면 멀쩡한데 5칸과 6칸 사이 디딤판이 없다. 오르면 추락.", 14, False, GRAY)])

    # ---- Slide 5: motivation 2 (evidence)
    s = slide(); title_bar(s, "Motivation (2) — 이건 상상이 아니다 (출판된 실증)", "5")
    add_table(s, Inches(0.7), Inches(1.35), Inches(12),
              ["근거", "수치", "출처"],
              [["다단계 입사지원 끝까지 완수율", ("55.6% (블로커의 53%가 키보드 실패)", RED, True), "Job-application 연구(2023)"],
               ["저접근성 사이트 완수율 하락", ("98% → 21% (시간 2배, 복구 포함 5배)", RED, True), "Griffith(2022)"],
               ["시각장애 문제 중 WCAG 지침 '밖'", ("50.4%", RED, True), "Power et al.(2012)"]],
              col_ratios=[5, 5, 3.5], fontsize=13)
    add_text(s, Inches(0.7), Inches(3.7), Inches(12), Inches(3),
             [("왜 지금 '자동화'가 필요한가 (기존 방법의 한계)", 16, True, NAVY),
              ("• 수동 검사 — 모든 흐름을 SR로 직접 테스트 = 비용·전문성(조합 폭발)", 14, False, None),
              ("• 정적 스캐너(axe/WAVE) — 한 시점 DOM 스냅샷만 → '전환'은 검사 단위가 아님. 위반의 14~38%만 커버(Vigo 2013)", 14, False, None),
              ("• 법적 당위 — WCAG Conformance Req.3 'Complete Processes': 프로세스의 모든 페이지가 준수해야 함", 14, False, None),
              ("  → 법이 요구하는 단위(프로세스) ≠ 실제 검사되는 단위(페이지). 이 틈이 J씨가 겪는 일.", 14, True, NAVY)])

    # ---- Slide 6: related work
    s = slide(); title_bar(s, "Related Work — 실행 기반 연구는 나왔지만, 남은 공백", "6")
    add_table(s, Inches(0.6), Inches(1.35), Inches(12.2),
              ["연구", "무엇을 하나", "남은 한계 (우리가 메움)"],
              [["BAGEL (CHI'23)", "실제 키보드 실행 + 결정론적 판정", "단일 페이지 초기 상태 — 흐름/전환 불가"],
               ["TaskAudit (CHI'26)", "과업 실행 + 스크린리더 프록시", "모바일 중심, 판정 LLM(비용·신뢰성)"],
               ["Flow-A11y (arXiv)", "다단계 웹 시나리오 실행, runtime evidence", "판정 LLM → 반복 불일치, 전환별 결정론 contract·복구비용 없음, 실제 SR 미실행"],
               ["UXAgent (CHI EA'25)", "웹 사용성 과업을 Agent로 실행", "접근성 전환 contract·oracle이 대상 아님"]],
              col_ratios=[2.2, 4.3, 5.7], fontsize=12.5)
    add_text(s, Inches(0.6), Inches(5.3), Inches(12.2), Inches(1.8),
             [("공백 (한 줄):", 15, True, NAVY),
              ("동일 전환을 pointer/keyboard로 독립 재생하고, 입력·인지·포커스 의무를 명시적 contract로 결정론적으로 판정하며,", 14, False, None),
              ("실패 후 복구 비용까지 재현 가능하게 측정하는 방법은 아직 없다.", 14, True, None)])

    # ---- Slide 7: analysis unit
    s = slide(); title_bar(s, "Our System (1) — 분석 단위 = 상태 전환 경계", "7")
    add_text(s, Inches(0.7), Inches(1.4), Inches(12), Inches(0.6),
             [("기존 = 요소/페이지.   우리 = 상태 전환 경계.", 18, True, NAVY)])
    box = s.shapes.add_shape(1, Inches(3.5), Inches(2.2), Inches(6.3), Inches(1.0))
    box.fill.solid(); box.fill.fore_color.rgb = LIGHT; box.line.color.rgb = NAVY
    add_text(s, Inches(3.5), Inches(2.35), Inches(6.3), Inches(0.8),
             [("S_t  ──action──▶  S_t+1", 26, True, NAVY)], align=PP_ALIGN.CENTER)
    add_text(s, Inches(0.7), Inches(3.5), Inches(12), Inches(1.2),
             [("S_t = URL · 관찰 DOM · 접근성 트리 · active element · 입력/포커스 이벤트 · live-region 변화", 14, False, GRAY)])
    box2 = s.shapes.add_shape(1, Inches(1.5), Inches(4.6), Inches(10.3), Inches(1.0))
    box2.fill.solid(); box2.fill.fore_color.rgb = RGBColor(0xFD, 0xEC, 0xEC); box2.line.color.rgb = RED
    add_text(s, Inches(1.5), Inches(4.75), Inches(10.3), Inches(0.8),
             [("사용자 입력 → UI 상태 변화 → 보조기술 노출 → 다음 행동을 위한 포커스", 18, True, RED)], align=PP_ALIGN.CENTER)
    add_text(s, Inches(0.7), Inches(5.9), Inches(12), Inches(0.8),
             [("J씨의 실패 ②③④가 정확히 이 사슬의 각 고리가 끊긴 것.", 15, True, None)])

    # ---- Slide 8: three contracts
    s = slide(); title_bar(s, "Our System (2) — 세 가지 결정론적 전환 contract (DATC)", "8")
    add_table(s, Inches(0.6), Inches(1.3), Inches(12.2),
              ["Contract", "검사하는 의무", "실패 예(J씨)", "WCAG"],
              [["Input equivalence", "pointer=keyboard 기능 동등 + 순차 키보드 도달", "onclick만 있는 버튼", "2.1.1"],
               ["Perception equiv.", "의미 변화가 AX트리/live-region/포커스로 노출", "③ 결제오류 미낭독", "4.1.3"],
               ["Focus continuity", "전환 전후 포커스 진입·봉쇄·이탈·복귀 유지", "② 포커스 유실 · ④ 트랩", "2.1.2/2.4.3"]],
              col_ratios=[2.6, 5, 3, 1.4], fontsize=12.5)
    box = s.shapes.add_shape(1, Inches(0.6), Inches(3.8), Inches(12.2), Inches(1.5))
    box.fill.solid(); box.fill.fore_color.rgb = LIGHT; box.line.color.rgb = NAVY
    add_text(s, Inches(0.85), Inches(3.95), Inches(11.8), Inches(1.3),
             [("핵심 설계 — LLM과 판정의 분리 (뭐가 특별한가)", 15, True, NAVY),
              ("LLM: 페이지별 시나리오 초안 authoring만  ──승인 + SHA-256 해시로 고정──▶  결정론 코드: 실행·증거수집·판정", 14, True, None),
              ("→ 판정은 LLM이 아니라 코드. 같은 사이트를 몇 번 돌려도 결과 동일(재현성).", 14, False, GRAY)])
    add_text(s, Inches(0.7), Inches(5.6), Inches(12), Inches(1),
             [("Paired replay: 동일 전환을 독립 BrowserContext 2개(pointer/keyboard)에서 재생.", 14, False, None),
              ("복구비용: 포커스 실패 지점 → recovery target까지 최소 Tab/Shift+Tab 횟수 실측(도달 불가 시 unreachable).", 14, False, None)])

    # ---- Slide 9: Results (metrics)
    s = slide(); title_bar(s, "Results — 통제 fixture 검증 (실측, engineering validation)", "9")
    add_text(s, Inches(0.7), Inches(1.25), Inches(12), Inches(0.9),
             [("⚠ 공개 통제 fixture 60 variant = 오라클 구현이 의도대로 동작하는지의 engineering validation.", 13, True, RED),
              ("label/hash 공개 → held-out 성능 아님. 실사이트·전문가 GT 평가는 Slide 11.", 12, False, GRAY)])
    add_table(s, Inches(0.7), Inches(2.4), Inches(9),
              ["Contract", "variant", "TP", "FP", "FN", "Precision", "Recall", "F1"],
              [["Input", "20", "10", "0", "0", "1.00", "1.00", "1.00"],
               ["Perception", "20", "10", "0", "0", "1.00", "1.00", "1.00"],
               ["Focus", "20", "10", "0", "0", "1.00", "1.00", "1.00"],
               [("전체", None, True), ("60", None, True), ("30", None, True), ("0", None, True),
                ("0", None, True), ("1.00", None, True), ("1.00", None, True), ("1.00", None, True)]],
              col_ratios=[3, 2, 1.3, 1.3, 1.3, 2, 2, 1.6], fontsize=12.5)
    add_text(s, Inches(0.7), Inches(4.7), Inches(12), Inches(2.4),
             [("• INCONCLUSIVE 0% · 평균 2.24초/전환(headless, 동시성 4)", 14, False, None),
              ("• 결정성(실측): 60 시나리오 × 5회 = 300런 → 전 시나리오가 매회 verdict:code:evidenceHash 100% 일치", 14, True, NAVY),
              ("정직한 한계(교수님이 물으실 것):", 14, True, RED),
              ("  (a) keyboard press가 target에 직접 focus(순차 Tab 자연 도달성 미구현)", 13, False, GRAY),
              ("  (b) perception oracle이 signal 존재만 확인(효과-신호 연관성 미검증) → 실사이트 평가 전 보강", 13, False, GRAY)])

    # ---- Slide 10: DEMO (real)
    s = slide(); title_bar(s, "Demo — 프로토타입이 실제로 잡는가 (J씨 시나리오)", "10")
    add_text(s, Inches(0.6), Inches(1.15), Inches(12.2), Inches(0.6),
             [(f"J씨 4장면을 접근성 broken/fixed 전환으로 만들고 DATC가 실제로 키를 눌러 판정 — "
               f"broken 탐지 {m['caught']}/{m['fails_expected']}, 정상 오탐 {m['fp']} (이번 런 {m['total']}전환)",
               13, True, None)])
    rows = []
    for r in demo_rows:
        rec = r["recovery"] or "—"
        rows.append([r["scene"],
                     (f"{r['broken_verdict']} · {r['broken_code']}", RED, True),
                     (r["fixed_verdict"], GREEN, True),
                     rec])
    add_table(s, Inches(0.6), Inches(1.85), Inches(7.7),
              ["J씨 실패 장면", "broken 판정", "fixed", "복구비용"],
              rows, col_ratios=[4.4, 3.4, 1.1, 2.2], fontsize=11, height=Inches(3.0))
    # evidence screenshot (first demo row with a shot)
    shot = next((r["shot_abs"] for r in demo_rows if r.get("shot_abs")), None)
    if shot and os.path.exists(shot):
        try:
            s.shapes.add_picture(shot, Inches(8.5), Inches(1.9), width=Inches(4.3))
            add_text(s, Inches(8.5), Inches(6.2), Inches(4.3), Inches(0.5),
                     [("증거 스크린샷 (keyboard 브랜치, fullPage)", 11, False, GRAY)])
        except Exception as e:
            print("picture embed failed:", e)
    add_text(s, Inches(0.6), Inches(6.7), Inches(8), Inches(0.6),
             [("판정은 결정론 코드. 데모 리포트: docs/demo/datc-demo.html", 12, False, GRAY)])

    # ---- Slide 11: comparison table
    s = slide(); title_bar(s, "Methods — 방법론 비교 & 평가 설계", "11")
    add_table(s, Inches(0.5), Inches(1.3), Inches(12.4),
              ["", "TaskAudit", "Flow-A11y", "BAGEL", "Ours (DATC)"],
              [["분석 단위", "화면 내(모바일)", "flow(웹)", "단일 페이지", ("상태 전환 경계", NAVY, True)],
               ["판정", ("LLM", RED, False), ("LLM", RED, False), "결정론", ("결정론 contract", NAVY, True)],
               ["재현성", "낮음", "낮음", "높음", ("높음(hash)", NAVY, True)],
               ["복구비용", "✗", "✗", "✗", ("✓ (Tab 수)", NAVY, True)]],
              col_ratios=[2, 2.6, 2.4, 2, 3], fontsize=12)
    add_table(s, Inches(0.5), Inches(4.1), Inches(12.4),
              ["Study", "무엇을", "비교 대상"],
              [["A. 통제 benchmark", "새 blind set으로 정확도+10회 결정성", "(내부 회귀)"],
               ["B. 실사이트", "10~15사이트 30+전환을 전문가 3인 GT와 비교", "axe·BAGEL·Flow-A11y/LLM-judge"],
               ["C. 결정론 vs LLM", "동일 evidence packet 정확도·반복일치·비용", "LLM judge ablation"],
               ["D. 복구비용(탐색)", "pilot 8~12명→power analysis, 사용자 영향", "실제 SR 사용자"]],
              col_ratios=[2.5, 6, 3.9], fontsize=11.5)
    add_text(s, Inches(0.5), Inches(6.55), Inches(12.4), Inches(0.8),
             [("RQ1 탐지(전문가 GT 대비) · RQ2 결정론 vs LLM 재현성·비용 · RQ3 복구비용↔실제 사용자 영향  |  검증: 3인 합의 GT, ICC/Spearman/MAE", 12, True, NAVY)])

    # ---- Slide 12: discussion + gantt
    s = slide(); title_bar(s, "Discussion & 향후 계획", "12")
    add_text(s, Inches(0.6), Inches(1.25), Inches(12), Inches(1.9),
             [("Implications — 접근성 평가 단위를 정적 요소에서 상태 전환 contract로 확장(법 Complete Processes와 정합).", 14, True, None),
              ("Limitations — AX/live-region 관찰 ≠ 실제 NVDA 낭독(교차검증 분리) · 통제 fixture를 실사이트로 일반화 안 함.", 13, False, GRAY),
              ("Future Work — ① 순차 Tab 자연 도달성 검사 추가 ② 효과-신호 연관성 검사 추가 ③ blind set·실사이트·전문가 annotation", 13, False, GRAY)])
    add_table(s, Inches(0.6), Inches(3.4), Inches(12.2),
              ["단계", "7월4주", "8월1주", "8월2주", "8월3주", "8월4주~9월"],
              [["프로토타입 보강(도달성·연관성)", "▓", "▓", "", "", ""],
               ["실사이트·blind set", "▓", "▓", "", "", ""],
               ["전문가 annotation(3인 GT)", "", "▓", "▓", "", ""],
               ["Baseline·LLM 비교(C)", "", "", "▓", "▓", ""],
               ["NVDA·사용자 pilot(D)", "", "", "", "▓", "▓"],
               ["Draft → Manuscript", "", "", "", "▓", "▓ 최종수정"]],
              col_ratios=[4, 1.6, 1.6, 1.6, 1.6, 2.4], fontsize=11.5)

    # ---- Slide 13: conclusion
    s = slide(); title_bar(s, "Conclusion", "13")
    box = s.shapes.add_shape(1, Inches(0.8), Inches(2.0), Inches(11.7), Inches(3.2))
    box.fill.solid(); box.fill.fore_color.rgb = LIGHT; box.line.color.rgb = NAVY
    add_text(s, Inches(1.1), Inches(2.25), Inches(11.1), Inches(2.9),
             [("현대 웹의 접근성 장벽은 상태 전환에서 발생하지만, 기존 도구는 전환의 의무를", 17, False, None),
              ("반복 가능한 검사 단위로 형식화하지 못했다.", 17, False, None),
              ("", 8, False, None),
              ("DATC는 입력 효과·변화의 programmatic 노출·포커스 연속성을 결정론적 contract로", 17, True, NAVY),
              ("정의하고 동일 사전 상태에서 재생하며, LLM은 시나리오 authoring에만 쓰고", 17, True, NAVY),
              ("판정에는 참여시키지 않는다. 실패 영향은 복구 키 입력 수로 측정한다.", 17, True, NAVY)])
    add_text(s, Inches(0.8), Inches(5.5), Inches(11.7), Inches(1),
             [("핵심 질문: 사이트별 다양한 동적 상호작용을 실행하면서도, 접근성 판정을 재현 가능하고 감사 가능한 실험으로 만들 수 있는가?", 14, True, RED)])

    out = ROOT / "docs" / "0713 사용자 에이전트 RP.pptx"
    prs.save(str(out))
    print("wrote", out)

if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--run", default="rp-demo")
    build(ap.parse_args().run)

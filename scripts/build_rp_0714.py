#!/usr/bin/env python3
"""0714 Research Proposal 슬라이드 생성 — 0709 RP 양식(흰 배경, 좌상단 제목, 하단 각주/쪽번호).
사용: python3 scripts/build_rp_0714.py  → docs/0714 사용자 에이전트 RP.pptx
내용 원천: HANDOVER.md, docs/인간대조_계획_A11yCUA_2026-07-14.md §4.4~4.7, docs/증명_지각채널_2026-07-14.md (전부 실측값)
"""
from pptx import Presentation
from pptx.util import Inches, Pt, Emu
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN

FONT = "Malgun Gothic"
BLACK = RGBColor(0x1A, 0x1A, 0x1A)
GRAY = RGBColor(0x66, 0x66, 0x66)
NAVY = RGBColor(0x1F, 0x3B, 0x73)
RED = RGBColor(0xC0, 0x39, 0x2B)

prs = Presentation()
prs.slide_width = Inches(13.333)
prs.slide_height = Inches(7.5)
BLANK = prs.slide_layouts[6]
PAGE_TOTAL = 15
page_no = 0


def set_run(run, size=14, bold=False, color=BLACK):
    run.font.name = FONT
    rPr = run.font._rPr
    ea = rPr.makeelement("{http://schemas.openxmlformats.org/drawingml/2006/main}ea", {"typeface": FONT})
    rPr.append(ea)
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.color.rgb = color


def textbox(slide, left, top, width, height, lines, align=PP_ALIGN.LEFT):
    """lines: (text, size, bold, color, indent_level) 튜플 목록"""
    box = slide.shapes.add_textbox(left, top, width, height)
    frame = box.text_frame
    frame.word_wrap = True
    for index, item in enumerate(lines):
        text, size, bold, color, indent = (list(item) + [0])[:5] if isinstance(item, tuple) else (item, 14, False, BLACK, 0)
        para = frame.paragraphs[0] if index == 0 else frame.add_paragraph()
        para.alignment = align
        para.level = indent
        run = para.add_run()
        run.text = text
        set_run(run, size, bold, color or BLACK)
    return box


def new_slide(title=None, footnote=None):
    """0709 양식: 좌상단 제목+밑줄, 하단 각주(회색 소형)+쪽번호"""
    global page_no
    slide = prs.slides.add_slide(BLANK)
    page_no += 1
    if title:
        textbox(slide, Inches(0.35), Inches(0.12), Inches(11.5), Inches(0.7), [(title, 30, True, BLACK)])
        rule = slide.shapes.add_shape(1, Inches(0.35), Inches(0.85), Inches(12.6), Emu(28575))
        rule.fill.solid(); rule.fill.fore_color.rgb = NAVY; rule.line.fill.background()
    if footnote:
        textbox(slide, Inches(0.35), Inches(7.05), Inches(11.5), Inches(0.4), [(footnote, 8, False, GRAY)])
    textbox(slide, Inches(12.5), Inches(7.05), Inches(0.7), Inches(0.35), [(f"{page_no}/{PAGE_TOTAL}", 10, False, GRAY)])
    return slide


def table(slide, left, top, width, headers, rows, ratios=None, size=12, height=None):
    shape = slide.shapes.add_table(len(rows) + 1, len(headers), left, top, width, height or Inches(0.38 * (len(rows) + 1)))
    grid = shape.table
    if ratios:
        total = sum(ratios)
        for col, ratio in enumerate(ratios):
            grid.columns[col].width = Emu(int(width * ratio / total))
    for col, head in enumerate(headers):
        cell = grid.cell(0, col)
        cell.fill.solid(); cell.fill.fore_color.rgb = RGBColor(0xEF, 0xF1, 0xF6)
        text, color, _bold = (head if isinstance(head, tuple) else (head, BLACK, True))
        run = cell.text_frame.paragraphs[0].add_run(); run.text = str(text)
        set_run(run, size, True, color)
    for r, row in enumerate(rows, start=1):
        for col, value in enumerate(row):
            cell = grid.cell(r, col)
            cell.fill.solid(); cell.fill.fore_color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
            text, color, bold = (value if isinstance(value, tuple) else (value, BLACK, False))
            run = cell.text_frame.paragraphs[0].add_run(); run.text = str(text)
            cell.text_frame.word_wrap = True
            set_run(run, size, bold, color)
    return grid


REF_A11YCUA = "[1] Gubbi Mohanbabu, A., Natalie, R., Kim, B., Guo, A., & Pavel, A. (2026). A11y-CUA Dataset: Characterizing the Accessibility Gap in Computer Use Agents. CHI '26. https://doi.org/10.1145/3772318.3791896"
REF_SCREENAUDIT = "[2] Zhong, M. et al. (2025). ScreenAudit: Detecting Screen Reader Accessibility Errors with Large Language Models. CHI '25. https://doi.org/10.1145/3706598.3713797"
REF_WEBAIM = "[3] WebAIM Million 2024/2025 · WebAIM Screen Reader User Survey #10 (2024)"

# ── 1. 표지 ──
slide = prs.slides.add_slide(BLANK); page_no += 1
textbox(slide, Inches(0.9), Inches(2.3), Inches(11.5), Inches(2.6), [
    ("HAI LAB   2026.07.14", 14, False, GRAY),
    ("(사용자 에이전트) Research Proposal", 34, True, BLACK),
    ("지각을 스크린리더 발화로 제한한 시각장애 사용자 모사 에이전트와 접근성 자동 평가", 17, False, GRAY),
    ("", 10, False, BLACK),
    ("Dongyub Lee¹ & Yushin Kim²", 15, False, BLACK),
    ("¹Ph.D. student, dy_lee@seoultech.ac.kr", 12, False, GRAY),
    ("²M.S. student, yusinkim@seoultech.ac.kr", 12, False, GRAY),
])

# ── 2. Chapter ──
slide = new_slide("Chapter")
textbox(slide, Inches(0.7), Inches(1.2), Inches(11), Inches(5), [
    ("1.  Introduction — 무엇이 문제인가 (A11y-CUA의 남긴 공백)", 18, False, BLACK),
    ("2.  Related Work — 신규성: 무엇이 아직 없는가", 18, False, BLACK),
    ("3.  Our System — BLVU-sim: 지각제한 모사 에이전트 (구현 완료)", 18, False, BLACK),
    ("4.  Methods & Results — 실측 3종: 조합 매트릭스 · 인간 대조 · 지각채널 증명", 18, False, BLACK),
    ("5.  Discussion — Implications / Limitations / Future Work", 18, False, BLACK),
    ("6.  Conclusion", 18, False, BLACK),
])

# ── 3. 개요: 지난 피드백에 대한 답 ──
slide = new_slide("개요 — 07.09 피드백에 대한 답")
textbox(slide, Inches(0.6), Inches(1.15), Inches(12.2), Inches(1.1), [
    ("(1) SNC LAB 과제에서 뭘 만들지 구체화!!  (2) 이 만든 게 뭐가 특별한지 (high fidelity prototype)  (3) Prototype으로 무슨 연구?", 14, False, GRAY),
])
table(slide, Inches(0.6), Inches(2.0), Inches(12.2),
      ["질문", "이번 RP의 답 (전부 실측 증거 포함)"],
      [["(1) 무엇을 만드나", "시각장애 사용자(스크린리더)를 '지각 수준까지' 모사해 과업 수행으로 접근성을 평가하는 에이전트 — 구현 완료"],
       ["(2) 뭐가 특별한가", ("판정은 결정론 코드, 지각은 발화만: '발화만 듣는다'를 감사+이중해리로 증명. 화면 보는 에이전트는 장벽에 100% 눈멂(실측)", NAVY, True)],
       ["(3) 무슨 연구", "에이전트가 실제 인간(BLVU 8명 궤적)과 닮는가 검증 → 닮은 에이전트의 실패 = 접근성 자동 측정값 (RQ1~3)"]],
      ratios=[2.5, 9.7], size=14, height=Inches(1.9))
textbox(slide, Inches(0.6), Inches(4.4), Inches(12.2), Inches(2.2), [
    ("X problem (지난 미팅의 프레임): '실제 인간이 평가하면 잡는데, 기존 도구(SOTA)는 못 잡는 문제'", 15, True, BLACK),
    ("→ 우리의 X = 과업 단위 접근 불가. 화면을 '보는' 에이전트는 원리적으로 못 잡는다 — 마우스로 다 되니까.", 15, False, BLACK),
    ("→ 지각을 가린 에이전트만 잡는다. 실측: 화면 보는 baseline은 망가진 사이트도 100% 성공(=탐지 0), 발화만 듣는 조합은 판별정확도 85~100%.", 15, True, NAVY),
])

# ── 4. Introduction: 연구 정의 (0709 6p 양식) ──
slide = new_slide("Introduction — 연구 정의", REF_A11YCUA)
textbox(slide, Inches(0.6), Inches(1.1), Inches(12.3), Inches(5.8), [
    ("목표: 장애인 사용자를 모사해서 접근성 평가를 진행할 수 있는 agent 기술을 개발하고 검증하겠다. (기존 목표 유지)", 15, True, BLACK),
    ("(모사 대상) Blind and low vision users(BLVU) = Screen reader 사용자 — 키보드 내비게이션만 활용", 14, False, BLACK),
    ("(환경) 실제 Chromium 웹. 입력 = Tab/Shift+Tab, 방향키, Enter/Space, Esc (BAGEL의 표준 keystroke 어휘)", 14, False, BLACK),
    ("(핵심 설계) 지각까지 제한: 에이전트는 화면·DOM이 아니라 '스크린리더가 말하는 발화'만 듣는다. 성공/실패 판정은 LLM이 아닌 결정론 코드.", 14, True, BLACK),
    ("", 8, False, BLACK),
    ("(근거 논문) A11y-CUA Dataset (CHI 2026)[1]: BLVU 8명 + 정안 8명 + CUA 2종이 동일 60과업 수행 (1,320세션 공개 데이터셋)", 14, False, BLACK),
    ("   • CUA는 스크린리더 조건에서 붕괴: 78.3% → 41.7% (Claude Sonnet 4.5), 20% → 0% (Qwen3-VL)", 13, False, BLACK),
    ("(근거 논문의 한계 = 우리의 Problem Space)", 14, True, RED),
    ("   • 그 논문의 'Screen-Reader-CUA'조차 행동만 키보드로 제한하고 지각은 전체 화면을 봄 — 반쪽 모사 (저자 인정, §6.1)", 13, False, BLACK),
    ("   • 지각까지 제한한 충실한 BLVU 시뮬레이터는 future work로만 언급 — 만들지 않음", 13, False, BLACK),
    ("   • 눈을 가리지 않은 에이전트의 성공은 '시각장애인도 할 수 있다'를 의미하지 않는다 → 접근성 측정 도구가 될 수 없다", 13, True, BLACK),
    ("", 8, False, BLACK),
    ("So what: 지각을 가린 에이전트의 실패 = 그 사이트가 시각장애인에게 접근 불가라는 자동 신호 → 사용자 모집 없는 과업 단위 접근성 평가", 14, True, NAVY),
])

# ── 5. Introduction: 왜 필요한가 (실증) ──
slide = new_slide("Introduction — 왜 자동 측정이 필요한가 (출판된 실증)", REF_WEBAIM)
table(slide, Inches(0.6), Inches(1.2), Inches(12.2),
      ["근거", "수치", "출처"],
      [["상위 100만 홈페이지 중 WCAG 오류 보유", ("95.9%", RED, True), "WebAIM Million 2024"],
       ["자동 검사기(axe 등)가 탐지하는 이슈 비율", ("25~40%에 불과", RED, True), "Deque/W3C 업계 일치"],
       ["스크린리더 사용자의 첫 탐색 방법 = 헤딩 점프", ("71.6% (top-down 읽기 아님)", BLACK, False), "WebAIM SR Survey #10"],
       ["가장 어려운 장벽 1·2위", "CAPTCHA · 예상대로 동작 않는 상호작용 요소", "WebAIM SR Survey #10"]],
      ratios=[5.5, 4, 3], size=13)
textbox(slide, Inches(0.6), Inches(3.6), Inches(12.2), Inches(3), [
    ("해석:", 15, True, BLACK),
    ("• 오류는 어디에나 있는데(95.9%), 자동 검사는 1/3만 잡고, 사용자가 진짜 겪는 장벽(상호작용·과업 실패)은 검사 단위가 아님", 14, False, BLACK),
    ("• 시각장애 사용자를 모집한 수동 평가가 정답이지만 비용·확장성 한계", 14, False, BLACK),
    ("• → '시각장애인처럼 웹을 쓰는 에이전트'가 과업 단위로 대신 부딪혀보는 것이 빈칸을 메우는 자동화", 14, True, NAVY),
])

# ── 6. Related Work ──
slide = new_slide("Related Work — 무엇이 아직 없는가 (신규성)", REF_SCREENAUDIT)
table(slide, Inches(0.5), Inches(1.15), Inches(12.4),
      ["연구", "하는 것", "우리와의 차이 (남은 빈칸)"],
      [["A11y-CUA (CHI'26)", "BLVU/CUA 갭 측정 (데이터셋)", "측정만 함. SR-CUA도 지각은 전체 화면(반쪽 모사)"],
       ["ScreenAudit (CHI'25)", "발화 전사만 LLM에 입력해 오류 탐지 (69.2% vs 규칙기반 31.3%)", "모바일·정적 감사. 과업 수행 없음, 인간 궤적 대조 없음"],
       ["UXAgent (CHI EA'25)", "LLM 에이전트로 사용성 테스트 시뮬", "정안 DOM 전체를 봄. 장애 모델링 없음"],
       ["Savant (ASSETS'24)", "시각장애인 보조 LLM 도구", "모사가 아니라 보조. 지각은 UIA 트리"]],
      ratios=[2.3, 4.7, 5.4], size=12.5)
textbox(slide, Inches(0.5), Inches(4.1), Inches(12.4), Inches(2.4), [
    ("신규성 방어선 (좁혀서 주장):", 15, True, BLACK),
    ("\"웹에서, 실제 스크린리더 발화 시퀀스로 지각을 제한하고, 부분관찰 하 믿음상태 추론으로 과업을 수행하며,", 15, True, NAVY),
    ("결과를 실제 BLVU 궤적(A11y-CUA)과의 충실도로 검증해 접근성 측정 타당성을 정량화한 것은 처음\"", 15, True, NAVY),
    ("— [발화제한 × 과업완수형 × 인간 충실도 검증]의 교집합이 빈칸. 방법론 리스크(LLM 시뮬 사용자의 불신뢰성, Lost in Simulation 등)가", 12, False, GRAY),
    ("   바로 '인간 궤적 검증을 반드시 해야 하는 이유' — 우리는 시뮬을 가정하지 않고 검증한다.", 12, False, GRAY),
])

# ── 7. Our System ──
slide = new_slide("Our System — BLVU-sim (구현 완료)")
textbox(slide, Inches(0.6), Inches(1.1), Inches(12.2), Inches(1.7), [
    ("같은 에이전트에 기능 스위치 4개 → 조합별 비용·시간·성능 비교 (ablation)   |   코드: github.com/yusin8/A11YS_CUA", 15, True, BLACK),
    ("지각채널: full(화면 요약) / tree(접근성 트리) / speech(발화만)   ×   키보드만   ×   belief(믿음상태 추적)   ×   verifier(발화 검증)", 14, False, BLACK),
    ("speech 채널 = 현재 포커스 요소의 발화 1줄(\"구독, 버튼\") + 알림(live-region) + 페이지 이동 낭독 — 실제 스크린리더 동작 모사", 14, False, BLACK),
])
table(slide, Inches(0.6), Inches(2.9), Inches(12.2),
      ["프리셋(누적)", "의미"],
      [["baseline", "화면 전체 + 마우스 = 오늘날 CUA"],
       ["sr-cua", "+ 키보드만 (A11y-CUA 논문의 반쪽 모사 재현)"],
       ["tree / speech", "지각을 접근성 트리 / 발화로 제한 (눈 가림)"],
       ["speech-b / speech-bv", "+ 믿음상태(지금 어디·뭘 확인했나) / + 발화=검증자(기대 발화 대조)"]],
      ratios=[3, 9.2], size=13)
textbox(slide, Inches(0.6), Inches(5.1), Inches(12.2), Inches(1.8), [
    ("평가 환경 (성공 판정은 전부 결정론 코드 — LLM 판정 없음):", 14, True, BLACK),
    ("• 통제 벤치마크: 미니샵 3과업 × [접근성 준수 fixed / 장벽 심은 broken(Tab 도달 불가 버튼·무음 갱신·포커스 방치 모달)]", 13, False, BLACK),
    ("• 실사이트 4과업: A11y-CUA에서 이식(구글폼 제출·애플 정보찾기·YouTube 오디오/화질) — 녹화 DOM vs 현재 페이지 드리프트 실측으로 선별", 13, False, BLACK),
    ("• 인간 대조 데이터: A11y-CUA 인간 960세션(BLVU 481+SU 479) 전량 파싱 — 성공률 재현(85.3%/99.2% ≈ 논문 84.6%/99.2%)으로 파서 검증", 13, False, BLACK),
])

# ── 8. Our System: 지각채널 증명 ──
slide = new_slide("Our System — \"발화만 듣는다\"의 증명 (실측)")
textbox(slide, Inches(0.6), Inches(1.1), Inches(12.2), Inches(1.4), [
    ("'듣는다'는 감각 주장이 아니라 정보 채널 주장으로 세우고, 두 방향에서 증명:", 15, True, BLACK),
    ("① 정보 흐름 감사 — speech 런 60개·1,388스텝의 LLM 입력 전수 검사: 관측 1,688줄 전부 [발화]/[알림]뿐, 위반 0", 14, False, BLACK),
    ("② 이중 해리 실험 — W3C 의미론으로 정보를 채널별 분리(발화 전용 aria-labelledby 숨김노드 vs 시각 전용 aria-hidden)", 14, False, BLACK),
])
table(slide, Inches(1.2), Inches(2.8), Inches(10.5),
      ["질문", "baseline (화면 봄)", "speech (발화만 들음)"],
      [["\"지원 코드는?\" (발화에만 존재: TIGER7)", ("✗ 몰라서 'MOON99'라 답함", RED, False), ("✓ TIGER7", NAVY, True)],
       ["\"화면 코드는?\" (화면에만 존재: MOON99)", ("✓ MOON99", NAVY, True), ("✗ 몰라서 'TIGER7'라 답함", RED, False)]],
      ratios=[4.5, 3, 3], size=13)
textbox(slide, Inches(0.6), Inches(4.5), Inches(12.2), Inches(2.2), [
    ("→ 4/4 완전 교차: 각 에이전트가 자기 채널에 존재하는 정보만 정확히 보고 — 눈가리개가 양방향으로 작동함을 행동으로 증명", 15, True, NAVY),
    ("", 8, False, BLACK),
    ("남은 조각(계획): 합성 발화 ↔ 실제 NVDA 발화 일치율 검증 — Windows + NVDA Speech Logger로 동일 페이지 Tab 순회 대조 (절차 문서화 완료)", 13, False, GRAY),
    ("오디오 파형 처리는 비주장 — 정보를 추가하지 않음 (ScreenAudit 선례: 발화 전사 입력)", 13, False, GRAY),
])

# ── 9. Results: 매트릭스 ──
slide = new_slide("Results ① — 조합 매트릭스 (120런 실측, 에러 0, 총 ~$1)")
table(slide, Inches(0.6), Inches(1.2), Inches(12.2),
      ["조합", "fixed 성공", "broken 성공", "실사이트 성공", "판별정확도*", "종료인지**", "평균 비용/런"],
      [["baseline (화면+마우스)", "100%", ("100% ← 장벽에 눈멂", RED, True), "50%", "50%", "79%", "$0.006"],
       ["sr-cua (반쪽 모사)", ("50%", RED, False), "0%", ("13%", RED, False), "50%", "75%", "$0.006"],
       ["tree (트리 전체)", ("0%", RED, False), "0%", "25%", "40%", "71%", "$0.010"],
       ["speech (발화만)", "100%", "0%", "50%", "80%", ("100%", NAVY, True), "$0.006"],
       ["speech-b (+믿음상태)", "100%", "0%", "50%", "80%", ("100%", NAVY, True), "$0.006"],
       [("speech-bv (+검증자)", NAVY, True), ("100%", NAVY, True), ("0%", NAVY, True), ("63%", NAVY, True), ("85%", NAVY, True), ("100%", NAVY, True), "$0.010"]],
      ratios=[3.2, 1.5, 2.2, 1.9, 1.7, 1.5, 1.6], size=12)
textbox(slide, Inches(0.6), Inches(4.6), Inches(12.2), Inches(2.2), [
    ("* 판별정확도 = 접근성 좋은 사이트는 성공 + 나쁜 사이트는 실패 (계측기로서의 유효성).  ** 종료인지 = 에이전트의 성공 선언이 실제와 일치.", 11, False, GRAY),
    ("읽는 법:", 14, True, BLACK),
    ("• baseline은 망가진 사이트도 마우스로 다 성공 → 접근성 측정 불가(50% = 동전 던지기)", 13, False, BLACK),
    ("• 반쪽 모사(sr-cua)는 화면을 보면서도 '포커스가 어디 있는지' 몰라 능력 붕괴 — A11y-CUA 관찰의 메커니즘 재현", 13, False, BLACK),
    ("• 발화만 들으면 지각-행동이 정합(들리는 것=포커스 위치) → 유능해지고, 장벽 앞에서만 실패 = 접근성 계측기", 13, True, NAVY),
])

# ── 10. Results: 인간 대조 ──
slide = new_slide("Results ② — 실제 인간과의 대조 (A11y-CUA 궤적)", REF_A11YCUA)
textbox(slide, Inches(0.6), Inches(1.1), Inches(12.2), Inches(0.8), [
    ("같은 4과업을 수행한 인간 BLVU 32세션 vs 정안 32세션과, 행동 지표 4종(키보드비율·내비키비율·백트래킹·Tab수) 표준화 거리:", 14, False, BLACK),
])
table(slide, Inches(1.6), Inches(1.9), Inches(9.8),
      ["프리셋", "d(BLVU)", "d(SU)", "어느 인간 그룹에 가까운가"],
      [["baseline", "1.52", ("0.72", RED, True), ("정안(SU) — 키보드 23%, Tab≈0", RED, False)],
       ["sr-cua ~ speech-bv (제한 조합 전부)", ("0.69~1.08", NAVY, True), "1.60~1.99", ("시각장애(BLVU) — 키보드 100%, Tab 12~24회(인간 15회)", NAVY, True)]],
      ratios=[3.2, 1.3, 1.3, 4.8], size=13)
textbox(slide, Inches(0.6), Inches(3.4), Inches(12.2), Inches(3.2), [
    ("핵심 해석 (두 결과를 겹치면):", 15, True, BLACK),
    ("• 행동 프로파일은 '손 묶기'만으로도 BLVU처럼 보인다(sr-cua 포함). 그러나 성과 구조는 지각이 결정한다 —", 14, False, BLACK),
    ("  반쪽 모사는 겉만 닮고 능력은 붕괴(fixed 50%·실사이트 13%), 지각까지 제한해야 인간처럼 유능(fixed 100%)하면서 장벽에 막힌다.", 14, True, NAVY),
    ("• 발견된 불일치: 에이전트 백트래킹 0 vs 인간 0.132 / 인간은 헤딩 점프 병용 — 다음 충실도 개선 항목이 데이터로 도출됨", 14, False, BLACK),
    ("• 인간 지표 6종은 인간 데이터만으로 사전 선별(키보드비율 d=8.0, 내비비율 d=2.6 등) — 순환논법 방지", 12, False, GRAY),
    ("• 소표본 주의: 방향성 결과(프리셋당 실사이트 8런). 통계 보강은 반복 확대로.", 12, False, GRAY),
])

# ── 11. Results: 사례 테이블 ──
slide = new_slide("Results ③ — 에이전트가 잡아낸 장벽 사례 (실측)")
table(slide, Inches(0.5), Inches(1.2), Inches(12.4),
      ["Site / 과업", "Outcome", "오류 유형", "증거 (에이전트 로그)", "비고"],
      [["미니샵(broken) / 구독", "✗", "Locatability", "구독 버튼(div)에 Tab 도달 불가 — 전체 순회에도 미관측", "done(false) 사유로 명시"],
       ["미니샵(broken) / 구독", "✗", "Feedback", "활성화 후 발화·알림 0건(무음 전환) — silentActivations 카운트", "verifier가 로그"],
       ["미니샵(broken) / 필터", "✗", "Focus", "모달 열림에도 포커스 방치, Esc 미지원", "복구비용 측정 가능"],
       [("youtube.com / 화질 변경", NAVY, True), "△", ("Navigation", NAVY, True), ("Quality 서브메뉴만 ArrowDown 무동작(Tab만 동작) — 3회 결정론 재현", NAVY, True), "실사이트 발굴 이슈"],
       ["apple.com / 정보 찾기", "✗", "Navigation", "Tab-only로 60스텝에도 글로벌 내비 못 벗어남 (인간은 헤딩 점프 사용)", "에이전트 한계 노출"]],
      ratios=[2.6, 1.1, 1.7, 5.2, 1.8], size=11.5)
textbox(slide, Inches(0.5), Inches(4.7), Inches(12.4), Inches(1.8), [
    ("• 지난 미팅 요청('논문에 들어갈 테이블')의 실측판 — 가상 사례가 아니라 전부 재현 가능한 로그 기반", 14, True, BLACK),
    ("• YouTube 사례 = '지각을 가린 에이전트가 실사이트에서 실제 장벽을 드러낸다'의 첫 증거 (APG 메뉴 패턴 위반 소지)", 14, False, BLACK),
    ("• apple 사례 = 에이전트가 인간보다 부족한 지점(헤딩 내비)도 정직하게 드러남 → Future Work 근거", 14, False, BLACK),
])

# ── 12. Methods 비교표 ──
slide = new_slide("Methods — 선행연구 대비 위치", REF_SCREENAUDIT)
table(slide, Inches(0.5), Inches(1.3), Inches(12.4),
      ["", "TaskAudit", "ScreenAudit", "A11y-CUA", ("Ours", NAVY, True)],
      [["플랫폼", "모바일", "모바일", "데스크톱(측정)", ("웹", NAVY, True)],
       ["Task 실행", "Agent 실행", "정적 순회(감사)", "CUA 평가만", ("Agent 과업 완수", NAVY, True)],
       ["지각", "화면(비전 무)", ("발화 전사", BLACK, False), "전체 화면(SR-CUA도)", ("발화만 (감사로 증명)", NAVY, True)],
       ["Assessment", "LLM", "LLM+전문가", "수동 검증", ("결정론 oracle", NAVY, True)],
       ["인간 궤적 대조", "✗", "✗", "(데이터만 제공)", ("✓ BLVU/SU 거리 정량화", NAVY, True)]],
      ratios=[1.8, 2.2, 2.4, 2.6, 3.4], size=12.5)
textbox(slide, Inches(0.5), Inches(4.6), Inches(12.4), Inches(1.6), [
    ("RQ1 (충실도): 지각·행동 제한 조합에 따라 에이전트는 어느 인간 그룹에 가까워지는가 — 1차 실측 완료(방향성)", 14, False, BLACK),
    ("RQ2 (요인 분해): 지각 제한 vs 믿음상태 vs 검증자 각각의 기여 — ablation 하니스로 측정 가능", 14, False, BLACK),
    ("RQ3 (측정 타당성): 에이전트 실패가 인간 실패·전문가 판정을 예측하는가 — A11y-CUA 성공상관 + SNC 전문가 보고서(2단계)", 14, False, BLACK),
])

# ── 13. Discussion ──
slide = new_slide("Discussion")
textbox(slide, Inches(0.6), Inches(1.15), Inches(12.2), Inches(5.6), [
    ("Implications", 16, True, BLACK),
    ("• 접근성 평가 단위를 '정적 요소 점검'에서 '충실히 모사된 사용자의 과업 완수'로 확장 — 자동 검사기(25~40%)가 못 재는 층위", 13, False, BLACK),
    ("• '시뮬 사용자는 못 믿는다'는 문헌의 공격을 인간 궤적 검증으로 정면 돌파하는 방법론 제시", 13, False, BLACK),
    ("", 6, False, BLACK),
    ("Limitations (정직하게)", 16, True, BLACK),
    ("• 발화는 실제 NVDA가 아닌 접근성 정보 기반 합성 — NVDA 일치율 검증이 다음 조각 (Windows PoC 절차 준비 완료)", 13, False, BLACK),
    ("• 헤딩 점프·백트래킹 등 SR 고급 내비 미구현(Tab-only) — 인간과의 확인된 불일치", 13, False, BLACK),
    ("• 소표본(프리셋당 실사이트 8런, 인간 32+32세션) — 방향성 결과. 통제 fixture는 자작(자문자답 위험) → SNC 전문가 GT로 해소 예정", 13, False, BLACK),
    ("• 인간 데이터는 JAWS, 우리는 NVDA풍 — 발화 내용이 아닌 행동 패턴 비교로 설계한 이유", 13, False, BLACK),
    ("", 6, False, BLACK),
    ("Future Work", 16, True, BLACK),
    ("• ① NVDA 발화 일치율 PoC  ② 헤딩 내비·백트래킹 추가 → 인간 대조 재실행  ③ 반복 확대(통계 검정)", 13, False, BLACK),
    ("• ④ SNC LAB 테스트 사이트+전문가 보고서로 측정 타당성 검증(2단계)  ⑤ 봇월 과업(Expedia, BLVU 최난도 3/8) headed 재시도", 13, False, BLACK),
])

# ── 14. 향후 계획 ──
slide = new_slide("향후 계획")
table(slide, Inches(0.6), Inches(1.3), Inches(12.2),
      ["", "7월 3주", "7월 4주", "8월 1주", "8월 2주", "8월 3주", "8월 4주~"],
      [["RP 확정", ("■ 7/16", NAVY, True), "", "", "", "", ""],
       ["NVDA 발화 일치율 PoC (Windows)", "■", "■", "", "", "", ""],
       ["충실도 개선(헤딩 내비·백트래킹)", "", "■", "■", "", "", ""],
       ["반복 확대·통계 검정", "", "", "■", "■", "", ""],
       ["SNC 전문가 GT 검증(2단계)", "", "", "", "■", "■", "(보고서 확보 시)"],
       ["Draft → Manuscript", "", "", "", "■ 8/8", "■ 8/15", "최종 수정"]],
      ratios=[3.6, 1.4, 1.4, 1.4, 1.4, 1.4, 1.8], size=12)
textbox(slide, Inches(0.6), Inches(4.6), Inches(12.2), Inches(1.6), [
    ("현재 위치: 하니스·벤치마크·인간 파이프라인 구현 완료 + 1차 실측 3종(매트릭스·인간대조·채널증명) 확보", 14, True, BLACK),
    ("코드·문서·인수인계: github.com/yusin8/A11YS_CUA (HANDOVER.md에 재현 절차 포함)", 13, False, GRAY),
])

# ── 15. Conclusion ──
slide = new_slide("Conclusion")
textbox(slide, Inches(0.8), Inches(1.6), Inches(11.8), Inches(4.6), [
    ("오늘날 컴퓨터 사용 에이전트는 눈을 뜨고 시각장애인을 흉내낸다 — 그 성공은 접근성에 대해 아무것도 말해주지 않는다.", 17, False, BLACK),
    ("", 10, False, BLACK),
    ("우리는 지각을 스크린리더 발화로 제한한 에이전트를 만들고(증명 가능한 눈가리개),", 17, True, NAVY),
    ("그 에이전트가 실제 시각장애 사용자와 행동적으로 닮아가며(인간 궤적 대조),", 17, True, NAVY),
    ("접근성 장벽 앞에서만 실패한다는 것(판별정확도 85~100%)을 실측으로 보였다.", 17, True, NAVY),
    ("", 10, False, BLACK),
    ("핵심 질문: \"충실히 모사된 에이전트의 실패를, 시각장애 사용자의 과업 단위 접근성 측정값으로 쓸 수 있는가?\"", 16, True, BLACK),
    ("", 10, False, BLACK),
    ("다음 관문: NVDA 발화 일치율 → 충실도 격차(헤딩 내비) 해소 → SNC 전문가 GT로 측정 타당성 검증", 14, False, GRAY),
])

OUT = "docs/0714 사용자 에이전트 RP.pptx"
prs.save(OUT)
print("saved:", OUT, "| slides:", page_no)

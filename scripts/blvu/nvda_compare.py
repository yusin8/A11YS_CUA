#!/usr/bin/env python3
"""주장 B(발화 충실도) — 우리 합성 발화 vs 실제 NVDA 발화 요소별 대조.

입력:
  --ours  docs/results/nvda-our-utterances-<variant>.json   (nvda-capture.ts 산출)
  --nvda  <Speech Logger 로그 .txt>                          (NVDA+Speech Logger가 기록한 실제 발화)
지표:
  role 일치율 / name 일치율 / state 일치율 (의미단위 매핑 후) + 순서 일치(Kendall tau)
설계: NVDA는 영어/한국어 role명, 우리는 한국어 합성 → 이중언어 어휘표로 정규화 후 비교.
      NVDA 로그의 문서·랜드마크·모드 안내 등 잡음은 '인터랙티브 role 토큰이 없는 줄'로 자동 필터.

사용: python scripts/blvu/nvda_compare.py --ours <json> --nvda <txt> [--json]
      python scripts/blvu/nvda_compare.py --self-test        # mock NVDA-ko 로그로 하니스 검증
"""
import argparse
import json
import re
import sys
from pathlib import Path

# ── 의미단위 매핑(이중언어) ─────────────────────────────────────────────
ROLE_LEX = {
    "button": "button", "버튼": "button", "단추": "button",
    "link": "link", "링크": "link",
    "edit": "textbox", "edit box": "textbox", "editable text": "textbox",
    "편집": "textbox", "편집창": "textbox", "입력": "textbox", "입력란": "textbox", "편집 가능": "textbox",
    "combo box": "combobox", "combobox": "combobox", "콤보 상자": "combobox", "콤보상자": "combobox",
    "check box": "checkbox", "checkbox": "checkbox", "체크 박스": "checkbox", "체크박스": "checkbox",
    "radio button": "radio", "radio": "radio", "라디오 단추": "radio", "라디오 버튼": "radio",
    "heading": "heading", "제목": "heading",
    "dialog": "dialog", "대화상자": "dialog", "대화 상자": "dialog",
}
STATE_LEX = {
    "blank": "blank", "empty": "blank", "공백": "blank", "빈칸": "blank", "빈줄": "blank",
    "unavailable": "disabled", "dimmed": "disabled", "disabled": "disabled",
    "사용 불가": "disabled", "사용불가": "disabled", "흐릿": "disabled", "흐림": "disabled",
    "checked": "checked", "선택됨": "checked", "체크됨": "checked",
    "not checked": "unchecked", "unchecked": "unchecked", "선택 안 됨": "unchecked", "선택안됨": "unchecked",
    "required": "required", "필수": "required",
    "expanded": "expanded", "펼쳐짐": "expanded", "확장됨": "expanded",
    "collapsed": "collapsed", "접힘": "collapsed",
}
INTERACTIVE = {"button", "link", "textbox", "combobox", "checkbox", "radio"}

# 매핑 키를 길이 내림차순으로(다어절 우선 매칭: "combo box" > "box")
_ROLE_KEYS = sorted(ROLE_LEX, key=len, reverse=True)
_STATE_KEYS = sorted(STATE_LEX, key=len, reverse=True)


def norm_name(s: str) -> str:
    return re.sub(r"\s+", " ", s.strip()).casefold()


# NVDA가 browse 모드에서 컨트롤과 함께 읽는 구조 토큰(이름 아님) — 이름 추출 시 건너뜀
STRUCTURAL = {"영역", "영역 끝", "문서", "프레임", "응용프로그램", "윈도우", "탐색 모드",
              "포커스 모드", "목록", "표", "그룹화", "배너", "본문", "탐색"}


def parse_utterance(text: str) -> dict | None:
    """NVDA 발화 한 줄 → {role, name, states}.
    Speech Logger separator=2spc → 필드는 '2칸 이상 공백'으로 분리(이름 내부 단일 공백은 보존).
    role 필드가 없으면 None(구조/문서 안내 등 잡음). 이름 = role 필드 바로 앞의 비구조·비상태 필드."""
    fields = [f.strip() for f in re.split(r"\s{2,}", re.sub(r"[,、]", "  ", text).strip()) if f.strip()]
    if not fields:
        return None
    role = None
    role_idx = -1
    for i, f in enumerate(fields):  # 마지막 role 필드 채택(컨테이너보다 컨트롤이 뒤에 옴)
        key = f.casefold()
        if key in ROLE_LEX:
            role, role_idx = ROLE_LEX[key], i
    if role is None:
        return None
    states = {STATE_LEX[f.casefold()] for f in fields if f.casefold() in STATE_LEX}
    name = ""
    for j in range(role_idx - 1, -1, -1):
        f = fields[j]
        if f.casefold() in STATE_LEX or f.casefold() in ROLE_LEX or f in STRUCTURAL:
            continue
        name = f
        break
    return {"role": role, "name": norm_name(name), "states": states}


def ours_items(path: Path) -> list[dict]:
    data = json.loads(path.read_text(encoding="utf8"))
    out = []
    for it in data["sequence"]:
        states = set(it.get("states", []))
        if "빈칸" in it.get("utterance", ""):
            states.add("blank")
        out.append({"role": it["role"], "name": norm_name(it["name"]), "states": states})
    return out


# 브라우저 크롬(툴바/주소창 등) 발화 — 페이지 컨트롤이 아니므로 제외
BROWSER_UI = {"탭 검색", "파일", "주소창 및 검색창", "현재 탭을 북마크에 추가",
              "도구 모음", "북마크", "탭 목록", "메뉴", "새 탭", "뒤로", "앞으로", "새로 고침"}


def nvda_items(path: Path) -> list[dict]:
    lines = path.read_text(encoding="utf8").splitlines()
    items = []
    for ln in lines:
        if not ln.strip():
            continue
        p = parse_utterance(ln)
        # 인터랙티브 role + 비어있지 않은 이름 + 브라우저 크롬 아님
        if p and p["role"] in INTERACTIVE and p["name"] and p["name"] not in {n.casefold() for n in BROWSER_UI}:
            items.append(p)
    # 같은 컨트롤(name+role)의 state는 합집합 — NVDA는 focus 모드에선 'blank' 등을 말하지만
    # browse 재낭독에선 생략함(같은 필드에 대한 낭독 상세도 차이일 뿐). 한 번이라도 announce했으면 반영.
    state_union: dict[tuple, set] = {}
    for it in items:
        state_union.setdefault((it["name"], it["role"]), set()).update(it["states"])
    for it in items:
        it["states"] = set(state_union[(it["name"], it["role"])])
    # 연속 중복(같은 name+role) 축약 — browse 모드 재낭독 대응
    dedup = []
    for it in items:
        if dedup and dedup[-1]["role"] == it["role"] and dedup[-1]["name"] == it["name"]:
            continue
        dedup.append(it)
    return dedup


def kendall_tau(order: list[int]) -> float:
    n = len(order)
    if n < 2:
        return float("nan")
    conc = disc = 0
    for i in range(n):
        for j in range(i + 1, n):
            if order[i] < order[j]:
                conc += 1
            elif order[i] > order[j]:
                disc += 1
    tot = n * (n - 1) / 2
    return (conc - disc) / tot if tot else float("nan")


def compare(ours: list[dict], nvda: list[dict]) -> dict:
    nvda_full = len(nvda)
    # NVDA 발화가 더 많으면(브라우저 로드 재낭독 등) Tab 순회 블록인 '마지막 N개'를 정렬에 사용
    if len(nvda) > len(ours):
        nvda = nvda[-len(ours):]
    n = min(len(ours), len(nvda))
    role_hits = sum(1 for i in range(n) if ours[i]["role"] == nvda[i]["role"])
    name_hits = sum(1 for i in range(n) if ours[i]["name"] == nvda[i]["name"])
    state_hits = sum(1 for i in range(n) if ours[i]["states"] == nvda[i]["states"])

    # 순서 일치: ours 각 원소를 nvda에서 (name,role)로 매칭 → nvda 인덱스 수열의 Kendall tau
    used = set()
    order = []
    for o in ours:
        found = None
        for k, nv in enumerate(nvda):
            if k in used:
                continue
            if nv["role"] == o["role"] and nv["name"] == o["name"]:
                found = k
                break
        if found is not None:
            used.add(found)
            order.append(found)
    tau = kendall_tau(order) if len(order) >= 2 else float("nan")

    return {
        "n_ours": len(ours), "n_nvda_controls": nvda_full, "n_aligned": n,
        "count_match": len(ours) == len(nvda),
        "role_rate": role_hits / n if n else 0.0,
        "name_rate": name_hits / n if n else 0.0,
        "state_rate": state_hits / n if n else 0.0,
        "matched_for_order": len(order),
        "kendall_tau": tau,
    }


def report(res: dict, as_json: bool) -> None:
    if as_json:
        r = dict(res)
        r["kendall_tau"] = None if r["kendall_tau"] != r["kendall_tau"] else r["kendall_tau"]
        print(json.dumps(r, ensure_ascii=False, indent=2))
        return
    print(f"  우리 요소 {res['n_ours']}개 / NVDA 컨트롤 발화 {res['n_nvda_controls']}개 "
          f"(정렬 {res['n_aligned']}쌍, count_match={res['count_match']})")
    print(f"  role  일치율 : {res['role_rate']:.1%}")
    print(f"  name  일치율 : {res['name_rate']:.1%}")
    print(f"  state 일치율 : {res['state_rate']:.1%}")
    tau = res["kendall_tau"]
    print(f"  순서 일치(Kendall tau) : {'n/a' if tau != tau else f'{tau:+.3f}'}  (매칭 {res['matched_for_order']}쌍)")


# ── 자체 검증: 실제 한국어 NVDA가 fixed fixture에서 낼 법한 mock 로그로 하니스 동작 확인 ──
MOCK_NVDA_KO = """쇼핑몰 데모  문서
탐색 모드
이름  편집  공백
이메일  편집  공백
구독  버튼
담기  버튼
필터 열기  버튼
""".strip()


def self_test() -> int:
    import tempfile
    ours_path = Path("docs/results/nvda-our-utterances-fixed.json")
    if not ours_path.exists():
        print("self-test 전제: docs/results/nvda-our-utterances-fixed.json 필요 "
              "(node --import tsx scripts/blvu/nvda-capture.ts --variant fixed)")
        return 2
    ours = ours_items(ours_path)
    with tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False, encoding="utf8") as f:
        f.write(MOCK_NVDA_KO)
        mock = Path(f.name)

    print("[self-test 1] 완전 일치(mock NVDA-ko == 우리 fixed) — 기대: role/name/state 100%, tau=+1")
    res = compare(ours, nvda_items(mock))
    report(res, False)
    ok1 = (res["role_rate"] == 1.0 and res["name_rate"] == 1.0 and res["state_rate"] == 1.0
           and abs(res["kendall_tau"] - 1.0) < 1e-9 and res["count_match"])
    print("  => PASS" if ok1 else "  => FAIL")

    print("\n[self-test 2] 순서 뒤섞기(구독↔담기 스왑) — 기대: tau < 1 로 순서불일치 검출")
    shuffled = MOCK_NVDA_KO.replace("구독  버튼", "TMP").replace("담기  버튼", "구독  버튼").replace("TMP", "담기  버튼")
    mock2 = Path(tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False, encoding="utf8").name)
    mock2.write_text(shuffled, encoding="utf8")
    res2 = compare(ours, nvda_items(mock2))
    report(res2, False)
    ok2 = res2["kendall_tau"] < 1.0
    print("  => PASS" if ok2 else "  => FAIL")

    print("\n[self-test 3] role 왜곡(구독 버튼→링크) — 기대: role 일치율 하락")
    bad = MOCK_NVDA_KO.replace("구독  버튼", "구독  링크")
    mock3 = Path(tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False, encoding="utf8").name)
    mock3.write_text(bad, encoding="utf8")
    res3 = compare(ours, nvda_items(mock3))
    report(res3, False)
    ok3 = res3["role_rate"] < 1.0
    print("  => PASS" if ok3 else "  => FAIL")

    allok = ok1 and ok2 and ok3
    print("\n=== self-test " + ("ALL PASS ===" if allok else "FAIL ==="))
    return 0 if allok else 1


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--ours")
    ap.add_argument("--nvda")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--self-test", action="store_true")
    args = ap.parse_args()
    if args.self_test:
        return self_test()
    if not args.ours or not args.nvda:
        ap.error("--ours 와 --nvda 필요 (또는 --self-test)")
    ours = ours_items(Path(args.ours))
    nvda = nvda_items(Path(args.nvda))
    print(f"대조: ours={args.ours}  nvda={args.nvda}")
    report(compare(ours, nvda), args.json)
    return 0


if __name__ == "__main__":
    sys.exit(main())

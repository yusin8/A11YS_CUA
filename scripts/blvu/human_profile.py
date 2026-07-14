#!/usr/bin/env python3
"""A11y-CUA 인간 트레이스 → 행동 프로파일 추출 (인간대조 계획 P1~P2).

입력: datasets/a11y-cua/reduced/{BLVU,SU}/<참가자>/<과업>/ (metadata_*.json + 이벤트 로그 *.json)
출력: datasets/a11y-cua/profiles.csv (세션 단위 지표) + BLVU vs SU 분리력(Cohen's d) 리포트

지표는 에이전트 측정치와 대응되도록 설계 (lib/blvu_sim/agent.ts의 RunMetrics 참조).
사용: python3 scripts/blvu/human_profile.py [--root datasets/a11y-cua/reduced]
"""
import argparse
import csv
import json
import math
import statistics
from pathlib import Path

NAV_KEYS = {"Tab", "Up", "Down", "Left", "Right", "Home", "End", "Page_Up", "Page_Down",
            "PageUp", "PageDown", "F6", "Escape"}
ACTIVATE_KEYS = {"Return", "Enter", "Space", "space"}


def classify(event_type: str) -> str:
    if event_type.startswith("key"):
        return "key"
    if event_type.startswith(("mouse", "click", "scroll", "drag")):
        return "mouse"
    return "other"


def session_metrics(session_dir: Path) -> dict | None:
    meta_files = list(session_dir.glob("metadata_*.json"))
    if not meta_files:
        return None
    meta = json.loads(meta_files[0].read_text(encoding="utf8"))
    task = meta.get("task", {})
    events = []
    for f in sorted(session_dir.glob("*.json")):
        if f.name.startswith("metadata_") or "a11y_tree" in f.name:
            continue
        try:
            data = json.loads(f.read_text(encoding="utf8"))
        except json.JSONDecodeError:
            continue
        if isinstance(data, list):
            events.extend(e for e in data if isinstance(e, dict) and "event" in e)

    if not events:
        return None
    events.sort(key=lambda e: e.get("timestamp", 0))

    # 재녹화 세션 보정: metadata의 세션 창(started_at~ended_at) 밖 이벤트 제외 (이벤트 파일에 이전 시도가 섞임)
    session = meta.get("session", {})
    started, ended = session.get("started_at"), session.get("ended_at")
    if started and ended:
        window = [e for e in events if started - 5 <= e.get("timestamp", 0) <= ended + 5]
        if window:
            events = window

    n_key = n_mouse = n_nav = n_hotkey = n_tab = n_shift_tab = n_activate = 0
    for e in events:
        ev = e["event"]
        # 데이터셋 스키마: 키 이벤트는 dict({"type":"key_press",...}), 마우스 이벤트는 문자열("mouse_click")
        if isinstance(ev, str):
            ev = {"type": ev}
        elif not isinstance(ev, dict):
            continue
        kind = classify(str(ev.get("type", "")))
        if kind == "key":
            n_key += 1
            key = str(ev.get("key", ""))
            mods = set(ev.get("modifiers", []) or [])
            if key in NAV_KEYS or key.startswith("Arrow"):
                n_nav += 1
                if key == "Tab":
                    if "Shift" in mods:
                        n_shift_tab += 1
                    else:
                        n_tab += 1
            if mods & {"Ctrl", "Alt", "Win", "Cmd"}:
                n_hotkey += 1
            if key in ACTIVATE_KEYS:
                n_activate += 1
        elif kind == "mouse":
            n_mouse += 1

    n_input = n_key + n_mouse
    if n_input == 0:
        return None
    ts = [e.get("timestamp", 0) for e in events if e.get("timestamp")]
    duration = (max(ts) - min(ts)) if len(ts) > 1 else 0.0
    tabs_total = n_tab + n_shift_tab

    return {
        "group": session_dir.parts[-3],
        "participant": session_dir.parts[-2],
        "task_id": task.get("task_id"),
        "task_group": task.get("task_group"),
        "success": task.get("success"),
        "n_events": n_input,
        "duration_s": round(duration, 1),
        "keyboard_ratio": round(n_key / n_input, 4),
        "nav_key_ratio": round(n_nav / n_key, 4) if n_key else 0.0,
        "hotkey_ratio": round(n_hotkey / n_key, 4) if n_key else 0.0,
        "backtrack_ratio": round(n_shift_tab / tabs_total, 4) if tabs_total else 0.0,
        "tab_presses": tabs_total,
        "activate_presses": n_activate,
        "events_per_sec": round(n_input / duration, 3) if duration > 0 else 0.0,
    }


def cohens_d(a: list[float], b: list[float]) -> float:
    if len(a) < 2 or len(b) < 2:
        return float("nan")
    va, vb = statistics.variance(a), statistics.variance(b)
    pooled = math.sqrt(((len(a) - 1) * va + (len(b) - 1) * vb) / (len(a) + len(b) - 2))
    return (statistics.mean(a) - statistics.mean(b)) / pooled if pooled else float("nan")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", default="datasets/a11y-cua/reduced")
    parser.add_argument("--out", default="datasets/a11y-cua/profiles.csv")
    args = parser.parse_args()
    root = Path(args.root)

    rows = []
    for group in ("BLVU", "SU"):
        for session_dir in sorted((root / group).glob("*/*/")):
            m = session_metrics(session_dir)
            if m:
                rows.append(m)
    if not rows:
        raise SystemExit(f"세션 없음: {root} — 다운로드 완료 여부 확인")

    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    with out.open("w", newline="", encoding="utf8") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        writer.writeheader()
        writer.writerows(rows)

    blvu = [r for r in rows if r["group"] == "BLVU"]
    su = [r for r in rows if r["group"] == "SU"]
    print(f"세션: BLVU {len(blvu)} / SU {len(su)} → {out}")
    print(f"성공률: BLVU {sum(1 for r in blvu if r['success'])/len(blvu):.1%} / SU {sum(1 for r in su if r['success'])/len(su):.1%}")
    print(f"\n{'지표':<18}{'BLVU 평균':>12}{'SU 평균':>12}{'Cohen d':>10}")
    metrics = ["keyboard_ratio", "nav_key_ratio", "hotkey_ratio", "backtrack_ratio",
               "n_events", "duration_s", "events_per_sec", "tab_presses"]
    for m in metrics:
        a = [float(r[m]) for r in blvu]
        b = [float(r[m]) for r in su]
        d = cohens_d(a, b)
        print(f"{m:<18}{statistics.mean(a):>12.3f}{statistics.mean(b):>12.3f}{d:>10.2f}")
    print("\n※ |d|≥0.8 = 강한 분리(에이전트 대조 지표로 채택 후보)")


if __name__ == "__main__":
    main()

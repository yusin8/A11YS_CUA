#!/usr/bin/env python3
"""P5: 에이전트 행동 프로파일 vs 인간(BLVU/SU) 대조.

에이전트 런(results.jsonl)의 행동 지표를 human_profile.py와 동일 정의로 환산하고,
같은 과업의 인간 세션 분포와 표준화 거리(z-distance)를 계산해
각 프리셋이 BLVU와 SU 중 어느 그룹에 가까운지 판정한다.

사용: python3 scripts/blvu/compare_human.py --run <run-id> [--profiles datasets/a11y-cua/profiles.csv]
"""
import argparse
import csv
import json
import math
import statistics
from pathlib import Path

# 구조 지표만 사용 (duration/tempo는 LLM 지연이 섞여 인간과 직접 비교 불가 — 참고 보고만)
STRUCT = ["keyboard_ratio", "nav_key_ratio", "backtrack_ratio", "tab_presses"]
# live 과업 ↔ A11y-CUA task_id 매핑
TASK_MAP = {"a11ycua-3-apple": 3, "a11ycua-7-form": 7, "a11ycua-57-audio": 57, "a11ycua-58-quality": 58}


def agent_metrics(result: dict) -> dict | None:
    m = result.get("metrics", {})
    keys, mouse = m.get("keyPresses", 0), m.get("mouseActions", 0)
    total = keys + mouse
    if total == 0:
        return None
    tabs = m.get("tabPresses", 0)
    return {
        "keyboard_ratio": keys / total,
        "nav_key_ratio": (m.get("navKeyPresses", 0) / keys) if keys else 0.0,
        "backtrack_ratio": (m.get("shiftTabPresses", 0) / tabs) if tabs else 0.0,
        "tab_presses": tabs,
        "duration_s": m.get("wallMs", 0) / 1000,
        "events_per_sec": total / (m.get("wallMs", 1) / 1000),
    }


def load_humans(profiles: Path, task_ids: set[int]) -> dict[str, list[dict]]:
    groups: dict[str, list[dict]] = {"BLVU": [], "SU": []}
    with profiles.open(encoding="utf8") as f:
        for row in csv.DictReader(f):
            if task_ids and int(row["task_id"]) not in task_ids:
                continue
            groups[row["group"]].append({k: float(row[k]) for k in STRUCT})
    return groups


def centroid_stats(sessions: list[dict]) -> dict[str, tuple[float, float]]:
    out = {}
    for k in STRUCT:
        vals = [s[k] for s in sessions]
        out[k] = (statistics.mean(vals), statistics.stdev(vals) if len(vals) > 1 else 1.0)
    return out


def z_distance(point: dict, stats: dict[str, tuple[float, float]], pooled_sd: dict[str, float]) -> float:
    return math.sqrt(sum(((point[k] - stats[k][0]) / (pooled_sd[k] or 1.0)) ** 2 for k in STRUCT) / len(STRUCT))


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--run", required=True)
    ap.add_argument("--profiles", default="datasets/a11y-cua/profiles.csv")
    ap.add_argument("--all-tasks", action="store_true", help="live 과업 매칭 대신 전체 인간 세션과 비교")
    args = ap.parse_args()
    run_dir = Path(args.run if "/" in args.run else f".omx/state/blvu-runs/{args.run}")

    records = [json.loads(line) for line in (run_dir / "results.jsonl").read_text(encoding="utf8").splitlines() if line]
    task_ids = set() if args.all_tasks else {TASK_MAP[r["taskId"]] for r in records if r["taskId"] in TASK_MAP}
    humans = load_humans(Path(args.profiles), task_ids)
    if not humans["BLVU"]:
        raise SystemExit("인간 세션 없음 — --all-tasks 또는 profiles.csv 확인")
    blvu_stats, su_stats = centroid_stats(humans["BLVU"]), centroid_stats(humans["SU"])
    pooled_sd = {k: statistics.stdev([s[k] for s in humans["BLVU"] + humans["SU"]]) for k in STRUCT}
    scope = f"과업 {sorted(task_ids)}" if task_ids else "전체 과업"
    print(f"인간 기준: BLVU {len(humans['BLVU'])}세션 / SU {len(humans['SU'])}세션 ({scope})\n")

    by_preset: dict[str, list[dict]] = {}
    for r in records:
        res = r.get("result", {})
        if "error" in res:
            continue
        if not args.all_tasks and r["taskId"] not in TASK_MAP:
            continue  # fixture 과업은 인간 대응 없음
        m = agent_metrics(res)
        if m:
            by_preset.setdefault(r["preset"], []).append(m)

    header = f"{'프리셋':<12}{'런':>4}{'d(BLVU)':>9}{'d(SU)':>8}{'가까운쪽':>9}  " + "  ".join(f"{k}" for k in STRUCT)
    print(header)
    for preset, runs in by_preset.items():
        d_blvu = statistics.mean(z_distance(m, blvu_stats, pooled_sd) for m in runs)
        d_su = statistics.mean(z_distance(m, su_stats, pooled_sd) for m in runs)
        closer = "BLVU ✓" if d_blvu < d_su else "SU"
        means = "  ".join(f"{statistics.mean(x[k] for x in runs):.3f}" for k in STRUCT)
        print(f"{preset:<12}{len(runs):>4}{d_blvu:>9.2f}{d_su:>8.2f}{closer:>9}  {means}")

    print(f"\n인간 중심값 (참고):")
    for name, stats in (("BLVU", blvu_stats), ("SU", su_stats)):
        means = "  ".join(f"{stats[k][0]:.3f}" for k in STRUCT)
        print(f"{name:<12}{'':>4}{'':>9}{'':>8}{'':>9}  {means}")
    print("\n※ d = 4개 구조 지표(키보드비율·내비비율·백트래킹·Tab수)의 표준화 거리. duration/tempo는 LLM 지연 포함이라 제외.")


if __name__ == "__main__":
    main()

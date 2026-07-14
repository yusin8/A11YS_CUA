#!/usr/bin/env python3
"""측정 타당성 분석: 에이전트 과업별 성공률 vs 실제 인간 BLVU/SU 성공률.

질문: "지각 제한(speech) 에이전트의 과업 성공/실패가 실제 BLVU와 일치하는가?"
- 에이전트 성공률: .omx/state/blvu-runs/<run>/results.jsonl (라이브 과업, preset별)
- 인간 ground truth: datasets/a11y-cua/profiles.csv (BLVU/SU 과업별 성공률)
- 지표: 과업별 |에이전트성공률 − BLVU성공률| 평균(=BLVU 정렬오차), SU 정렬오차, 상관.

사용: python scripts/blvu/measurement_validity.py --run live-matrix-1
"""
import argparse
import csv
import json
import statistics
from collections import defaultdict
from pathlib import Path

# live 과업 id ↔ A11y-CUA task_id
TASK_MAP = {"a11ycua-3-apple": "3", "a11ycua-7-form": "7", "a11ycua-57-audio": "57", "a11ycua-58-quality": "58"}


def human_task_rates(profiles: Path):
    rows = list(csv.DictReader(profiles.open(encoding="utf8")))
    c = defaultdict(lambda: [0, 0])
    for r in rows:
        if r["task_id"] in TASK_MAP.values():
            key = (r["group"], r["task_id"])
            c[key][0] += 1
            if str(r["success"]).lower() in ("true", "1"):
                c[key][1] += 1
    return {k: s / n for k, (n, s) in c.items() if n}


def agent_task_rates(run_dir: Path):
    recs = [json.loads(l) for l in (run_dir / "results.jsonl").read_text(encoding="utf8").splitlines() if l]
    c = defaultdict(lambda: [0, 0])  # (preset, taskid) -> [n, success]
    for r in recs:
        res = r.get("result", {})
        if "error" in res:
            continue
        tid = TASK_MAP.get(r["taskId"])
        if not tid:
            continue
        c[(r["preset"], tid)][0] += 1
        if res.get("success"):
            c[(r["preset"], tid)][1] += 1
    return c


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--run", required=True)
    ap.add_argument("--profiles", default="datasets/a11y-cua/profiles.csv")
    args = ap.parse_args()
    run_dir = Path(args.run if "/" in args.run else f".omx/state/blvu-runs/{args.run}")

    human = human_task_rates(Path(args.profiles))
    agent = agent_task_rates(run_dir)
    tasks = sorted(TASK_MAP.values(), key=int)
    presets = sorted({p for (p, _) in agent})

    blvu = {t: human.get(("BLVU", t), float("nan")) for t in tasks}
    su = {t: human.get(("SU", t), float("nan")) for t in tasks}
    name = {v: k.split("-", 2)[-1] for k, v in TASK_MAP.items()}

    print(f"인간 ground truth (과업별 성공률):")
    print("  BLVU: " + "  ".join(f"{name[t]}={blvu[t]:.0%}" for t in tasks))
    print("  SU  : " + "  ".join(f"{name[t]}={su[t]:.0%}" for t in tasks))
    print()
    hdr = f"{'프리셋':<10}" + "".join(f"{name[t]:>10}" for t in tasks) + f"{'|Δ|BLVU':>10}{'|Δ|SU':>9}"
    print(hdr)
    for p in presets:
        rates = {}
        for t in tasks:
            n, s = agent[(p, t)]
            rates[t] = (s / n) if n else float("nan")
        cells = "".join(f"{rates[t]:>9.0%} " for t in tasks)
        d_blvu = statistics.mean(abs(rates[t] - blvu[t]) for t in tasks if rates[t] == rates[t])
        d_su = statistics.mean(abs(rates[t] - su[t]) for t in tasks if rates[t] == rates[t])
        print(f"{p:<10}{cells}{d_blvu:>9.0%}{d_su:>9.0%}")
    print()
    print("※ |Δ|BLVU = 과업별 |에이전트성공률 − BLVU성공률| 평균 (0에 가까울수록 BLVU 성과와 일치).")
    print("  주의: 현 4과업은 모두 BLVU 100% 성공 → 민감도(성공 일치)만 검증. 특이도(BLVU 실패 과업)는 없음.")


if __name__ == "__main__":
    main()

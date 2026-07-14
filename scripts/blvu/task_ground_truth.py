#!/usr/bin/env python3
"""라이브 과업(3,7,57,58)의 인간 BLVU/SU 성공률 = 측정 타당성 ground truth.
profiles.csv(A11y-CUA 실인간 955세션)에서 과업별 그룹별 성공률 산출."""
import csv
from collections import defaultdict
from pathlib import Path

TASKS = {"3": "apple", "7": "form", "57": "audio", "58": "quality"}


def human_rates(profiles="datasets/a11y-cua/profiles.csv"):
    rows = list(csv.DictReader(open(profiles, encoding="utf8")))
    c = defaultdict(lambda: [0, 0])  # (group, task) -> [n, success]
    for r in rows:
        t = r["task_id"]
        if t in TASKS:
            g = r["group"]
            c[(g, t)][0] += 1
            if str(r["success"]).lower() in ("true", "1"):
                c[(g, t)][1] += 1
    out = {}
    for (g, t), (n, s) in c.items():
        out[(g, t)] = (s, n, s / n if n else 0.0)
    return out


if __name__ == "__main__":
    r = human_rates()
    print(f"{'과업':<16}{'BLVU 성공률':>14}{'SU 성공률':>14}")
    for t, name in TASKS.items():
        b = r.get(("BLVU", t)); s = r.get(("SU", t))
        bs = f"{b[2]:.0%} ({b[0]}/{b[1]})" if b else "-"
        ss = f"{s[2]:.0%} ({s[0]}/{s[1]})" if s else "-"
        print(f"{name+' (t'+t+')':<16}{bs:>14}{ss:>14}")

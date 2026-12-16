"""The data behind "Keep the pack cool": PackTherm's road-trip study, every design
with its hottest cell's temperature over the trip.

    python3 tools/make_pack_study.py <PackTherm checkout>

Runs the study PackTherm's README is built on (docs/examples/m50_roadtrip_35c.yaml,
normal mode, every design keeping its trace) with the checkout's own code, then
checks every design against the study's committed table
(docs/examples/module_m50_roadtrip_130kmh_35c_designs.csv, the README's source)
and stops if any figure differs. The figures written are the committed table's;
the run supplies only each design's temperature over time. Writes
public/games/pack_study.json. Takes about ten minutes on two cores.
"""

import csv
import json
import math
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
OUT = HERE / "public" / "games" / "pack_study.json"
STUDY = "docs/examples/m50_roadtrip_35c.yaml"
TABLE = "docs/examples/module_m50_roadtrip_130kmh_35c_designs.csv"
RESULTS = "docs/examples/module_m50_roadtrip_130kmh_35c_results.json"

# How close a fresh run must come to the committed table to count as the same study.
TOL = {"T_peak_C": 0.05, "mass_overhead_pct": 0.01, "aux_energy_pct": 0.005}


def num(x):
    """A float from the table, or None for an empty or infinite cell."""
    try:
        v = float(x)
    except (TypeError, ValueError):
        return None
    return v if math.isfinite(v) else None


def flag(x):
    return str(x) == "True"


def main(repo: Path):
    sys.path.insert(0, str(repo / "src"))
    import packtherm
    from packtherm.design import _map
    from packtherm.module_design import _eval_args, module_study_result, recheck_args
    from packtherm.study import load_study

    study = load_study(str(repo / STUDY)).build()
    designs = study.designs()
    done = [0]

    def progress(n, total):
        if n - done[0] >= 5 or n == total:
            done[0] = n
            print(f"  {n}/{total} designs", flush=True)

    # As run_module_study does (every design keeping its trace), but keeping
    # every trace rather than only the picks'.
    rows = _map(_eval_args, [(study, d, None, True, True) for d in designs], None, progress)

    def recheck(idx):
        return _map(_eval_args, [recheck_args(study, designs[i]) for i in idx], None)

    def probe(ds):
        return _map(_eval_args, [recheck_args(study, d) for d in ds], None)

    result = module_study_result(study, rows, recheck, True, probe)
    table = result.table

    committed = list(csv.DictReader(open(repo / TABLE, encoding="utf-8")))
    if len(committed) != len(table):
        sys.exit(f"the run has {len(table)} designs, the committed table {len(committed)}")
    bad = []
    for (_, run), row in zip(table.iterrows(), committed):
        name = f"{run.cooling}, {run.pcm}"
        if name != row["design"]:
            bad.append(f"design order: {name} against {row['design']}")
            continue
        for key, tol in TOL.items():
            a, b = num(run[key]), num(row[key])
            if (a is None) != (b is None) or (a is not None and abs(a - b) > tol):
                bad.append(f"{name}: {key} {a} in the run, {b} committed")
        for key in ("feasible", "robust"):
            if flag(run[key]) != flag(row[key]):
                bad.append(f"{name}: {key} {run[key]} in the run, {row[key]} committed")
    if bad:
        sys.exit("The run doesn't match PackTherm's committed table, so the game would disagree "
                 "with the README. Nothing written.\n  " + "\n  ".join(bad))

    picks = {k: f"{p.cooling}, {p.pcm}" for k, p in result.picks.items()}
    committed_picks = {p["pick"]: p["design"] for p in json.load(open(repo / RESULTS))["picks"]}
    if picks != committed_picks:
        sys.exit(f"picks {picks} in the run, {committed_picks} committed. Nothing written.")

    out_designs = []
    for row, r in zip(committed, rows):
        tr = r.get("trace") or {}
        s = tr.get("series", {})
        t, T, c = s.get("t_min", []), s.get("T_hot_C", []), s.get("C_rate", [])
        peak = max(x for x in T if x is not None)
        # the trace is the hottest cell's run, so it reaches the table's peak (within its rounding)
        if abs(peak - float(row["T_peak_C"])) > 0.15:
            sys.exit(f"{row['design']}: trace peaks at {peak}, the table says {row['T_peak_C']}")
        out_designs.append({
            "design": row["design"],
            "topology": row["topology"],  # none, air, bottom, ribbon
            "flow": num(row["flow_g_s_per_cell"]),
            "filler": row["filler"],  # none, RT31, RT42, RT31-EG
            "chiller": flag(row["chilled"]),
            "gap_mm": num(row["gap_mm"]),
            "feasible": flag(row["feasible"]),
            "fail": row["fail_reason"],
            "robust": flag(row["robust"]),
            "T_peak_worst_C": num(row["T_peak_worst_C"]),
            "worst_fail": row["worst_fail_reason"],
            "T_peak_C": round(float(row["T_peak_C"]), 2),
            "mass_pct": round(float(row["mass_overhead_pct"]), 2),
            "energy_pct": round(float(row["aux_energy_pct"]), 3),
            "recovery_min": None if num(row["recovery_min"]) is None else round(num(row["recovery_min"]), 1),
            "charge_left_pct": None if num(row["charge_left_pct"]) is None else round(num(row["charge_left_pct"]), 1),
            "pcm_melted_peak": num(row["pcm_peak_liquid_fraction"]),
            "t_min": t,
            "T_C": T,
            "_C_rate": c,  # for the stages, below; not written
        })

    # the trip's stages, from the current of the first design (the same for all, except where a
    # charger holds back): driving while discharging, charging while charging, then parked
    first = out_designs[[d["topology"] for d in out_designs].index("air")]  # one that charges in full
    drive_end = next(t for t, c in zip(first["t_min"], first["_C_rate"]) if c is not None and c < 0)
    charge_end = max(t for t, c in zip(first["t_min"], first["_C_rate"]) if c is not None and c < 0)
    for d in out_designs:
        del d["_C_rate"]
    data = {
        "source": "PackTherm road-trip study (docs/examples/m50_roadtrip_35c.yaml), figures from "
                  "docs/examples/module_m50_roadtrip_130kmh_35c_designs.csv",
        "packtherm_version": packtherm.__version__,
        "packtherm_commit": subprocess.run(["git", "-C", str(repo), "rev-parse", "--short", "HEAD"],
                                           capture_output=True, text=True).stdout.strip(),
        "ambient_C": float(study.requirements.T_env_C),
        "T_limit_C": float(committed[0]["T_limit_C"]),
        "recovery_limit_min": 180,
        "stages": {"drive_end_min": drive_end, "charge_end_min": charge_end},
        "picks": picks,
        "designs": out_designs,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"wrote {OUT.relative_to(HERE)}: {len(out_designs)} designs, "
          f"{sum(d['feasible'] for d in out_designs)} feasible, picks {picks}")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(Path(sys.argv[1]).resolve())

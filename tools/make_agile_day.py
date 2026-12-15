"""Extract one real day from the Agile Flex Optimiser's results for the "Beat the optimiser" game.

    python3 tools/make_agile_day.py <path to the agile-flex-optimiser repo> [YYYY-MM-DD]

Writes public/games/agile_day.json: that day's 48 half-hours from 16:00 to 16:00
(London time), each with its Agile price (London, region C), the household's use,
and what the optimiser really did (EV charging, battery charge and discharge,
battery level), plus the optimiser's and the baseline's bills for the day, as the
optimiser's own back-test recorded them (outputs/schedules.csv.gz). Level 1's
fallback night (18:00 to 07:30) is the same day's prices. Nothing is computed
here except unit conversions; the game re-prices the optimiser's plan by its
own rules and its tests check that it comes out the same.
"""

import json
import sys
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
DAY = sys.argv[2] if len(sys.argv) > 2 else "2026-09-19"


def main():
    repo = Path(sys.argv[1])
    cfg = (repo / "config.yaml").read_text()
    sc = pd.read_csv(repo / "outputs" / "schedules.csv.gz")
    sc["t"] = pd.to_datetime(sc.valid_from, utc=True).dt.tz_convert("Europe/London")
    start = pd.Timestamp(f"{DAY} 16:00", tz="Europe/London")
    day = sc[(sc.t >= start) & (sc.t < start + pd.Timedelta(days=1))]
    opt = day[day.strategy == "Optimised"].sort_values("t")
    base = day[day.strategy == "Baseline"].sort_values("t")
    if len(opt) != 48:
        raise SystemExit(f"{DAY} has {len(opt)} half-hours (a clock change?): pick another day")
    slots = [
        {
            "from": r.t.isoformat(),
            "price": round(float(r.price), 2),
            "house": round(float(r.house_kwh), 4),
            "ev": round(float(r.ev_kwh), 4),
            "charge": round(float(r.bat_charge_kwh), 4),
            "discharge": round(float(r.bat_discharge_kwh), 4),
            "soc": round(float(r.soc_kwh), 4),
        }
        for r in opt.itertuples()
    ]
    out = {
        "source": "Agile Flex Optimiser back-test (github.com/omlettehead22/Agile-Flex-Optimiser), outputs/schedules.csv.gz",
        "prices": "Agile Octopus, London (region C), p per kWh including VAT",
        "day": DAY,
        "label": pd.Timestamp(DAY).strftime("%-d to ") + (pd.Timestamp(DAY) + pd.Timedelta(days=1)).strftime("%-d %B %Y"),
        "settings": {
            "charger_kw": 7, "need_kwh": 30, "plug_in": "18:00", "unplug": "07:30",
            "battery_kwh": 10, "battery_kw": 5, "round_trip": 0.9,
            "house": "the optimiser's typical household, 2,700 kWh a year (Ofgem typical)",
        },
        "optimiser_cost_p": round(float(opt.cost_p.sum()), 2),
        "baseline_cost_p": round(float(base.cost_p.sum()), 2),
        "slots": slots,
    }
    # the settings above are the optimiser's own (config.yaml); fail loudly if they ever change
    for key in ("charger_kw: 7", "daily_need_kwh: 30", 'plug_in: "18:00"', 'plug_out: "07:30"', "capacity_kwh: 10", "power_kw: 5", "round_trip_efficiency: 0.90"):
        if key not in cfg:
            raise SystemExit(f"config.yaml no longer says {key}: update the game's settings")
    dest = ROOT / "public" / "games" / "agile_day.json"
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(json.dumps(out, indent=1) + "\n")
    print(f"wrote {dest}: optimiser {out['optimiser_cost_p'] / 100:+.2f} GBP, baseline {out['baseline_cost_p'] / 100:+.2f} GBP")


if __name__ == "__main__":
    main()

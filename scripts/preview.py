"""Build a private fictional grid. Run python -m scripts.preview --help for scenarios."""

import argparse
import shutil
from datetime import datetime, timedelta, timezone
from decimal import Decimal

from conditions.forecast import MM_PER_INCH, TIMEZONE, build_dataset
from conditions.refresh import ROOT, load_locations, write_dataset


# Daily inches, independent of the sorted order of the output file.
STORM = {
    "powder-mountain":   [6, 12, 2, 0, 0, 0, 0],
    "little-cottonwood": [3, 14, 6, 0.4, 0, 0, 0],
    "la-sal-mountains":  [0, 0.05, 6, 2, 1, 0, 0],
    "jackson-hole":      [0.2, 1, 3, 9, 4, 0, 0],
    "snowy-range":       [0, 0, 3, 6, 0.6, 0, 0],
    "steamboat":         [0, 0.2, 4, 12, 3, 0, 0],
    "berthoud-pass":     [0, 0, 0.5, 8, 6, 0, 0],
    "crested-butte":     [0, 0, 0, 2, 7, 0.8, 0],
    "wolf-creek-pass":   [0, 0, 0, 0.1, 13, 6, 0],
    "taos":              [0, 0, 0, 0, 4, 8, 2],
    "ski-santa-fe":      [0, 0, 0, 0, 2, 6.1, 0.2],
    "ski-apache":        [0, 0, 0, 0, 0, 2, 3],
}


def example_dataset(scenario, generated_at):
    today = generated_at.astimezone(TIMEZONE).date()

    def fictional_forecast(location):
        amounts = STORM[location["id"]]
        if scenario == "quiet":
            amounts = [amount / 10 if amount >= 6 else 0 for amount in amounts]
        elif scenario == "compare":
            amounts = [0, 0.05, 1, 2, 6, 12, 0]
        daily = []
        for offset, amount in enumerate(amounts):
            date = today + timedelta(days=offset)
            daily.append({
                "dt": datetime(date.year, date.month, date.day, 12, tzinfo=TIMEZONE).timestamp(),
                "snow": float(Decimal(str(amount)) * MM_PER_INCH),
            })
        return {"daily": daily}

    dataset = build_dataset(load_locations(), fictional_forecast, generated_at)
    dataset["example"] = True
    return dataset


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scenario", choices=("storm", "quiet", "compare"), default="storm")
    args = parser.parse_args()
    dataset = example_dataset(args.scenario, datetime.now(timezone.utc))
    destination = ROOT / ".local" / "preview"
    shutil.copytree(ROOT / "site", destination, dirs_exist_ok=True,
                    ignore=shutil.ignore_patterns("data"))
    write_dataset(destination / "data" / "forecast.json", dataset)
    print(f"Fictional {args.scenario} preview written to {destination}. No weather API requests made.")


if __name__ == "__main__":
    main()

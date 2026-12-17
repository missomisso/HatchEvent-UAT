#!/usr/bin/env python3
"""
export_csv.py - publish Playwright results as two CSV files the UAT Tracker can read.

  data/latest-results.csv   one row per test: its most recent automated result.
                            A partial run (e.g. suite = rfq) only updates the tests it ran.
  data/results-history.csv  one row per test per run, newest runs appended at the bottom.
  data/triage.csv           one row per test that is failing now: since when, how many runs in a
                            row, and the likely cause. Read this first each morning.

The GitHub workflow commits both files to main after every run. Excel reads them from
https://raw.githubusercontent.com/missomisso/HatchEvent-UAT/main/data/latest-results.csv

Usage:  python3 scripts/export_csv.py results/results.json
"""
import csv, os, sys
from datetime import datetime, timezone, timedelta

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from update_tracker import load  # same Pass / Fail / Known Bug / Manual classification as the run workbook

DATA = "data"
LATEST = os.path.join(DATA, "latest-results.csv")
HISTORY = os.path.join(DATA, "results-history.csv")
TRIAGE = os.path.join(DATA, "triage.csv")
TRIAGE_COLS = ["TC ID", "Suite", "Scenario", "Result", "Failing Since", "Runs In A Row", "Likely Cause", "Error"]
RED = ("Fail", "Fixed? Re-test")
COLS = ["TC ID", "Suite", "Scenario", "Result", "Run Date", "Run Number", "Depth", "Linked Bugs", "Error"]
SGT = timezone(timedelta(hours=8))
# Tests that were removed from the suite. Their old rows are dropped from latest-results.csv so the
# tracker stops showing them (history keeps them). NEW-01..NEW-11: retired 9 Dec 2026, not bugs (Laurent).
RETIRED_PREFIXES = ("NEW-", "REG-")


def first_line(text, limit=200):
    line = (text or "").strip().splitlines()[0] if (text or "").strip() else ""
    return line[:limit]


def read(path):
    if not os.path.exists(path):
        return []
    with open(path, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def likely_cause(row):
    err = row.get("Error", "")
    if row["Result"] == "Fixed? Re-test":
        return "Bug looks fixed: re-test by hand and close it in the Bug Log"
    if err.startswith("[Not logged in"):
        return "Login problem: test account or session (setup, not a product bug)"
    if err.startswith("[Element not found"):
        return "Wording or layout change: look at the screen, usually the test needs updating"
    return "Check the screenshot; if the product is wrong, log it in the Bug Log"


def triage(latest, history):
    """Failing tests with the date their current red streak started and its length in runs."""
    by_tc = {}
    for r in history:                       # history is in run order, oldest first
        by_tc.setdefault(r["TC ID"], []).append(r)
    out = []
    for tc, row in latest.items():
        if row["Result"] not in RED:
            continue
        streak = []
        for h in reversed(by_tc.get(tc, [])):
            if h["Result"] in RED: streak.append(h)
            elif h["Result"] in ("Skipped", "Manual"): continue   # not run that night: does not break the streak
            else: break
        since = streak[-1]["Run Date"] if streak else row["Run Date"]
        out.append({"TC ID": tc, "Suite": row["Suite"], "Scenario": row["Scenario"], "Result": row["Result"],
                    "Failing Since": since, "Runs In A Row": len(streak) or 1, "Likely Cause": likely_cause(row),
                    "Error": row["Error"]})
    return sorted(out, key=lambda r: (-int(r["Runs In A Row"]), r["TC ID"]))


def write(path, rows, cols=COLS):
    with open(path, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=cols)
        w.writeheader()
        w.writerows(rows)


def main():
    src = next((a for a in sys.argv[1:] if not a.startswith("--")), "results/results.json")
    if not os.path.exists(src):
        print(f"::warning::{src} not found - nothing exported"); return
    os.makedirs(DATA, exist_ok=True)

    run_no = os.environ.get("GITHUB_RUN_NUMBER", "local")
    run_date = datetime.now(SGT).strftime("%Y-%m-%d")
    new = [{"TC ID": r["tc"], "Suite": r["journey"], "Scenario": r["scenario"], "Result": r["result"],
            "Run Date": run_date, "Run Number": run_no, "Depth": r["depth"] or "",
            "Linked Bugs": r["bugs"] or "", "Error": first_line(r["error"])} for r in load(src)]

    # latest: replace the tests this run covered, keep the rest
    latest = {r["TC ID"]: r for r in read(LATEST)}
    latest.update({r["TC ID"]: r for r in new})
    latest = {k: v for k, v in latest.items() if not k.startswith(RETIRED_PREFIXES)}
    write(LATEST, sorted(latest.values(), key=lambda r: r["TC ID"]))

    # history: drop any earlier copy of this run (re-runs), then append
    history = [r for r in read(HISTORY) if r["Run Number"] != run_no] + new
    write(HISTORY, history)
    red = triage(latest, history)
    write(TRIAGE, red, TRIAGE_COLS)
    print(f"Exported {len(new)} results from run #{run_no}: {LATEST} ({len(latest)} tests), {HISTORY} ({len(history)} rows), {TRIAGE} ({len(red)} failing)")


if __name__ == "__main__":
    main()

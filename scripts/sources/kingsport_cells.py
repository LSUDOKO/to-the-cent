#!/usr/bin/env -S uv run --script
# /// script
# dependencies = ["openpyxl==3.1.5"]
# ///
"""The formulas inside the utility's calculator for Industrial Power, Secondary.

No agent ever sees these. They let a reader compare the investigator's explanation with what the
spreadsheet really does.

Run:  uv run scripts/sources/kingsport_cells.py calculator.xlsm
"""
import hashlib, json, pathlib, sys

import openpyxl

SHA256 = "37d5a17e306a49f817c626d37966cce435248a2ecd12c48bf426f7dfe32300db"
CELLS = {
    "billing_demand": ("D28", "Billing demand. E16 is the on-peak demand, rounded. B17 is contract capacity and B18 the highest previous demand"),
    "demand_charge": ("G28", "Price per kW of billing demand"),
    "excess_reactive_demand": ("D30", "Reactive demand billed. D16, D17 and D18 are on-peak, off-peak and reactive demand"),
    "trp_ms": ("D38", "Demand used for the storm rider. D16 is the on-peak demand as metered"),
}

path = pathlib.Path(sys.argv[1])
if hashlib.sha256(path.read_bytes()).hexdigest() != SHA256:
    sys.exit("This is not the calculator the project was built on")
sheet = openpyxl.load_workbook(path)["IP Sec"]
cells = [{"step": step, "cell": ref, "holds": str(sheet[ref].value), "meaning": meaning} for step, (ref, meaning) in CELLS.items()]
out = pathlib.Path(__file__).resolve().parents[2] / "data" / "kingsport" / "ip-secondary-cells.json"
out.write_text(json.dumps({"schedule": "ip-secondary", "sheet": "IP Sec", "cells": cells}, indent=1) + "\n")
print(out.read_text())

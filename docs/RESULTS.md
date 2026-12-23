# Benchmark results

Made by `bun scripts/benchmark.ts` from the recorded model answers in `data/recordings`. The plan is in [BENCHMARK.md](BENCHMARK.md). It was written before these runs.

## Test 1: price held-out bills to the cent

Whole-number demand:

| Approach | Right | Wrong | No answer |
| --- | --- | --- | --- |
| Claude alone (claude-opus-5-6) | 144 | 36 | 0 |
| Codex alone (gpt-6.3-astra) | 144 | 36 | 0 |
| To The Cent | 120 | 0 | 60 |

Fractional demand:

| Approach | Right | Wrong | No answer |
| --- | --- | --- | --- |
| Claude alone (claude-opus-5-6) | 37 | 23 | 0 |
| Codex alone (gpt-6.3-astra) | 37 | 23 | 0 |
| To The Cent | 40 | 0 | 20 |

## Test 2: find the wrong bills

The mistakes in these bills were planted by this project. All twelve schedules:

| Approach | Wrong bills caught | With the right amount | Right bills accused | No answer |
| --- | --- | --- | --- | --- |
| Claude alone (claude-opus-5-6) | 120 of 120 | 89 | 28 of 120 | 0 |
| Codex alone (gpt-6.3-astra) | 120 of 120 | 89 | 28 of 120 | 0 |
| To The Cent | 80 of 120 | 80 | 0 of 120 | 80 |

Only the 8 schedules that To The Cent proved:

| Approach | Wrong bills caught | With the right amount | Right bills accused | No answer |
| --- | --- | --- | --- | --- |
| Claude alone (claude-opus-5-6) | 80 of 80 | 76 | 4 of 80 | 0 |
| Codex alone (gpt-6.3-astra) | 80 of 80 | 76 | 4 of 80 | 0 |
| To The Cent | 80 of 80 | 80 | 0 of 80 | 0 |

Read the two tables together. On the other schedules the calculator disagrees with both readings, so a right bill there is only right according to the calculator. To The Cent gives no answer on them.

## What happened on each schedule

| Schedule | Outcome |
| --- | --- |
| Small General Service (S.G.S.) | Proven. Rulings needed: 0 |
| Medium General Service (M.G.S.), Secondary voltage | Proven. Rulings needed: 0. Found an unstated rule: `kw` is rounded nearest |
| Medium General Service (M.G.S.), Primary voltage | Proven. Rulings needed: 0. Found an unstated rule: `kw` is rounded nearest |
| General Service Time-of-Day (G.S.-T.O.D.) | Proven. Rulings needed: 0 |
| Large General Service (L.G.S.), Secondary voltage | Proven. Rulings needed: 0 |
| Large General Service (L.G.S.), Primary voltage | Proven. Rulings needed: 0 |
| Large General Service (L.G.S.), Subtransmission/Transmission voltage | Proven. Rulings needed: 0 |
| Industrial Power (I.P.), Secondary voltage | Disputed. Steps where the calculator disagrees with both readings: 4 |
| Industrial Power (I.P.), Primary voltage | Disputed. Steps where the calculator disagrees with both readings: 2 |
| Industrial Power (I.P.), Subtransmission/Transmission voltage | Disputed. Steps where the calculator disagrees with both readings: 2 |
| Electric Heating General (E.H.G.) | Disputed. Steps where the calculator disagrees with both readings: 2 |
| Church Service (C.S.) | Proven. Rulings needed: 0 |

## Where the calculator disagrees with both readings

The right-hand column reproduces every calibration answer of the calculator. It does not show which side is correct: the calculator may depart from the price book, or both readers may have misread it.

### Industrial Power (I.P.), Secondary voltage

| Step | Both readings | Calculator behaves like |
| --- | --- | --- |
| Monthly billing demand (kW) | `max(on_peak_kw, max(0.60 * max(contract_demand, prior_peak_demand), 3000))` | `round(max(on_peak_kw, 0.60 * max(contract_demand, prior_peak_demand)), 0)` |
| Excess lagging reactive demand (kVAR) | `max(0, kvar - 0.50 * kw)` | `round(kvar - 0.50 * kw, 0)` |
| Monthly demand charge | `7.24 * billing_demand` | `7.25 * billing_demand` |
| Targeted Reliability Plan and Major Storm Rider | `2.60 * billing_demand` | `2.60 * on_peak_kw` |

### Industrial Power (I.P.), Primary voltage

| Step | Both readings | Calculator behaves like |
| --- | --- | --- |
| Monthly billing demand (kW) | `max(3000, max(on_peak_kw, 0.60 * max(contract_demand, prior_peak_demand)))` | `round(max(on_peak_kw, 0.60 * max(contract_demand, prior_peak_demand)), 0)` |
| Excess lagging reactive demand (kVAR) | `max(0, kvar - 0.50 * kw)` | `max(0, kvar - 0.50 * round(kw, 0))` |

### Industrial Power (I.P.), Subtransmission/Transmission voltage

| Step | Both readings | Calculator behaves like |
| --- | --- | --- |
| Monthly billing demand (kW) | `max(3000, max(on_peak_kw, 0.60 * max(contract_demand, prior_peak_demand)))` | `round(max(on_peak_kw, 0.60 * max(contract_demand, prior_peak_demand)), 0)` |
| Excess lagging reactive demand (kVAR) | `max(0, kvar - 0.50 * kw)` | `round(max(0, kvar - 0.50 * kw), 0)` |

### Electric Heating General (E.H.G.)

| Step | Both readings | Calculator behaves like |
| --- | --- | --- |
| Targeted Reliability Plan and Major Storm Rider | `3.41 * excess_demand` | `3.41 * billing_demand` |
| Minimum monthly base charge | `minimum_bill` | `0` |

## Cost

60 model calls and 22.3 minutes of model time for 12 schedules. Reading happens once for each price book. Checking a bill afterwards uses no model.

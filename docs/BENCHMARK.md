# Benchmark plan

This plan was written before the final runs. The results go in `docs/RESULTS.md`.

## Question

Does a reading that passed the proof gate judge bills better than one model reading the same pages once?

## Data

The Kingsport Power tariff of November 2026 and the utility's own bill calculator. There are 12 schedules with 40 bills each. Half of the bills are for calibration. The other half are held out. No agent and no gate sees them.

The agents wrote none of the answers. The project chose the inputs of the bills, so the bills are examples and not real customers.

## Test 1: price the held-out bills

- **Single model.** The first answer of each reader, before any check. If its formulas do not run, all of its bills count as wrong.
- **To The Cent.** The program that passed the gate. A schedule that did not pass counts as "no answer", not as right or wrong.

Both get the same pages, the same facts about the account, and the same inputs. Report right, wrong and no answer. Report bills with whole-number demand apart from bills with fractional demand, because no reader can know a rounding rule that the price book leaves out.

## Test 2: find wrong bills

Take each held-out bill. Leave half of them as they are. Put one mistake in each of the others:

1. The bill is worked out on a neighbouring rate schedule.
2. The energy is counted twice.
3. The highest demand of the past year is used as this month's demand.
4. The largest rider is charged twice.
5. Two neighbouring digits of the total are swapped.

The utility's calculator gives the wrong amount for the first three. The fourth adds one of the calculator's own lines. If a mistake does not change a bill, the next mistake in the list is used.

These mistakes are planted, and the results must say so. The first copies a mistake that cities have reported in public. The other four are plausible, and we have no source for them. Bills are chosen by position, so nothing is random.

For each approach, count the wrong bills it caught, the right bills it accused, and the bills it gave no answer on. For each wrong bill it caught, also check whether it claims the right amount. A bill counts as wrong when it differs from the calculator by more than one cent.

## What would change our mind

- If single models price the held-out bills as well as the gated program, the gate adds cost and no accuracy. We will say so.
- If the gate rejects most schedules, the approach is too strict to be useful. We will report the share.

## Limits known now

- One utility, one month and one country.
- One run for each schedule. Model answers vary, so small differences mean little.
- Where the calculator disagrees with both readings, the calculator is still the answer key in both tests. Either side may be the wrong one.

## Changed after the plan

The plan was committed before the final runs. These parts changed later, and the git history shows each edit:

- **While the final runs were going.** Mistake 2 was narrowed from "energy or demand" to energy. Bills are chosen by position instead of by a fixed seed. If a mistake does not change a bill, the next one in the list is used. No score had been worked out yet.
- **After seeing the scores.** The table for only the proven schedules was added. It makes the lead over a single model look smaller, from 28 accusations to 4.

Earlier trial runs on the same schedules led to fixes in the program, such as adding riders after the minimum bill and naming on-peak demand apart from the highest demand. The held-out bills were scored in those trials too, so they are unseen by the agents but not by us.

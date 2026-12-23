# Build plan

Written before the build. What changed since then is at the end.

## Goal

An energy manager at a city or public agency pays thousands of electricity bills and cannot check them against the utility's price book. To The Cent reads the price book, proves its reading against outside answers, finds the bills that do not fit, and follows each refund until the credit arrives.

The one number to prove: **billing errors caught, and false alarms raised, compared with a single model given the same pages and the same bills.**

## The rule everything rests on

No advice before proof. A reading of the price book is a small program. It may be used on a customer's bills only after it reproduces outside answers to the cent. In code this is a type: functions that judge bills accept a `ProvenProgram`, and only the proof gate can make one.

## Agents

| Agent                  | Job                                                                                      | What checks it                                               |
| ---------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Reader A, Reader B     | Turn price book pages into a billing program. Different vendors, neither sees the other. | Every quoted clause must exist on the cited page             |
| Splitter (code)        | Find the smallest bill on which the two programs disagree                                | Both programs are run on that bill                           |
| Arbiter (third vendor) | Reread the clause for that one bill and rule, or ask a person                            | Its ruling is replayed through the proof gate                |
| Investigator           | Use tools to explain one bill that does not fit                                          | Its explanation must reproduce the billed amount to the cent |
| Claims writer          | Draft the refund letter                                                                  | Every number must exist in the evidence                      |
| Person                 | Approve, edit or reject                                                                  | Nothing leaves without this step                             |

## Weaknesses found before building, and the answer to each

These came from an AI jury reading of the idea and from prior research.

| Weakness                                                    | Answer                                                                                                                      |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Past bills may contain the very errors we look for          | Calibrate on the utility's own calculator first. Past bills are audited, not trusted.                                       |
| Both readers can share one misreading                       | Outside answers catch it. A mismatch across a whole class means "suspect the reading or the price list", not "overcharged". |
| "Billing program" was undefined                             | A closed expression language with exact decimals. It has no loops, no I/O and no code execution.                            |
| A failed vendor replaced by its rival destroys independence | A reading records its vendor. The gate rejects two readings from the same vendor.                                           |
| Hostile text inside a price book or bill                    | Document text is data. Models can only return typed values, and numbers must come from cited text.                          |
| Customer data sent to model vendors                         | Account and meter identifiers are replaced before any call.                                                                 |
| No way for a judge to try it                                | A demo path with recorded model answers, labelled as recorded, and live arithmetic.                                         |

## Data

| Source                                               | Use                                     | Written by us?       |
| ---------------------------------------------------- | --------------------------------------- | -------------------- |
| Kingsport Power tariff book, 98 pages, November 2026 | What the readers read                   | No                   |
| Kingsport Power's own bill calculator (spreadsheet)  | Outside answer key                      | No                   |
| NYC Housing Authority electricity bills              | Real bills at scale                     | No                   |
| New York Power Authority published supply prices     | Price list for those bills              | No                   |
| Bills with planted errors                            | Detection benchmark with a known answer | Yes, and labelled so |

## Delivery, one pull request each

1. `chore: scaffold` toolchain, CI, this plan
2. `feat(tariff)`: billing language, exact evaluator, citation check
3. `feat(oracle)`: price book pages and the utility calculator as an answer key
4. `feat(models)`: Codex, Claude and Gemini transports with record and replay
5. `feat(readers)`: two independent readings
6. `feat(split)`: smallest splitting bill
7. `feat(proof)`: arbiter, repair loop and the proof gate
8. `feat(replay)`: real New York bills, class-wide versus single-bill mismatches
9. `feat(cases)`: durable case flow that survives a crash
10. `feat(investigate)`: investigator, claims writer, number check
11. `feat(web)`: the working app and approval screen
12. `feat(bench)`: benchmark against a single model
13. `feat(mcp)`: the same tools over MCP
14. `docs`: claim-to-code table, architecture, limits, third-party credits

Runtime, package manager and test runner: Bun. Each pull request must pass type checks, lint and tests before it is merged.

## Fit with the rubric

| Criterion                                  | What a judge can open                                                                      |
| ------------------------------------------ | ------------------------------------------------------------------------------------------ |
| Technical Architecture & Engineering Depth | Typed proof gate, crash and retry tests, vendor failover that keeps independence           |
| Innovation & Originality                   | Agents that must earn permission to advise; disagreement turned into one tiny example bill |
| Real-World Utility & Scalability           | Real price book, real bills, cost per thousand bills, privacy and approval controls        |
| Execution & Demo Clarity                   | One case followed from price book to closed credit, with no account needed                 |

## What changed during the build

- **A third outcome.** The plan had "proven" and "ask a person". Four of the twelve schedules turned out to have a calculator that disagrees with both readings. They end as `disputed`, with changes that code has tested against every calibration answer.
- **The investigator has no tools of its own.** It proposes one change and code runs it. That gives the same evidence with less to attack.
- **The New York bills cannot lead to a claim.** New York publishes no calculator, so nothing there is proven. Those bills use a separate result type.
- **The MCP server was not built.** The website and the scripts cover the same steps.

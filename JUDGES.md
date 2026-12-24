# For judges

Each claim, and where to check it. No account or key is needed. The live site is [to-the-cent.adoranto737.workers.dev](https://to-the-cent.adoranto737.workers.dev). The [video](https://youtu.be/D2EtQkXPSs8) takes 2 minutes 31 seconds. For the commands, start with `bun install`.

## Three minutes on the site

1. Open the first page. A bill of $1,579.23 is checked, and the price book gives $590.98.
2. Press **Find out why**. The case names the wrong rate schedule and shows a letter.
3. Go back and press **Try a harder one**, then **Find out why**. The service charge was taken from the wrong column of page 50. Code tries several hundred single mistakes and finds it.
4. In either case, enter any name and press **Approve letter**. Record the difference as a credit. The case closes.
5. Open **Price books**, then **Electric Heating General**. The two readings gave $76.61 and $76.71 for a bill of 1 kWh, because one had missed a rider. Gemini settled it. This is the only schedule where the first drafts split in the final runs.
6. Open **Industrial Power, Secondary voltage**. The proof stopped there. Compare the agent's explanation with the calculator's own cells.

## Claims

| Claim                                                                                         | Check it                                                                                                                    |
| --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| No bill is judged without a proof                                                             | `prove` in `src/proof/prove.ts` is the only code that makes a new `ProvenProgram`. `src/cases/flow.ts` accepts nothing else |
| 8 of 12 schedules proven, each with 20 of 20 unseen bills right                               | `bun test src/agents/recorded-proofs.test.ts`                                                                               |
| 0 of the 80 right bills it judged were accused, against 4 of the same 80 for one model alone  | `bun scripts/benchmark.ts`, then `docs/RESULTS.md`                                                                          |
| It refused to judge 80 of 240 bills, 40 of them wrong                                         | The same file. The count is in the table                                                                                    |
| The agent explained a calculator it could not see                                             | `bun scripts/prove.ts --schedule ip-secondary --replay`, then `data/kingsport/ip-secondary-cells.json`                      |
| The outside answers are the utility's, not ours                                               | `scripts/sources/kingsport_answers.py` runs the utility's spreadsheet and checks its SHA-256                                |
| 128,367 real charges, 86.4% match to the cent                                                 | `bun scripts/new-york.ts`                                                                                                   |
| Codex, Claude and Gemini did the work live                                                    | `data/recordings` has the model, time and token count of each answer                                                        |
| A changed prompt cannot reuse an old answer                                                   | `recordingKey` in `src/models/recording.ts`                                                                                 |
| The live API refuses to start with a damaged proof                                            | `src/api/api.test.ts`, "refuses a program that no longer gives the utility's answers"                                       |
| Case history cannot be changed or deleted by the website                                      | `migrations/0002_website_role.sql`                                                                                          |
| A crash or a double click cannot repeat a step                                                | `src/cases/flow.test.ts`, "crashes and conflicts"                                                                           |
| Code finds one wrong price or quantity, and explains 18 of 16,000 made-up amounts by accident | `bun test src/cases/explain.test.ts`                                                                                        |
| A forged, expired or borrowed sign-in cannot approve a letter                                 | `src/api/api.test.ts`, "refuses a proof that is forged"                                                                     |
| A model never sees the account number                                                         | `src/cases/flow.test.ts`, "keeps the account number away from every model"                                                  |
| A letter cannot contain an invented number                                                    | `src/cases/flow.test.ts`, "rejects an invented number"                                                                      |

## What did not work

- An early arbiter prompt contained a hint. We removed it and repeated every proof. The correction is on pull request 7.
- An agent used to look for the cause of a wrong bill. We gave Codex 4 amounts that come from no mistake at all, and it "explained" 3 of them, for example with `max(kw + 3.54 - 3.54 / 6, 6)`. Every number in that formula is in the price book, and the total is right to the cent. So the agent lost this job, and code now tries every single replacement instead.
- The first drafts disagreed on one schedule of twelve. On the other eleven, the outside answers did the work and the arbiter for split readings was not needed.
- The explanation for Industrial Power, Primary voltage fits all 20 calibration bills but predicts 18 of 20 unseen ones.
- On Electric Heating both readers may have misread the storm rider. The price book is not clear, so the site does not say who is right.
- 13,528 New York charges are not explained.

## Against the criteria

| Criterion                                    | Where to look                                                                                                               |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Technical architecture and engineering depth | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), with a test named for each failure                                            |
| Innovation and originality                   | Agents must pass an outside exam before they may advise. A disagreement becomes one tiny bill that a third agent can settle |
| Real-world utility and scalability           | A real price book, real bills, and a case that stays open until the money is back. Checking a bill uses no model            |
| Execution and demo clarity                   | The three minutes above                                                                                                     |

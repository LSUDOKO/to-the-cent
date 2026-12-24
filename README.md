<p align="center">
  <img src="docs/brand/icon.png" alt="To The Cent logo: a glass decimal point and two glass digit places, the last one lit" width="128">
</p>

<h1 align="center">To The Cent</h1>

<p align="center">
  <b>AI agents that check electricity bills against the utility's own price book.</b><br>
  They may not judge one bill until they reproduce the utility's own answers to the cent.
</p>

<p align="center">
  <img alt="Live on Cloudflare Workers" src="https://img.shields.io/badge/live-Cloudflare%20Workers-ffd23f?style=for-the-badge&labelColor=000000">
  <img alt="Right bills accused: 0 of 80" src="https://img.shields.io/badge/right%20bills%20accused-0%20of%2080-58c892?style=for-the-badge&labelColor=000000">
  <img alt="86 tests passing" src="https://img.shields.io/badge/tests-86%20passing-58c892?style=for-the-badge&labelColor=000000">
  <img alt="Codex, Claude and Gemini" src="https://img.shields.io/badge/agents-Codex%20%2B%20Claude%20%2B%20Gemini-ffdb7d?style=for-the-badge&labelColor=000000">
  <img alt="Licence Apache 2.0" src="https://img.shields.io/badge/licence-Apache%202.0-aaaca6?style=for-the-badge&labelColor=000000">
</p>

<p align="center">
  <a href="https://to-the-cent.adoranto737.workers.dev"><b>Open the live site</b></a> ·
  <a href="https://youtu.be/D2EtQkXPSs8"><b>Watch the video (2:31)</b></a> ·
  <a href="JUDGES.md"><b>For judges: three minutes</b></a> ·
  <a href="docs/ARCHITECTURE.md">Architecture</a> ·
  <a href="docs/RESULTS.md">All results</a> ·
  <a href="docs/BENCHMARK.md">Test plan</a> ·
  <a href="docs/DEPLOY.md">Deploy your own</a>
</p>

<p align="center">
  <img src="docs/brand/banner.png" alt="To The Cent: AI agents that check electricity bills. They may not judge one until they reproduce the utility's own answers to the cent." width="100%">
</p>

<p align="center">
  <a href="https://youtu.be/D2EtQkXPSs8"><img src="docs/images/video.jpg" alt="Watch the To The Cent video on YouTube: one bill from the first check to the credit, the exam the agents must pass, and the results. 2 minutes 31 seconds." width="100%"></a>
</p>

## In one minute

**The problem.** In Banning, California, a rate code was applied wrongly for two years. The city's Public Works Department was [overcharged $1,276,936](https://banningca.gov/DocumentCenter/View/6536/Attachment-1---Internal-Audit-of-City-of-Banning-Electric-Utility-FINAL-93019). In Churchville, New York, auditors found that [all 157 bills they reviewed](https://www.osc.ny.gov/files/local-government/audits/2026/pdf/churchville-village-2026-5.pdf) used the wrong season's price.

The person who pays such bills has a price book of about a hundred pages and no way to work out what a bill should be. One AI model can read the book. It can also be wrong, and then it sends the customer into a dispute with a false number.

**What To The Cent does.** It makes the agents pass an exam first. Two agents from two companies read the same pages without seeing each other's work. Code compares their readings with 20 answers from the utility's own bill calculator. A reading that misses one of them may not judge a bill. When a proven reading finds a wrong bill, code finds the cause, an agent writes the letter, a person approves it, and the case stays open until the credit arrives.

| Claim                                           | Measured result                                                                                     | Check it                                                             |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| The exam makes answers safer                    | **0 of 80** right bills accused. One model alone accused **4 of the same 80**                       | [Results](docs/RESULTS.md)                                           |
| It still finds the wrong bills                  | 80 of 80 caught, all 80 with the right amount. One model alone: 80 caught, 76 with the right amount | [Results](docs/RESULTS.md)                                           |
| It says so when it cannot prove a price         | 4 of 12 rate schedules refused. That costs 80 answers, 40 of them on wrong bills                    | [What it refused](#what-it-refused-and-why)                          |
| An agent can explain a calculator it cannot see | Its explanation predicts 20 of 20 unseen answers, and the spreadsheet's own cells agree             | [Cells](data/kingsport/ip-secondary-cells.json)                      |
| It works on real charges                        | 128,367 charges from New York City, 86.4% match the published price to the cent                     | [Real bills](https://to-the-cent.adoranto737.workers.dev/real-bills) |
| Checking is cheap                               | 100,000 bills in 1.3 seconds on one laptop, with no model call                                      | [Architecture](docs/ARCHITECTURE.md#scale-and-cost)                  |

## See it working

These are recordings of the live site. The letters for the example bills were written earlier by Claude and are replayed, and code checks every number in them again each time. The bill is an example, and its amount comes from the utility's calculator, set to the wrong rate schedule on purpose.

### From a wrong bill to the credit

<img src="docs/images/case.gif" alt="A bill of $1,579.23 is checked against $590.98. The case names the wrong rate schedule and shows a letter. Dana Reyes approves it, records a credit of $988.25, and the case closes." width="100%">

The bill says **$1,579.23** and the price book gives **$590.98**. Code finds that another rate schedule gives exactly the billed amount. The letter is written, a person approves it by name, and the case closes when the $988.25 is credited.

### A cause that no list of common mistakes contains

<img src="docs/images/harder.gif" alt="A bill that is $147.00 too high. Code tries hundreds of single mistakes and finds a service charge from the wrong column of page 50." width="100%">

This bill is **$147.00** too high. Code replaces every number in the formulas with every other number that the price book prints, one at a time. One replacement gives the billed amount to the cent: the service charge was read from the next column of page 50, $216.28 instead of $69.28.

### A schedule it refuses to judge

<img src="docs/images/refused.gif" alt="The page for Industrial Power, Secondary voltage. Both readings disagree with the utility's calculator, an agent's explanation is shown, and the calculator's own cells confirm it." width="100%">

On Industrial Power, both agents agree with each other and disagree with the utility's calculator. An agent worked out why from the answers alone: the calculator uses $7.25 where the price book says $7.24, and it leaves out a minimum of 3,000 kW. The spreadsheet's cells, which no agent saw, say the same.

## How it works

<table>
<tr>
<td width="33%"><img src="public/media/read.webp" alt="Generated picture: two glass sheets each cast a beam onto the same page of a book"><br><b>1. Read apart</b><br>Codex and Claude each turn the price book into a small billing program. Code checks that every quote is on the page named and that every number comes from a quote.</td>
<td width="33%"><img src="public/media/prove.webp" alt="Generated picture: an open glass gate with a row of lit lamps"><br><b>2. Pass the gate</b><br>Code looks for a bill the two disagree on and shrinks it to the smallest one. Gemini settles it. Then the program must give 20 of 20 outside answers.</td>
<td width="33%"><img src="public/media/approve.webp" alt="Generated picture: a sheet of paper and a fountain pen on a glass desk"><br><b>3. Act with a person</b><br>Code finds the cause and rejects any number in the letter that is not in the evidence. A named person approves. Nothing is sent by the site.</td>
</tr>
</table>

```mermaid
flowchart TD
  P[Price book pages] --> A[Codex reads]
  P --> B[Claude reads]
  A --> C[Code checks every quote]
  B --> C
  C --> D{Same total on every tested bill?}
  D -- no --> E[Gemini rules on the smallest bill that differs]
  E --> C
  D -- yes --> G{All 20 outside answers to the cent?}
  G -- yes --> H[Proven program]
  G -- no --> I[Refused, with an explanation tested by code]
  H --> K[Check a bill]
  K --> L[Code finds the cause]
  L --> M[Agent writes, code checks every number]
  M --> N[A person approves]
  N --> O[Open until the credit arrives]
```

In words: agents do what code cannot, which is reading, settling a disagreement and writing. Code does all arithmetic and every check. A person makes the decision.

## Results

Twelve rate schedules from one real price book, the Kingsport Power tariff of November 2026. The 240 test bills were never shown to an agent. Half of them carry one mistake that we planted. The [test plan](docs/BENCHMARK.md) was written before the runs.

<img src="docs/images/tally.png" alt="80 right bills, judged three ways. Claude alone accused 4, Codex alone accused 4, To The Cent accused 0. Each accused bill is a lit square." width="100%">

Each square is a right bill. A lit square is a customer sent to argue about nothing.

### The 8 schedules that To The Cent proved

| Approach                         | Wrong bills caught | With the right amount | Right bills accused | No answer |
| -------------------------------- | ------------------ | --------------------- | ------------------- | --------- |
| Claude alone (`claude-opus-5-6`) | 80 of 80           | 76                    | 4 of 80             | 0         |
| Codex alone (`gpt-6.3-astra`)    | 80 of 80           | 76                    | 4 of 80             | 0         |
| **To The Cent**                  | 80 of 80           | **80**                | **0 of 80**         | 0         |

### All 12 schedules

| Approach        | Wrong bills caught | With the right amount | Right bills accused | No answer |
| --------------- | ------------------ | --------------------- | ------------------- | --------- |
| Claude alone    | 120 of 120         | 89                    | 28 of 120           | 0         |
| Codex alone     | 120 of 120         | 89                    | 28 of 120           | 0         |
| **To The Cent** | 80 of 120          | 80                    | **0 of 120**        | **80**    |

Read the two tables together. To The Cent buys its zero with silence: it gave no answer on 80 bills, and 40 of them were wrong. On those four schedules a "right" bill is right only according to the utility's calculator, which is itself in question.

**Why two agents are not enough.** On Medium General Service both models agreed with each other, and both got 4 of 20 unseen bills wrong. They had no way to know that the calculator rounds demand to a whole number, because the price book does not say so. A vote would have passed them. The outside answers did not.

### What it refused, and why

| Schedule                          | What the calculator does differently                             | Explanation predicts        |
| --------------------------------- | ---------------------------------------------------------------- | --------------------------- |
| Industrial Power, Secondary       | $7.25 instead of $7.24, no 3,000 kW minimum, and two other steps | 20 of 20 unseen             |
| Industrial Power, Primary         | No 3,000 kW minimum, and rounding                                | **18 of 20 unseen, a miss** |
| Industrial Power, Subtransmission | No 3,000 kW minimum, and rounding                                | 20 of 20 unseen             |
| Electric Heating General          | A different base for the storm rider, no minimum charge          | 20 of 20 unseen             |

We do not know who is right. The calculator may depart from the price book, or both readers may have misread it. Only the utility can say.

### Real charges from New York City

The checker ran on 128,367 supply charges of the city's public housing. 110,884 of them, 86.4%, match the published price to the cent. It also found two groups of about 2,000 bills that all agree on a price that differs from the published one. A simple checker would report thousands of overcharges. This one suspects a typing error in the price list. The state has not confirmed that, and 13,528 charges are not explained.

## The hard parts

| Problem                                                      | How it is solved                                                                                                                 | Test                                                          |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Two agents can share one mistake                             | Agreement is not proof. The program must also give answers that no agent produced                                                | [`prove-schedule.test.ts`](src/agents/prove-schedule.test.ts) |
| A disagreement about a whole price book is too big to settle | `findSplit` tries up to 60,000 bills and shrinks the difference to the smallest bill that shows it                               | [`split.test.ts`](src/proof/split.test.ts)                    |
| An agent can "explain" any total                             | We gave Codex 4 amounts that come from no mistake. It explained 3. It lost that job, and code now tries every single replacement | [`explain.test.ts`](src/cases/explain.test.ts)                |
| Code can also explain by accident                            | Measured: 18 of 16,000 made-up amounts                                                                                           | [`explain.test.ts`](src/cases/explain.test.ts)                |
| A letter can contain an invented number                      | Every number must be in the evidence. Rejected once with the reason, then code writes the letter                                 | [`flow.test.ts`](src/cases/flow.test.ts)                      |
| A stored proof can be damaged                                | The API runs every published proof again when it starts, and refuses to start if one answer is wrong                             | [`api.test.ts`](src/api/api.test.ts)                          |
| A price rule can be missing from the book                    | A rounding rule is accepted only when exactly one rule fits every outside answer                                                 | [`prove.test.ts`](src/proof/prove.test.ts)                    |
| Calling an unproven reading by mistake                       | `ProvenProgram` is a type that only `prove` can make. Using anything else does not compile                                       | [`prove.ts`](src/proof/prove.ts)                              |

## When something fails

| Failure                                           | What happens                                                                                            |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| A model hangs or returns the wrong shape          | It is stopped after 90 seconds or told what was wrong, then asked again, up to a limit                  |
| A vendor is down                                  | The third vendor reads instead. If nobody independent is left to settle a disagreement, the proof stops |
| No single mistake gives the billed amount         | The case says how many were tried. No letter is written                                                 |
| The live letter model is unavailable              | Code writes the letter from the facts, and the case says so                                             |
| The server stops in the middle of a case          | Finished steps are read from the log, and the next step runs                                            |
| Someone clicks twice, or two workers run one case | The log accepts each step number once                                                                   |
| Someone changes the case history                  | Postgres refuses. The website's role may only add and read                                              |

The full table, with a test for each row, is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#when-something-fails).

## For judges

No account or key is needed.

1. Open the [live site](https://to-the-cent.adoranto737.workers.dev) and press **Find out why**.
2. Approve the letter with any name, then record the credit.
3. Go back and try the harder example.
4. Open **Price books**, then **Industrial Power, Secondary voltage**, to see a refusal.

[JUDGES.md](JUDGES.md) maps every claim to a file or a command, and lists what did not work.

| Criterion                                    | Weight | Evidence                                                                                                                                                                                |
| -------------------------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Technical architecture and engineering depth | 35%    | A gate enforced by the type system, a search for the smallest disagreement, an append-only case log, 86 tests, and a [test for each failure](docs/ARCHITECTURE.md#when-something-fails) |
| Innovation and originality                   | 25%    | Agents must pass an outside exam before they may advise, and the exam's answers come from the other side of the dispute                                                                 |
| Real-world utility and scalability           | 25%    | A real price book, 128,367 real charges, a letter a person can send, and no model cost for each bill                                                                                    |
| Execution and demo clarity                   | 15%    | A live site without an account, the recordings above, and results that include the misses                                                                                               |

## Run it

You need [Bun](https://bun.sh) 1.4.4. No account or API key is needed.

```sh
bun install
bun run build && bun run start   # http://localhost:8787
```

The build runs every proof again from recorded agent answers. This starts the same pages and the same API code as the live site.

| Command                                                 | What it does                                                 | Needs a model login                         |
| ------------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------- |
| `bun run check`                                         | Types, lint and tests, including all twelve proofs           | No                                          |
| `bun scripts/benchmark.ts`                              | Rebuilds the results                                         | No                                          |
| `bun scripts/prove.ts --schedule ip-secondary --replay` | One proof from recorded answers                              | No                                          |
| `bun scripts/new-york.ts`                               | Checks the real charges                                      | No                                          |
| `bun scripts/prove.ts --schedule ip-secondary`          | The same proof with live agents. Delete its recordings first | Codex, Claude and Gemini command line tools |

Cases go to a temporary SQLite file. The live site keeps them in Postgres. To put your own copy on Cloudflare, see [docs/DEPLOY.md](docs/DEPLOY.md).

## What runs where

| Layer                           | Used for                                                                                                                                                             |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Codex, Claude, Gemini**       | Reading the price book, settling disagreements, explaining a calculator. 60 calls and 22.3 minutes of model time for 12 schedules, once for each edition of the book |
| **Cloudflare Workers**          | The pages as files, and the API for cases                                                                                                                            |
| **Workers AI** (`gpt-oss-120b`) | The letter for a bill that has no recorded answer                                                                                                                    |
| **Neon Postgres**               | The case log. The website may add and read, never change or delete                                                                                                   |
| **Clerk**                       | An optional sign-in that puts a verified email on an approval                                                                                                        |
| **Sentry**                      | Error reports without names, amounts, addresses or cookies                                                                                                           |
| **Next.js, TypeScript, Bun**    | Pages built once, strict types, one tool for tests and scripts                                                                                                       |

A model never receives the account number. It sees `[ACCOUNT]`, and code puts the real one into the finished letter.

## Limits

- One price book from one utility is proven. A new utility needs its price book as text and outside answers for each schedule. We used 20, and the gate refuses fewer than 8. They can come from a calculator or from bills that are known to be right.
- Discounts, taxes and franchise fees are not checked.
- The wrong bills in the benchmark are planted. We did not measure how often real bills are wrong.
- Each schedule was read once. Model answers vary, so small differences mean little.
- Code finds one mistake at a time. A bill with two mistakes stays unexplained, and the site says so.
- Cases belong to a browser, known by a cookie. Signing in does not carry cases to another device.
- The live site uses a development instance of Clerk and the free daily allowance of Workers AI. When the allowance is used up, code writes the letter from a template. That happened in every live test so far of a bill without a recorded letter.
- Nobody outside the team has used it yet. This project is not connected to Kingsport Power, the New York City Housing Authority or the New York Power Authority.

## About the visuals

- Every screenshot and recording in `docs/images/` shows the live site. The recordings were filmed one frame at a time, so the waiting times in them are not measurements.
- The electricity meter, the logo and the three pictures under "How it works" were made with OpenAI Codex image generation. They show no result. The prompts are in [docs/brand/prompts.md](docs/brand/prompts.md).
- The squares and tables on the site are computed from the recorded proofs each time the site is built.

## Credits

Built during the Zyrelyx Global AI Hackathon, with Claude Code as a coding assistant. The running system uses OpenAI Codex (`gpt-6.3-astra`), Claude (`claude-opus-5-6`) and Gemini (`gemini-helium`), and the open model `gpt-oss-120b` on Cloudflare Workers AI.

Data:

- [Kingsport Power tariff, 1 November 2026](https://www.appalachianpower.com/lib/docs/ratesandtariffs/Tennessee/KGPT_Tariff-Nov_1_2026_FPPAR_Update.pdf) and its [bill calculator](https://qa.appalachianpower.com/lib/docs/ratesandtariffs/Tennessee/KingsportPowerCompany-CommercialIndustrialBillCalculator-Nov_1_2026.xlsm), from Appalachian Power
- [Electricity charges of New York City's public housing](https://data.cityofnewyork.us/d/jr24-e7cr), from NYC Open Data
- [Published supply prices](https://data.ny.gov/d/tj6m-a24c), from Open Data NY

Hosting: Cloudflare Workers, Workers AI and Neon Postgres. Error reports: Sentry. Sign-in: Clerk. Libraries: Next.js, React, zod, decimal.js, the Neon driver, Bun, Biome, Wrangler and TypeScript. Fonts: Outfit by the Outfit Project Authors and JetBrains Mono by JetBrains, both under the SIL Open Font License.

Data: the [Kingsport Power price book and bill calculator](https://www.appalachianpower.com), New York City Housing Authority electricity bills (NYC Open Data `jr24-e7cr`) and New York Power Authority supply prices (`tj6m-a24c`).

Related work: [Ratebook](https://github.com/cbetz/ratebook) is an open database and engine for electricity prices. [Meibel](https://www.meibel.ai/use-case-utility-tariffs) describes reading tariffs with AI. We found neither one describing a gate that blocks advice until outside answers are reproduced.

Licence: Apache 2.0

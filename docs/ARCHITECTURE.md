# Architecture

## The path from price book to credit

```mermaid
flowchart TD
  P[Price book pages] --> A[Reader A: Codex]
  P --> B[Reader B: Claude]
  A --> C[Citation check]
  B --> C
  C --> D{Do they agree on every tested bill?}
  D -- no --> E[Arbiter: Gemini rules on the smallest such bill]
  E --> F[The wrong reader repairs its reading]
  F --> C
  D -- yes --> G{All 20 outside answers within a cent?}
  G -- yes --> H[Proven program]
  G -- no --> E
  E -- blames the calculator --> I[Investigator proposes, code tests]
  I --> J[Disputed or needs a person: no bill is judged]
  H --> K[Check a bill]
  K --> L[Find the mistake that gives the billed amount]
  L --> M[Letter, numbers checked]
  M --> N[A person approves]
  N --> O[Open until the credit arrives]
```

In words: two vendors read the same pages. Code checks their quotes, compares their programs and compares both with the utility's calculator. Only a program that passes everything may judge a bill. Agents propose, and code or a person decides.

## Parts

| Part             | Folder           | Job                                                                                     |
| ---------------- | ---------------- | --------------------------------------------------------------------------------------- |
| Billing language | `src/tariff`     | Formulas with exact decimals. No loops, no input or output, no code execution           |
| Sources          | `src/sources`    | Price book pages, calculator answers, New York bills and prices                         |
| Models           | `src/models`     | One interface over three command line tools, with limits, retries, recording and replay |
| Readers          | `src/readers`    | Find the pages, write the program, repair it when a citation fails                      |
| Proof            | `src/proof`      | Smallest bill that splits two readings, and the gate                                    |
| Agents           | `src/agents`     | Arbiter, investigator and the loop that connects them                                   |
| Real bills       | `src/replay`     | Sort real charges into matches, price list suspects and single cases                    |
| Cases            | `src/cases`      | Event log, cause, letter, approval and credit                                           |
| Benchmark        | `src/bench`      | One model alone against the gated system                                                |
| API              | `src/api`        | Cases over HTTP, and the published proofs that it loads                                 |
| Website          | `app`, `src/web` | Pages, built once as files                                                              |

## The decision everything rests on

`ProvenProgram` is a branded TypeScript type. Only `prove` in `src/proof/prove.ts` makes a new one, and it refuses to unless:

- the two readings come from two different vendors,
- the two programs agree on every bill that the search tries, up to 60,000 for each schedule,
- the program matches every outside answer within one cent. The gate refuses fewer than 8 answers. These proofs use 20 each.

Code that checks a bill or writes a letter takes a `ProvenProgram`, so using an unproven reading there does not compile.

A stored proof is not trusted. Each build runs every proof again in full from the recorded answers. The search for a bill that splits the two readings takes most of that time, about 7 seconds. The API receives the proven programs as plain data, and `restore` checks each of them against all its outside answers again when a server starts. If one answer is wrong, the server does not start.

**What we considered instead:** letting a majority of models vote. It is simpler, but on Medium General Service both models agreed with each other and both got 4 of 20 held-out bills wrong. Agreement alone would have passed them.

## How the site runs

```mermaid
flowchart LR
  B[Build: all proofs run again] --> P[Pages as files]
  B --> D[Published proofs]
  V[Visitor] --> P
  V --> W[Cloudflare Worker, /api only]
  D --> W
  W --> A[Open model on Workers AI, letters only]
  W --> N[(Neon Postgres, add and read only)]
```

In words: the pages are files, so reading them needs no server code. The first page prices a bill in the browser. When a visitor opens a case, a Worker prices the bill again itself and records each step in Postgres. The Worker runs near the database, because one case takes several round trips.

The page asks for one step at a time, and each step is one event in the log: the comparison, the cause and the letter. A request that is cut off loses one step at most.

No agent looks for the cause of a wrong bill. An agent may combine numbers, and whoever may combine numbers can reach any total. In a test with 4 amounts that come from no mistake, Codex reached 3 of them with numbers from the price book. Code replaces one thing at a time, so there are only a few hundred totals to reach, and it tries them all in a few milliseconds. Agents keep the work that code cannot do: reading the price book, settling a disagreement and writing a letter.

The live letter writer is a weaker model than the readers. That is safe, because code rejects a letter with a number that is not in the evidence, and a person reads it before it goes anywhere.

**What we considered instead:** rendering each page on the server. The proofs would then have to run on every new server, and the free plan allows 10 ms of processor time for a request.

## When something fails

| Failure                                                            | What happens                                                                                                      | Test                                |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| A model call hangs                                                 | Stopped after 90 seconds with all its child processes, then tried again, up to 4 times                            | `src/models/cli.test.ts`            |
| A model returns the wrong shape                                    | It is told what was wrong and asked again, up to a limit                                                          | `src/models/ask.test.ts`            |
| A vendor is down                                                   | The third vendor reads instead. If an independent arbiter is then needed, the proof stops, because nobody is left | `src/agents/prove-schedule.test.ts` |
| A quote is not on its page, or a number is not in a quote          | The reading is rejected and repaired, or the proof stops                                                          | `src/tariff/tariff.test.ts`         |
| Both readers share a mistake                                       | The outside answers do not match, so there is no proof                                                            | `src/agents/prove-schedule.test.ts` |
| The calculator rounds in a way the price book does not state       | Accepted only if exactly one rounding rule fits every answer                                                      | `src/proof/prove.test.ts`           |
| No single mistake gives the billed amount                          | The case says how many mistakes were ruled out, and no letter is written                                          | `src/cases/flow.test.ts`            |
| A letter contains an invented number                               | Rejected once with the reason, then code writes the letter                                                        | `src/cases/flow.test.ts`            |
| The server stops in the middle of a case                           | Finished steps are read from the log and the next step runs                                                       | `src/cases/flow.test.ts`            |
| A published proof is damaged                                       | The API does not start                                                                                            | `src/api/api.test.ts`               |
| Another site posts in a visitor's name, or a caller floods the API | The request is refused                                                                                            | `src/api/api.test.ts`               |
| Two workers run one case, or a person clicks twice                 | The log accepts each step number once                                                                             | `src/cases/flow.test.ts`            |

## Data and privacy

- A model never receives the account number. It sees `[ACCOUNT]`, and code puts the real number into the finished letter.
- Text from price books and bills is data. A model can only return typed values, and a formula cannot do anything except arithmetic.
- Every read and write of a case names its tenant. The website gives each visitor a tenant of their own.
- Anyone may approve with a typed name, and the log says that nobody verified it. A person who signs in adds an email that Clerk verified. The server checks the signature, the age and the site of each sign-in token, and refuses a bad one instead of ignoring it (`src/api/sign-in.ts`).
- An error report to Sentry says what broke in the code. It carries no name, letter, amount, address or cookie (`src/web/privacy.ts`).
- The case log is the audit trail: who approved, when, and with which note. The website's database role may add and read events. Postgres refuses a change or a deletion, even if the code is wrong (`migrations/0002_website_role.sql`).

## Scale and cost

- Reading 12 schedules took 60 model calls and 22.3 minutes of model time, once for each edition of the price book.
- Checking a bill uses no model. On one laptop 100,000 bills on one schedule took 1.3 seconds.
- One more schedule costs about 5 calls. Schedules are proven independently, so they can run side by side.
- Cases use one table that only grows. The same SQL runs on SQLite and Postgres, and CI tests both.

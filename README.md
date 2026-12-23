# To The Cent

**AI agents that check electricity bills, and may not judge one until they reproduce the utility's own answers to the cent.**

In Banning, California, a rate code was applied wrongly for two years. The city's Public Works Department was [overcharged $1,276,936](https://banningca.gov/DocumentCenter/View/6536/Attachment-1---Internal-Audit-of-City-of-Banning-Electric-Utility-FINAL-93019). In Churchville, New York, auditors found that [all 157 bills they reviewed](https://www.osc.ny.gov/files/local-government/audits/2026/pdf/churchville-village-2026-5.pdf) used the wrong season's price.

The person who pays such bills has a price book of about a hundred pages and no way to work out what a bill should be. One AI model can read the book, but it can also be wrong, and then it sends the customer into a dispute with a false number.

To The Cent makes the agents earn the right to an opinion.

**Try it: [to-the-cent.adoranto737.workers.dev](https://to-the-cent.adoranto737.workers.dev)**. No account is needed.

![A bill checked line by line. The billed amount is $1,579.23, the price book gives $590.98, and the digits that differ are marked.](docs/images/check.png)

## How one bill is handled

1. **Codex and Claude read the price book separately.** Each writes a small billing program. Code checks that every quote is on the page named and that every number comes from a quote.
2. **Code looks for a bill they disagree on** and shrinks it to the smallest one. **Gemini** reads the pages again for that one bill.
3. **The program must reproduce 20 answers from the utility's own bill calculator**, each within one cent. If it cannot, no bill on that schedule is judged.
4. A proven program checks the bill. The example bill is $988.25 too high.
5. Code finds the mistake that gives exactly the billed amount. Here, the wrong rate schedule was applied. If no common mistake fits, code replaces every number in the formulas with every other number that the price book prints, one at a time.
6. An agent writes the letter, and code rejects any number that is not in the evidence.
7. A named person approves the letter. The case stays open until the credit arrives.

## Results

Twelve rate schedules from one real price book. The 240 test bills were never shown to an agent. Half of them carry one mistake that we planted.

On the 8 schedules that To The Cent proved:

| Approach        | Wrong bills caught | Right bills accused | No answer |
| --------------- | ------------------ | ------------------- | --------- |
| Claude alone    | 80 of 80           | 4 of 80             | 0         |
| Codex alone     | 80 of 80           | 4 of 80             | 0         |
| **To The Cent** | 80 of 80           | **0 of 80**         | 0         |

On the other 4 schedules it refused to judge all 80 bills, so it missed 40 wrong ones. A single model caught those 40, and accused 24 of the 40 right bills. "Right" on these four means right according to the utility's calculator, which is itself in question.

On the 4 refused schedules the utility's calculator disagrees with both readings. For Industrial Power, Secondary voltage, an agent worked out why without seeing inside the calculator: a price of $7.25 where the price book says $7.24, a missing 3,000 kW minimum, and two other differences. Its explanation predicts 20 of 20 unseen answers, and the [spreadsheet's cells](data/kingsport/ip-secondary-cells.json) agree with it. For Industrial Power, Primary voltage, the explanation predicts only 18 of 20.

On 128,367 real charges from New York City's public housing, 86.4% match the published price to the cent. The checker also found two groups of about 2,000 bills that all agree on a price that differs from the published one, and blames the price list instead of the bills. Nobody has confirmed that.

All numbers: [docs/RESULTS.md](docs/RESULTS.md). The test plan, written first: [docs/BENCHMARK.md](docs/BENCHMARK.md).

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

## More

- [JUDGES.md](JUDGES.md): each claim, and the file or command that proves it
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how it is built and what happens when something fails
- [docs/PLAN.md](docs/PLAN.md): the plan and what changed

## Limits

- One price book from one utility is proven. A new utility needs its price book as text and outside answers for each schedule. We used 20, and the gate refuses fewer than 8. They can come from a calculator or from bills that are known to be right.
- Discounts, taxes and franchise fees are not checked.
- The wrong bills in the benchmark are planted. We did not measure how often real bills are wrong.
- When a calculator disagrees with both readings, we do not know who is right.
- Cases belong to a browser, known by a cookie. Signing in is optional and only adds a verified email to an approval. It does not carry cases to another device.
- The live site uses a development instance of Clerk and the free daily allowance of Workers AI. When the allowance is used up, code writes the letter from a template.
- Code finds one mistake at a time. A bill with two mistakes stays unexplained, and the site says so.
- This project is not connected to Kingsport Power, the New York City Housing Authority or the New York Power Authority.

## Credits

Built during the Zyrelyx Global AI Hackathon, with Claude Code as a coding assistant. The running system uses OpenAI Codex (`gpt-6.3-astra`), Claude (`claude-opus-5-6`) and Gemini (`gemini-helium`). On the live site, the letter for a bill without a recorded answer comes from the open model `gpt-oss-120b` on Cloudflare Workers AI.

Hosting: Cloudflare Workers, Workers AI and Neon Postgres. Error reports: Sentry. Sign-in: Clerk. Libraries: Next.js, React, zod, decimal.js, the Neon driver, Bun, Biome, Wrangler and TypeScript. Font: Barlow by Jeremy Tribby, SIL Open Font License.

Data: the [Kingsport Power price book and bill calculator](https://www.appalachianpower.com), New York City Housing Authority electricity bills (NYC Open Data `jr24-e7cr`) and New York Power Authority supply prices (`tj6m-a24c`).

Related work: [Ratebook](https://github.com/cbetz/ratebook) is an open database and engine for electricity prices. [Meibel](https://www.meibel.ai/use-case-utility-tariffs) describes reading tariffs with AI. We found neither one describing a gate that blocks advice until outside answers are reproduced.

Licence: Apache 2.0

import { z } from "zod";
import { CaseEvent, type CaseState } from "./case";
import { apply, replay } from "./state";

export interface StoredEvent {
  seq: number;
  at: string;
  event: CaseEvent;
}
export interface StoredCase {
  state: CaseState;
  history: StoredEvent[];
}

const Rows = z.array(z.object({ case_id: z.string(), seq: z.number(), at: z.string(), body: z.string() }));
type Row = z.infer<typeof Rows>[number];

function rebuild(rows: readonly Row[]): StoredCase | null {
  const history = rows.map(({ seq, at, body }) => ({ seq, at, event: CaseEvent.parse(JSON.parse(body)) }));
  const state = replay(history.map(({ event }) => event));
  return state && { state, history };
}

/** What `Bun.SQL` and Neon's HTTP driver have in common. */
export type Sql = (query: TemplateStringsArray, ...values: (string | number)[]) => PromiseLike<unknown>;

/**
 * An append-only log. See `migrations/0001_case_events.sql` for the table. The SQL here is the part
 * that Postgres and SQLite share.
 */
export class CaseStore {
  constructor(private readonly sql: Sql) {}

  async read(tenant: string, caseId: string): Promise<StoredCase | null> {
    return rebuild(
      Rows.parse(
        await this.sql`
          select case_id, seq, at, body from case_events
          where tenant = ${tenant} and case_id = ${caseId} order by seq`,
      ),
    );
  }

  /** Every case of one tenant, newest first, in one query. */
  async list(tenant: string): Promise<{ id: string; found: StoredCase }[]> {
    const rows = Rows.parse(
      await this.sql`select case_id, seq, at, body from case_events where tenant = ${tenant} order by seq`,
    );
    const cases = new Map<string, Row[]>();
    for (const row of rows) cases.set(row.case_id, [...(cases.get(row.case_id) ?? []), row]);
    return [...cases]
      .flatMap(([id, events]) => {
        const found = rebuild(events);
        return found ? [{ id, found }] : [];
      })
      .sort((a, b) => (b.found.history[0]?.at ?? "").localeCompare(a.found.history[0]?.at ?? ""));
  }

  /** The case with its new event, or null if someone else recorded this step first. */
  async append(
    tenant: string,
    caseId: string,
    before: StoredCase | null,
    event: CaseEvent,
  ): Promise<StoredCase | null> {
    const state = apply(before?.state ?? null, event);
    const history = before?.history ?? [];
    const seq = (history.at(-1)?.seq ?? 0) + 1;
    const at = new Date().toISOString();
    const added = await this.sql`
      insert into case_events (tenant, case_id, seq, at, body)
      values (${tenant}, ${caseId}, ${seq}, ${at}, ${JSON.stringify(event)})
      on conflict do nothing returning seq`;
    if (z.array(z.unknown()).parse(added).length === 0) return null;
    return { state, history: [...history, { seq, at, event }] };
  }
}

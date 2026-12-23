import type { SQL } from "bun";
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

interface Row {
  seq: number;
  at: string;
  body: string;
}

/**
 * An append-only log. The event number is part of the primary key, so two workers that finish the
 * same step cannot both record it. The SQL is the part that Postgres and SQLite share.
 */
export class CaseStore {
  private constructor(private readonly sql: SQL) {}

  static async open(sql: SQL): Promise<CaseStore> {
    await sql`create table if not exists case_events (
      tenant text not null,
      case_id text not null,
      seq integer not null,
      at text not null,
      body text not null,
      primary key (tenant, case_id, seq)
    )`;
    return new CaseStore(sql);
  }

  async read(tenant: string, caseId: string): Promise<StoredCase | null> {
    const rows: Row[] = await this.sql`
      select seq, at, body from case_events
      where tenant = ${tenant} and case_id = ${caseId} order by seq`;
    const history = rows.map(({ seq, at, body }) => ({ seq, at, event: CaseEvent.parse(JSON.parse(body)) }));
    const state = replay(history.map(({ event }) => event));
    return state && { state, history };
  }

  async list(tenant: string): Promise<string[]> {
    const rows: { case_id: string }[] = await this.sql`
      select case_id from case_events where tenant = ${tenant} and seq = 1 order by at, case_id`;
    return rows.map((row) => row.case_id);
  }

  /** Returns false if someone else recorded this step first. The caller reads again and carries on. */
  async append(tenant: string, caseId: string, before: StoredCase | null, event: CaseEvent): Promise<boolean> {
    apply(before?.state ?? null, event);
    const seq = (before?.history.at(-1)?.seq ?? 0) + 1;
    const body = JSON.stringify(event);
    const added: unknown[] = await this.sql`
      insert into case_events (tenant, case_id, seq, at, body)
      values (${tenant}, ${caseId}, ${seq}, ${new Date().toISOString()}, ${body})
      on conflict do nothing returning seq`;
    return added.length === 1;
  }
}

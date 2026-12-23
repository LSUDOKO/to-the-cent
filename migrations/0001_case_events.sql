-- An append-only log. The event number is part of the primary key, so two workers that finish the
-- same step cannot both record it. Postgres and SQLite both accept this file.
create table if not exists case_events (
  tenant text not null,
  case_id text not null,
  seq integer not null,
  at text not null,
  body text not null,
  primary key (tenant, case_id, seq)
);

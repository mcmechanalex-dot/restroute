create table if not exists stop_checks (
  stop_id text primary key,
  clean boolean not null,
  checked_at timestamptz not null default now()
);

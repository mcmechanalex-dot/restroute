import { getSql } from "@/lib/db";

export type StopCheck = { stopId: string; clean: boolean; at: string };

const memory = new Map<string, StopCheck>();

function remember(check: StopCheck) {
  memory.set(check.stopId, check);
  return check;
}

async function table() {
  const sql = await getSql();
  await sql`
    create table if not exists stop_checks (
      stop_id text primary key,
      clean boolean not null,
      checked_at timestamptz not null default now()
    )
  `;
  return sql;
}

export async function listLatestChecks(ids: string[]): Promise<StopCheck[]> {
  const wanted = [...new Set(ids.map((id) => id.trim()).filter(Boolean))].slice(0, 60);
  if (!wanted.length) return [];
  try {
    const sql = await table();
    const placeholders = wanted.map((_, index) => `$${index + 1}`).join(", ");
    const rows = await sql.query<{ stop_id: string; clean: boolean; checked_at: string | Date }>(
      `select stop_id, clean, checked_at from stop_checks where stop_id in (${placeholders})`,
      wanted,
    );
    return rows.map((row) =>
      remember({
        stopId: row.stop_id,
        clean: Boolean(row.clean),
        at: new Date(row.checked_at).toISOString(),
      }),
    );
  } catch {
    return wanted.flatMap((id) => {
      const saved = memory.get(id);
      return saved ? [saved] : [];
    });
  }
}

export async function saveLatestCheck(stopId: string, clean: boolean): Promise<StopCheck> {
  const check = remember({ stopId, clean, at: new Date().toISOString() });
  try {
    const sql = await table();
    const rows = await sql.query<{ stop_id: string; clean: boolean; checked_at: string | Date }>(
      `insert into stop_checks (stop_id, clean, checked_at)
       values ($1, $2, now())
       on conflict (stop_id) do update set clean = excluded.clean, checked_at = now()
       returning stop_id, clean, checked_at`,
      [stopId, clean],
    );
    const row = rows[0];
    if (row) {
      return remember({
        stopId: row.stop_id,
        clean: Boolean(row.clean),
        at: new Date(row.checked_at).toISOString(),
      });
    }
  } catch {
    return check;
  }
  return check;
}

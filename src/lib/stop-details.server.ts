import { getSql } from "@/lib/db";

const ALLOWED = [
  "restroom",
  "accessible",
  "changing",
  "heated",
  "family",
  "familyeats",
  "picnic",
  "fuel",
  "food",
  "showers",
] as const;

export type GuestAmenity = (typeof ALLOWED)[number];

export type StopDetails = { stopId: string; amenities: GuestAmenity[] };

const memory = new Map<string, Set<GuestAmenity>>();

function allowed(value: string): value is GuestAmenity {
  return (ALLOWED as readonly string[]).includes(value);
}

function remember(stopId: string, amenities: GuestAmenity[]) {
  const current = memory.get(stopId) ?? new Set<GuestAmenity>();
  for (const amenity of amenities) current.add(amenity);
  memory.set(stopId, current);
  return { stopId, amenities: [...current] };
}

async function table() {
  const sql = await getSql();
  await sql`
    create table if not exists stop_details (
      stop_id text not null,
      amenity text not null,
      added_at timestamptz not null default now(),
      primary key (stop_id, amenity)
    )
  `;
  return sql;
}

export async function listStopDetails(ids: string[]): Promise<StopDetails[]> {
  const wanted = [...new Set(ids.map((id) => id.trim()).filter(Boolean))].slice(0, 40);
  if (!wanted.length) return [];
  try {
    const sql = await table();
    const placeholders = wanted.map((_, index) => `$${index + 1}`).join(", ");
    const rows = await sql.query<{ stop_id: string; amenity: string }>(
      `select stop_id, amenity from stop_details where stop_id in (${placeholders})`,
      wanted,
    );
    const grouped = new Map<string, GuestAmenity[]>();
    for (const row of rows) {
      if (!allowed(row.amenity)) continue;
      const list = grouped.get(row.stop_id) ?? [];
      list.push(row.amenity);
      grouped.set(row.stop_id, list);
    }
    return [...grouped.entries()].map(([stopId, amenities]) => remember(stopId, amenities));
  } catch {
    return wanted.flatMap((id) => {
      const saved = memory.get(id);
      return saved ? [{ stopId: id, amenities: [...saved] }] : [];
    });
  }
}

export async function addStopDetails(stopId: string, amenities: GuestAmenity[]): Promise<StopDetails> {
  const clean = [...new Set(amenities.filter(allowed))];
  const saved = remember(stopId, clean);
  if (!clean.length) return saved;
  try {
    const sql = await table();
    for (const amenity of clean) {
      await sql.query(
        `insert into stop_details (stop_id, amenity) values ($1, $2) on conflict (stop_id, amenity) do nothing`,
        [stopId, amenity],
      );
    }
  } catch {
    return saved;
  }
  return saved;
}

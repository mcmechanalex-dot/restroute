import { getSql } from "@/lib/db";
import type { Amenity, Stop } from "@/data/stops";

const ALLOWED = ["restroom", "accessible", "changing", "heated", "family", "familyeats", "picnic", "fuel", "food", "showers"] as const;
type GuestAmenity = (typeof ALLOWED)[number];

export type GuestStopInput = {
  name: string;
  lat: number;
  lon: number;
  amenities: GuestAmenity[];
};

const memory: Stop[] = [];
let purgedRidge = false;

function purgeRidgeFromMemory() {
  if (purgedRidge) return;
  purgedRidge = true;
  for (let index = memory.length - 1; index >= 0; index -= 1) {
    if (memory[index].name.trim().toLowerCase() === "ridge rocket") memory.splice(index, 1);
  }
}

function allowed(value: string): value is GuestAmenity {
  return (ALLOWED as readonly string[]).includes(value);
}

function asStop(id: string, name: string, lat: number, lon: number, amenities: string[]): Stop {
  const picked = amenities.filter(allowed);
  return {
    id,
    name,
    lat,
    lon,
    location: "Added by a guest",
    highway: "GUEST",
    corridor: "All",
    region: lat >= 49 && lon <= -52 && lon >= -141 ? "Canada" : "USA",
    rating: 0,
    reviews: 0,
    tags: ["Guest"],
    amenities: ["open", ...picked] as Amenity[],
    image: "",
    safety: 0,
    clean: 0,
    tip: "Added by a guest",
  };
}

async function table() {
  const sql = await getSql();
  await sql`
    create table if not exists guest_stops (
      id text primary key,
      name text not null,
      lat double precision not null,
      lon double precision not null,
      amenities text not null default '',
      created_at timestamptz not null default now()
    )
  `;
  await sql`
    create table if not exists app_flags (
      key text primary key
    )
  `;
  const marked = await sql.query<{ key: string }>(
    `insert into app_flags (key) values ('removed-ridge-rocket') on conflict (key) do nothing returning key`,
  );
  if (marked.length) await sql.query(`delete from guest_stops where lower(trim(name)) = 'ridge rocket'`);
  purgeRidgeFromMemory();
  return sql;
}

export async function listGuestStops(south: number, west: number, north: number, east: number): Promise<Stop[]> {
  try {
    const sql = await table();
    const rows = await sql.query<{ id: string; name: string; lat: number; lon: number; amenities: string }>(
      `select id, name, lat, lon, amenities from guest_stops
       where lat between $1 and $2 and lon between $3 and $4
       order by created_at desc
       limit 40`,
      [Math.min(south, north), Math.max(south, north), Math.min(west, east), Math.max(west, east)],
    );
    return rows.map((row) => asStop(row.id, row.name, row.lat, row.lon, (row.amenities || "").split(",")));
  } catch {
    return memory.filter((stop) => stop.lat >= south && stop.lat <= north && stop.lon >= west && stop.lon <= east);
  }
}

export async function saveGuestStop(input: GuestStopInput): Promise<Stop> {
  const amenities = [...new Set(input.amenities.filter(allowed))];
  const id = `guest-${input.lat.toFixed(5)}-${input.lon.toFixed(5)}-${input.name.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 24)}`;
  const stop = asStop(id, input.name, input.lat, input.lon, amenities);
  const existing = memory.findIndex((item) => item.id === id);
  if (existing >= 0) memory.splice(existing, 1);
  memory.unshift(stop);
  try {
    const sql = await table();
    await sql.query(
      `insert into guest_stops (id, name, lat, lon, amenities)
       values ($1, $2, $3, $4, $5)
       on conflict (id) do update set name = excluded.name, amenities = excluded.amenities`,
      [id, input.name, input.lat, input.lon, amenities.join(",")],
    );
  } catch {
    return stop;
  }
  return stop;
}

export async function updateGuestStop(id: string, input: GuestStopInput): Promise<Stop | null> {
  if (!id.startsWith("guest-")) return null;
  const amenities = [...new Set(input.amenities.filter(allowed))];
  const stop = asStop(id, input.name, input.lat, input.lon, amenities);
  const index = memory.findIndex((item) => item.id === id);
  if (index >= 0) memory[index] = stop;
  else memory.unshift(stop);
  try {
    const sql = await table();
    await sql.query(
      `insert into guest_stops (id, name, lat, lon, amenities)
       values ($1, $2, $3, $4, $5)
       on conflict (id) do update set name = excluded.name, lat = excluded.lat, lon = excluded.lon, amenities = excluded.amenities`,
      [id, input.name, input.lat, input.lon, amenities.join(",")],
    );
  } catch {
    return stop;
  }
  return stop;
}

export async function deleteGuestStop(id: string): Promise<boolean> {
  if (!id.startsWith("guest-")) return false;
  const index = memory.findIndex((item) => item.id === id);
  if (index >= 0) memory.splice(index, 1);
  try {
    const sql = await table();
    await sql.query(`delete from guest_stops where id = $1`, [id]);
  } catch {
    return true;
  }
  return true;
}

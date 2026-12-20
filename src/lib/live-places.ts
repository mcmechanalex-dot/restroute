import { createServerFn } from "@tanstack/react-start";
import type { Stop } from "@/data/stops";

export type MapBounds = { south: number; west: number; north: number; east: number };

export type LivePlaces = {
  stops: Stop[];
  sources: Array<"osm" | "google" | "apple">;
  missing: Array<"google" | "apple">;
  updatedAt: string;
};

export type PlaceChanges = { added: string[]; changed: string[]; closed: string[] };

const WATCH_KEY = "restroute-place-watch";

function placeSignature(stop: Stop) {
  return [stop.name, stop.location, [...stop.amenities].sort().join(","), stop.highway].join("|");
}

export function watchPlaceChanges(bounds: MapBounds, stops: Stop[]): PlaceChanges {
  const area = [bounds.south, bounds.west, bounds.north, bounds.east].map((value) => value.toFixed(1)).join(":");
  let saved: { area: string; places: Record<string, { name: string; signature: string }> } | null = null;
  try {
    const parsed = JSON.parse(localStorage.getItem(WATCH_KEY) || "null");
    if (parsed && typeof parsed.area === "string" && parsed.places && typeof parsed.places === "object") saved = parsed;
  } catch {
    saved = null;
  }
  const next: Record<string, { name: string; signature: string }> = {};
  for (const stop of stops) next[stop.id] = { name: stop.name, signature: placeSignature(stop) };
  const changes: PlaceChanges = { added: [], changed: [], closed: [] };
  if (saved?.area === area) {
    for (const stop of stops) {
      const previous = saved.places[stop.id];
      if (!previous) changes.added.push(stop.name);
      else if (previous.signature !== next[stop.id].signature) changes.changed.push(stop.name);
    }
    for (const [id, previous] of Object.entries(saved.places)) {
      if (!next[id]) changes.closed.push(previous.name);
    }
  }
  localStorage.setItem(WATCH_KEY, JSON.stringify({ area, places: next }));
  return changes;
}

export const getLivePlaces = createServerFn({ method: "POST" })
  .validator((input: MapBounds) => {
    const values = [input?.south, input?.west, input?.north, input?.east];
    if (values.some((value) => typeof value !== "number" || Number.isNaN(value))) {
      throw new Error("Map area is required");
    }
    return input;
  })
  .handler(async ({ data }): Promise<LivePlaces> => {
    const { loadLivePlaces } = await import("./live-places.server.ts");
    return loadLivePlaces(data);
  });

export const searchFilterPlaces = createServerFn({ method: "POST" })
  .validator((input: { lat?: number; lon?: number; kinds?: string[]; box?: MapBounds; country?: string; points?: { lat: number; lon: number }[] }) => {
    const lat = typeof input?.lat === "number" && Number.isFinite(input.lat) ? input.lat : 43.7;
    const lon = typeof input?.lon === "number" && Number.isFinite(input.lon) ? input.lon : -79.4;
    const kinds = Array.isArray(input?.kinds) ? input.kinds.filter((kind) => typeof kind === "string").slice(0, 8) : [];
    const raw = input?.box;
    const box =
      raw && [raw.south, raw.west, raw.north, raw.east].every((value) => typeof value === "number" && Number.isFinite(value))
        ? { south: raw.south, west: raw.west, north: raw.north, east: raw.east }
        : undefined;
    const country = input?.country === "ca" || input?.country === "us" || input?.country === "ca,us" ? input.country : "ca,us";
    const points = Array.isArray(input?.points)
      ? input.points
          .filter((point) => point && typeof point.lat === "number" && typeof point.lon === "number" && Number.isFinite(point.lat) && Number.isFinite(point.lon))
          .slice(0, 40)
      : [];
    return { lat, lon, kinds, box, country, points };
  })
  .handler(async ({ data }): Promise<Stop[]> => {
    const { searchByKinds } = await import("./live-places.server.ts");
    return searchByKinds(data.lat, data.lon, data.kinds, data.box, data.country, data.points);
  });

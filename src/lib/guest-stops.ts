import { createServerFn } from "@tanstack/react-start";
import type { Stop } from "@/data/stops";

const ALLOWED = ["restroom", "accessible", "changing", "heated", "family", "familyeats", "picnic", "fuel", "food", "showers"] as const;

export const loadGuestStops = createServerFn({ method: "POST" })
  .validator((input: { south?: number; west?: number; north?: number; east?: number }) => ({
    south: Number(input?.south),
    west: Number(input?.west),
    north: Number(input?.north),
    east: Number(input?.east),
  }))
  .handler(async ({ data }): Promise<Stop[]> => {
    if (![data.south, data.west, data.north, data.east].every(Number.isFinite)) return [];
    const { listGuestStops } = await import("./guest-stops.server");
    return listGuestStops(data.south, data.west, data.north, data.east);
  });

export const createGuestStop = createServerFn({ method: "POST" })
  .validator((input: { name?: string; lat?: number; lon?: number; amenities?: string[] }) => {
    const name = String(input?.name || "").trim().slice(0, 80);
    const lat = Number(input?.lat);
    const lon = Number(input?.lon);
    if (!name || !Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error("A name and a pin are required");
    const amenities = (Array.isArray(input?.amenities) ? input.amenities : [])
      .filter((item): item is (typeof ALLOWED)[number] => typeof item === "string" && (ALLOWED as readonly string[]).includes(item))
      .slice(0, 10);
    return { name, lat, lon, amenities };
  })
  .handler(async ({ data }): Promise<Stop> => {
    const { saveGuestStop } = await import("./guest-stops.server");
    return saveGuestStop(data);
  });

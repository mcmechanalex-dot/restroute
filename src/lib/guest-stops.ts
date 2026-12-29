import { createServerFn } from "@tanstack/react-start";
import type { Stop } from "@/data/stops";

const ALLOWED = ["restroom", "accessible", "changing", "heated", "family", "familyeats", "picnic", "fuel", "food", "showers"] as const;

function cleanAmenities(value: unknown) {
  return (Array.isArray(value) ? value : [])
    .filter((item): item is (typeof ALLOWED)[number] => typeof item === "string" && (ALLOWED as readonly string[]).includes(item))
    .slice(0, 10);
}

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
    return { name, lat, lon, amenities: cleanAmenities(input?.amenities) };
  })
  .handler(async ({ data }): Promise<Stop> => {
    const { saveGuestStop } = await import("./guest-stops.server");
    return saveGuestStop(data);
  });

export const updateGuestStop = createServerFn({ method: "POST" })
  .validator((input: { id?: string; name?: string; lat?: number; lon?: number; amenities?: string[] }) => {
    const id = String(input?.id || "").trim().slice(0, 120);
    const name = String(input?.name || "").trim().slice(0, 80);
    const lat = Number(input?.lat);
    const lon = Number(input?.lon);
    if (!id.startsWith("guest-") || !name || !Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error("A guest stop is required");
    return { id, name, lat, lon, amenities: cleanAmenities(input?.amenities) };
  })
  .handler(async ({ data }): Promise<Stop | null> => {
    const { updateGuestStop: save } = await import("./guest-stops.server");
    return save(data.id, data);
  });

export const removeGuestStop = createServerFn({ method: "POST" })
  .validator((input: { id?: string }) => {
    const id = String(input?.id || "").trim().slice(0, 120);
    if (!id.startsWith("guest-")) throw new Error("A guest stop is required");
    return { id };
  })
  .handler(async ({ data }) => {
    const { deleteGuestStop } = await import("./guest-stops.server");
    return deleteGuestStop(data.id);
  });

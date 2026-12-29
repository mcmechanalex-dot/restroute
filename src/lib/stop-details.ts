import { createServerFn } from "@tanstack/react-start";

const ALLOWED = ["restroom", "accessible", "changing", "heated", "family", "familyeats", "picnic", "fuel", "food", "showers"] as const;

export type GuestAmenity = (typeof ALLOWED)[number];
export type GuestDetails = { stopId: string; amenities: GuestAmenity[] };

function cleanAmenities(value: unknown): GuestAmenity[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is GuestAmenity => typeof item === "string" && (ALLOWED as readonly string[]).includes(item)).slice(0, 10);
}

export const listGuestDetails = createServerFn({ method: "POST" })
  .validator((input: { ids?: string[] }) => {
    const ids = Array.isArray(input?.ids) ? input.ids.filter((id) => typeof id === "string").slice(0, 40) : [];
    return { ids };
  })
  .handler(async ({ data }): Promise<GuestDetails[]> => {
    const { listStopDetails } = await import("./stop-details.server");
    return listStopDetails(data.ids);
  });

export const saveGuestDetails = createServerFn({ method: "POST" })
  .validator((input: { stopId?: string; amenities?: string[] }) => {
    const stopId = String(input?.stopId || "").trim().slice(0, 80);
    if (!stopId) throw new Error("A stop is required");
    return { stopId, amenities: cleanAmenities(input?.amenities) };
  })
  .handler(async ({ data }): Promise<GuestDetails> => {
    const { addStopDetails } = await import("./stop-details.server");
    return addStopDetails(data.stopId, data.amenities);
  });

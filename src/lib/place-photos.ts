import { createServerFn } from "@tanstack/react-start";

export const loadPlacePhotos = createServerFn({ method: "POST" })
  .validator((input: { places?: Array<{ id?: string; name?: string; lat?: number; lon?: number }> }) => {
    const places = Array.isArray(input?.places) ? input.places : [];
    return {
      places: places
        .map((place) => ({
          id: String(place?.id || "").slice(0, 80),
          name: String(place?.name || "").trim().slice(0, 120),
          lat: typeof place?.lat === "number" ? place.lat : Number.NaN,
          lon: typeof place?.lon === "number" ? place.lon : Number.NaN,
        }))
        .filter((place) => place.id && place.name && Number.isFinite(place.lat) && Number.isFinite(place.lon))
        .slice(0, 6),
    };
  })
  .handler(async ({ data }) => {
    const { googlePhotos } = await import("./place-photos.server");
    return googlePhotos(data.places);
  });

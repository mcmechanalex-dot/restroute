import { env } from "@/lib/env.server";

type Ask = { id: string; name: string; lat: number; lon: number };

const cache = new Map<string, { at: number; url: string }>();
const DAY = 24 * 60 * 60 * 1000;

async function photoUri(photoName: string, key: string) {
  const response = await fetch(`https://places.googleapis.com/v1/${photoName}/media?maxHeightPx=480&skipHttpRedirect=true`, {
    headers: { "X-Goog-Api-Key": key },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) return "";
  const payload = (await response.json()) as { photoUri?: string };
  return payload.photoUri || "";
}

async function photoFor(place: Ask, key: string) {
  const hit = cache.get(place.id);
  if (hit && Date.now() - hit.at < DAY) return hit.url;
  const response = await fetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "X-Goog-Api-Key": key,
      "X-Goog-FieldMask": "places.photos.name,places.location",
    },
    body: JSON.stringify({
      textQuery: place.name,
      maxResultCount: 1,
      locationBias: { circle: { center: { latitude: place.lat, longitude: place.lon }, radius: 500 } },
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) return "";
  const payload = (await response.json()) as { places?: Array<{ photos?: Array<{ name?: string }> }> };
  const name = payload.places?.[0]?.photos?.[0]?.name;
  if (!name) {
    cache.set(place.id, { at: Date.now(), url: "" });
    return "";
  }
  const url = await photoUri(name, key);
  cache.set(place.id, { at: Date.now(), url });
  return url;
}

export async function googlePhotos(places: Ask[]): Promise<Array<{ id: string; url: string }>> {
  const key = env("GOOGLE_MAPS_API_KEY");
  if (!key) return [];
  const wanted = places.filter((place) => place.id && place.name).slice(0, 6);
  const found = await Promise.all(
    wanted.map(async (place) => {
      try {
        const url = await photoFor(place, key);
        return url ? { id: place.id, url } : null;
      } catch {
        return null;
      }
    }),
  );
  return found.filter((item): item is { id: string; url: string } => Boolean(item));
}

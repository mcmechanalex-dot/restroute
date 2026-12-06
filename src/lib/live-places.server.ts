import { kmBetween, type Amenity, type Region, type Stop } from "@/data/stops";
import { appleMapsConfigured, appleMapsToken } from "@/lib/apple-maps-token.server";
import { env } from "@/lib/env.server";
import type { LivePlaces, MapBounds } from "@/lib/live-places";

type Box = MapBounds;

function clampBox(box: Box): Box {
  const max = 2.5;
  const latSpan = box.north - box.south;
  const lonSpan = box.east - box.west;
  if (latSpan <= max && lonSpan <= max && latSpan > 0 && lonSpan > 0) return box;
  const lat = (box.north + box.south) / 2;
  const lon = (box.east + box.west) / 2;
  return { south: lat - max / 2, north: lat + max / 2, west: lon - max / 2, east: lon + max / 2 };
}

function regionOf(lat: number, lon: number, country?: string): Region {
  const name = (country || "").toUpperCase();
  if (name === "CA" || name === "CANADA") return "Canada";
  if (name === "US" || name === "USA" || name === "UNITED STATES") return "USA";
  if (lat >= 49 || (lon <= -52 && lon >= -141 && lat >= 45 && lon <= -74 && lat >= 45)) return "Canada";
  return lat > 41.7 && lon < -74 && lon > -95 && lat < 47 ? "Canada" : "USA";
}

function amenitiesFromTags(tags: Record<string, string>): Amenity[] {
  const list: Amenity[] = ["open"];
  if (tags.wheelchair === "yes") list.push("accessible");
  if (tags.fee === "no") list.push("free");
  if (tags.toilets === "yes" || tags.amenity === "toilets") list.push("clean");
  if (tags.changing_table === "yes") list.push("changing", "family");
  if (tags.shower === "yes") list.push("showers");
  if (tags.internet_access || tags.wifi === "yes") list.push("wifi");
  if (tags.amenity === "fuel" || tags.fuel) list.push("fuel");
  if (tags.amenity === "restaurant" || tags.amenity === "fast_food" || tags.food === "yes") list.push("food");
  if (tags.amenity === "charging_station" || tags.charging_station) list.push("ev");
  if (tags.hgv === "yes" || tags.hgv === "designated" || tags.truck === "yes") list.push("truck");
  if (tags.motorhome === "yes" || tags.caravan === "yes") list.push("rv");
  if (tags.dog === "yes" || tags.pet === "yes" || tags.leisure === "dog_park") list.push("pet");
  if (tags.leisure === "dog_park") list.push("dogpark");
  if (tags.natural === "beach" || tags.leisure === "beach") list.push("beach");
  if (tags.leisure === "playground") list.push("playground");
  if (tags.tourism === "viewpoint" || tags.tourism === "picnic_site") list.push("scenic");
  if (tags.leisure === "park") list.push("park");
  if (tags.picnic_table === "yes" || tags.leisure === "picnic_table") list.push("picnic");
  if (tags.sanitary_dump_station === "yes") list.push("dump");
  return [...new Set(list)];
}

function baseStop(partial: Pick<Stop, "id" | "name" | "lat" | "lon" | "location" | "source"> & Partial<Stop>): Stop {
  return {
    highway: partial.highway || "LIVE LISTING",
    corridor: partial.corridor || "All",
    region: partial.region || regionOf(partial.lat, partial.lon),
    rating: partial.rating ?? 0,
    reviews: partial.reviews ?? 0,
    tags: partial.tags || ["Live"],
    amenities: partial.amenities || ["open"],
    image: partial.image || "",
    safety: partial.safety ?? 0,
    clean: partial.clean ?? 0,
    confidence: "medium",
    tip: partial.tip,
    safetyNote: partial.safetyNote,
    evNetwork: partial.evNetwork,
    ...partial,
  };
}

async function overpass(url: string, box: Box): Promise<Stop[]> {
  const query = `[out:json][timeout:18];
(
  node["highway"="rest_area"](${box.south},${box.west},${box.north},${box.east});
  way["highway"="rest_area"](${box.south},${box.west},${box.north},${box.east});
  node["highway"="services"](${box.south},${box.west},${box.north},${box.east});
  way["highway"="services"](${box.south},${box.west},${box.north},${box.east});
  node["amenity"="fuel"](${box.south},${box.west},${box.north},${box.east});
  node["amenity"="charging_station"](${box.south},${box.west},${box.north},${box.east});
  node["natural"="beach"](${box.south},${box.west},${box.north},${box.east});
  way["natural"="beach"](${box.south},${box.west},${box.north},${box.east});
  node["leisure"="dog_park"](${box.south},${box.west},${box.north},${box.east});
  way["leisure"="dog_park"](${box.south},${box.west},${box.north},${box.east});
  node["leisure"="playground"](${box.south},${box.west},${box.north},${box.east});
  way["leisure"="playground"](${box.south},${box.west},${box.north},${box.east});
  node["leisure"="park"](${box.south},${box.west},${box.north},${box.east});
  way["leisure"="park"](${box.south},${box.west},${box.north},${box.east});
  node["tourism"="viewpoint"](${box.south},${box.west},${box.north},${box.east});
);
out center 60;`;
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": "RestRoute/1.0 (https://restroute.ai)" },
    body: `data=${encodeURIComponent(query)}`,
    signal: AbortSignal.timeout(18000),
  });
  if (!response.ok) return [];
  const payload = (await response.json()) as {
    elements?: Array<{
      type: string;
      id: number;
      lat?: number;
      lon?: number;
      center?: { lat: number; lon: number };
      tags?: Record<string, string>;
    }>;
  };
  return (payload.elements || [])
    .map((element) => {
      const lat = element.lat ?? element.center?.lat;
      const lon = element.lon ?? element.center?.lon;
      const tags = element.tags || {};
      if (lat == null || lon == null) return null;
      const kind =
        tags.leisure === "dog_park"
          ? "Dog park"
          : tags.natural === "beach" || tags.leisure === "beach"
            ? "Beach"
            : tags.leisure === "playground"
              ? "Playground"
              : tags.tourism === "viewpoint"
                ? "Viewpoint"
                : tags.leisure === "park"
                  ? "Park"
                  : tags.amenity === "fuel"
                    ? "Fuel stop"
                    : tags.amenity === "charging_station"
                      ? "EV charging"
                      : "Rest area";
      return baseStop({
        id: `osm-${element.type}-${element.id}`,
        name: tags.name || kind,
        lat,
        lon,
        location: [tags["addr:city"], tags["addr:state"] || tags["addr:province"]].filter(Boolean).join(", ") || "Listed on the public map",
        region: regionOf(lat, lon, tags["addr:country"]),
        highway: tags.ref || kind.toUpperCase(),
        corridor: "All",
        amenities: amenitiesFromTags(tags),
        source: "osm",
        hours: tags.opening_hours,
        evNetwork: tags.amenity === "charging_station" ? tags.network || "Public charger" : undefined,
        tip: kind,
        tags: [kind, "Live"],
      });
    })
    .filter((stop): stop is Stop => Boolean(stop))
    .sort((a, b) => Number(b.amenities.includes("ev") || b.tags.includes("Rest area")) - Number(a.amenities.includes("ev") || a.tags.includes("Rest area")))
    .slice(0, 60);
}

async function nominatim(box: Box): Promise<Stop[]> {
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("limit", "15");
  url.searchParams.set("bounded", "1");
  url.searchParams.set("viewbox", `${box.west},${box.north},${box.east},${box.south}`);
  url.searchParams.set("amenity", "fuel");
  const response = await fetch(url, {
    headers: { "user-agent": "RestRoute/1.0 (https://restroute.ai)", accept: "application/json" },
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) return [];
  const payload = (await response.json()) as Array<{
    place_id?: number;
    name?: string;
    display_name?: string;
    lat?: string;
    lon?: string;
    address?: { city?: string; town?: string; state?: string; country_code?: string };
  }>;
  if (!Array.isArray(payload)) return [];
  return payload
    .map((place) => {
      const lat = Number(place.lat);
      const lon = Number(place.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
      const city = place.address?.city || place.address?.town || "";
      return baseStop({
        id: `osm-nominatim-${place.place_id || `${lat},${lon}`}`,
        name: place.name || "Fuel stop",
        lat,
        lon,
        location: [city, place.address?.state].filter(Boolean).join(", ") || place.display_name || "Listed on the public map",
        region: regionOf(lat, lon, place.address?.country_code),
        highway: "FUEL",
        corridor: "All",
        amenities: ["open", "fuel"],
        source: "osm",
        tip: "Updated from the public map",
        tags: ["Fuel", "Live"],
      });
    })
    .filter((stop): stop is Stop => Boolean(stop));
}

async function fromOpenStreetMap(box: Box): Promise<Stop[]> {
  for (const url of ["https://overpass-api.de/api/interpreter", "https://overpass.osm.ch/api/interpreter"]) {
    try {
      const stops = await overpass(url, box);
      if (stops.length) return stops;
    } catch {
      continue;
    }
  }
  return nominatim(box);
}

async function fromGoogle(box: Box, key: string): Promise<Stop[]> {
  const latitude = (box.north + box.south) / 2;
  const longitude = (box.east + box.west) / 2;
  const radius = Math.min(50000, Math.max(1000, kmBetween(box.south, box.west, box.north, box.east) * 500));
  const response = await fetch("https://places.googleapis.com/v1/places:searchNearby", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "X-Goog-Api-Key": key,
      "X-Goog-FieldMask":
        "places.id,places.displayName,places.formattedAddress,places.location,places.rating,places.userRatingCount,places.types,places.regularOpeningHours",
    },
    body: JSON.stringify({
      includedTypes: ["rest_stop", "gas_station", "electric_vehicle_charging_station"],
      maxResultCount: 15,
      locationRestriction: { circle: { center: { latitude, longitude }, radius } },
    }),
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) return [];
  const payload = (await response.json()) as {
    places?: Array<{
      id: string;
      displayName?: { text?: string };
      formattedAddress?: string;
      location?: { latitude?: number; longitude?: number };
      rating?: number;
      userRatingCount?: number;
      types?: string[];
      regularOpeningHours?: { openNow?: boolean };
    }>;
  };
  return (payload.places || [])
    .map((place) => {
      const lat = place.location?.latitude;
      const lon = place.location?.longitude;
      if (lat == null || lon == null || !place.displayName?.text) return null;
      const types = place.types || [];
      const amenities: Amenity[] = ["open"];
      if (types.includes("gas_station")) amenities.push("fuel");
      if (types.includes("electric_vehicle_charging_station")) amenities.push("ev");
      if (place.regularOpeningHours?.openNow) amenities.push("open");
      return baseStop({
        id: `google-${place.id}`,
        name: place.displayName.text,
        lat,
        lon,
        location: place.formattedAddress || "Google Maps",
        rating: place.rating || 0,
        reviews: place.userRatingCount || 0,
        amenities,
        source: "google",
        evNetwork: types.includes("electric_vehicle_charging_station") ? "Public charger" : undefined,
        tags: types.includes("electric_vehicle_charging_station") ? ["EV", "Live"] : ["Google", "Live"],
        clean: place.rating || 0,
        safety: place.rating || 0,
      });
    })
    .filter((stop): stop is Stop => Boolean(stop));
}

async function fromApple(box: Box, token: string): Promise<Stop[]> {
  const latitude = (box.north + box.south) / 2;
  const longitude = (box.east + box.west) / 2;
  const url = new URL("https://maps-api.apple.com/v1/search");
  url.searchParams.set("q", "rest area");
  url.searchParams.set("searchLocation", `${latitude},${longitude}`);
  url.searchParams.set("limit", "15");
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) return [];
  const payload = (await response.json()) as {
    results?: Array<{
      id?: string;
      name?: string;
      coordinate?: { latitude?: number; longitude?: number };
      formattedAddressLines?: string[];
      poiCategory?: string;
    }>;
  };
  return (payload.results || [])
    .map((place, index) => {
      const lat = place.coordinate?.latitude;
      const lon = place.coordinate?.longitude;
      if (lat == null || lon == null || !place.name) return null;
      return baseStop({
        id: `apple-${place.id || index}`,
        name: place.name,
        lat,
        lon,
        location: place.formattedAddressLines?.join(", ") || "Apple Maps",
        source: "apple",
        tip: "Apple Maps",
        tags: ["Apple", "Live"],
        amenities: place.poiCategory?.toLowerCase().includes("gas") ? ["open", "fuel"] : ["open"],
      });
    })
    .filter((stop): stop is Stop => Boolean(stop));
}

export async function loadLivePlaces(bounds: MapBounds): Promise<LivePlaces> {
  const box = clampBox(bounds);
  const googleKey = env("GOOGLE_MAPS_API_KEY");
  const appleToken = await appleMapsToken();
  const [osm, google, apple] = await Promise.all([
    fromOpenStreetMap(box).catch(() => [] as Stop[]),
    googleKey ? fromGoogle(box, googleKey).catch(() => [] as Stop[]) : Promise.resolve([] as Stop[]),
    appleToken ? fromApple(box, appleToken).catch(() => [] as Stop[]) : Promise.resolve([] as Stop[]),
  ]);
  const seen = new Set<string>();
  const stops = [...apple, ...google, ...osm].filter((stop) => {
    const key = `${stop.name.toLowerCase()}@${stop.lat.toFixed(3)},${stop.lon.toFixed(3)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const sources: LivePlaces["sources"] = [];
  if (osm.length) sources.push("osm");
  if (google.length) sources.push("google");
  if (apple.length) sources.push("apple");
  const missing: LivePlaces["missing"] = [];
  if (!googleKey) missing.push("google");
  if (!appleMapsConfigured()) missing.push("apple");
  return { stops, sources, missing, updatedAt: new Date().toISOString() };
}

const KIND_LINES: Record<string, string[]> = {
  fuel: ['node["amenity"="fuel"]', 'way["amenity"="fuel"]'],
  food: ['node["amenity"~"cafe|restaurant|fast_food"]'],
  ev: ['node["amenity"="charging_station"]'],
  beach: ['node["natural"="beach"]', 'way["natural"="beach"]'],
  dogpark: ['node["leisure"="dog_park"]', 'way["leisure"="dog_park"]'],
  park: ['node["leisure"="park"]', 'way["leisure"="park"]'],
  playground: ['node["leisure"="playground"]', 'way["leisure"="playground"]'],
  scenic: ['node["tourism"="viewpoint"]'],
  picnic: ['node["tourism"="picnic_site"]'],
  pet: ['node["leisure"="dog_park"]'],
  rv: ['node["tourism"="caravan_site"]'],
  dump: ['node["amenity"="sanitary_dump_station"]'],
  showers: ['node["amenity"="shower"]'],
};

export async function searchByKinds(lat: number, lon: number, kinds: string[]): Promise<Stop[]> {
  const box = { south: lat - 0.45, west: lon - 0.6, north: lat + 0.45, east: lon + 0.6 };
  const area = `(${box.south},${box.west},${box.north},${box.east})`;
  const lines = kinds.flatMap((kind) => (KIND_LINES[kind] || []).map((line) => `${line}${area};`));
  if (!lines.length) return [];
  const query = `[out:json][timeout:12];(${lines.join("\n")});out center 40;`;
  const response = await fetch("https://overpass-api.de/api/interpreter", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": "RestRoute/1.0 (https://restroute.ai)" },
    body: `data=${encodeURIComponent(query)}`,
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) return [];
  const payload = (await response.json()) as {
    elements?: Array<{ type: string; id: number; lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Record<string, string> }>;
  };
  return (payload.elements || [])
    .map((element) => {
      const pointLat = element.lat ?? element.center?.lat;
      const pointLon = element.lon ?? element.center?.lon;
      const tags = element.tags || {};
      if (pointLat == null || pointLon == null) return null;
      const amenities = amenitiesFromTags(tags);
      for (const kind of kinds) {
        if (kind === "food") amenities.push("food");
        if (kind === "beach") amenities.push("beach");
        if (kind === "dogpark") amenities.push("dogpark", "pet");
        if (kind === "park") amenities.push("park");
        if (kind === "playground") amenities.push("playground");
        if (kind === "scenic") amenities.push("scenic");
        if (kind === "picnic") amenities.push("picnic");
        if (kind === "rv") amenities.push("rv");
        if (kind === "dump") amenities.push("dump");
        if (kind === "showers") amenities.push("showers");
        if (kind === "fuel") amenities.push("fuel");
        if (kind === "ev") amenities.push("ev");
      }
      return baseStop({
        id: `find-${element.type}-${element.id}`,
        name:
          tags.name ||
          (tags.natural === "beach" || tags.leisure === "beach"
            ? "Beach"
            : tags.leisure === "dog_park"
              ? "Dog park"
              : tags.leisure === "playground"
                ? "Playground"
                : tags.tourism === "viewpoint"
                  ? "Viewpoint"
                  : tags.leisure === "park"
                    ? "Park"
                    : tags.amenity === "fuel"
                      ? "Fuel"
                      : tags.amenity === "charging_station"
                        ? "EV charging"
                        : "Place"),
        lat: pointLat,
        lon: pointLon,
        location: [tags["addr:city"], tags["addr:state"] || tags["addr:province"]].filter(Boolean).join(", ") || "Near this map",
        source: "osm",
        amenities: [...new Set(amenities)],
        tags: ["Filter match", "Live"],
        tip: "Loaded for the filters you chose",
        highway: (tags.ref || "NEARBY").toUpperCase(),
      });
    })
    .filter((stop): stop is Stop => Boolean(stop))
    .slice(0, 40);
}

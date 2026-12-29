import { kmBetween, readableName, wheelchairAccess, type Amenity, type Region, type Stop } from "@/data/stops";
import { appleMapsConfigured, appleMapsToken } from "@/lib/apple-maps-token.server";
import { env } from "@/lib/env.server";
import { GeoIndex, decodeGeohash, geohashRing } from "@/lib/geo-index";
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

function photoFromTags(tags: Record<string, string>) {
  const direct = tags.image || tags["image:url"] || "";
  if (/^https?:\/\//i.test(direct)) return direct;
  const file = (tags.wikimedia_commons || "").replace(/^file:/i, "").trim();
  if (!file || file.includes("\n")) return "";
  return `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=800`;
}

function yes(tags: Record<string, string>, key: string) {
  const value = (tags[key] || "").toLowerCase();
  return value === "yes" || value === "only";
}

function placeIsGone(tags: Record<string, string>) {
  const flagged = (value?: string) => (value || "").toLowerCase() === "yes";
  if (flagged(tags.disused) || flagged(tags.abandoned) || flagged(tags.demolished) || flagged(tags.ruins)) return true;
  if (tags["disused:amenity"] || tags["abandoned:amenity"] || tags["was:amenity"] || tags["demolished:amenity"]) return true;
  const hours = (tags.opening_hours || "").trim().toLowerCase();
  if (hours === "closed" || hours === "off") return true;
  const end = tags.end_date || "";
  const today = new Date().toISOString().slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(end) && end < today) return true;
  if (/^\d{4}$/.test(end) && Number(end) < new Date().getFullYear()) return true;
  return false;
}

const DIET_KEYS: Record<string, string[]> = {
  "gluten-free": ["diet:gluten_free"],
  "dairy-free": ["diet:dairy_free", "diet:lactose_free"],
  vegetarian: ["diet:vegetarian"],
  vegan: ["diet:vegan"],
  "nut-free": ["diet:nut_free", "diet:peanut_free"],
  halal: ["diet:halal"],
};

function dietsFrom(tags: Record<string, string>) {
  return Object.entries(DIET_KEYS)
    .filter(([, keys]) => keys.some((key) => yes(tags, key)))
    .map(([id]) => id);
}

function amenitiesFromTags(tags: Record<string, string>): Amenity[] {
  const list: Amenity[] = ["open"];
  if (yes(tags, "toilets") || tags.amenity === "toilets" || tags.highway === "rest_area" || tags.highway === "services") list.push("restroom");
  const food = tags.amenity === "restaurant" || tags.amenity === "fast_food" || tags.amenity === "cafe" || tags.amenity === "food_court" || tags.food === "yes";
  if (wheelchairAccess(tags)) list.push("accessible");
  if (yes(tags, "heated") || yes(tags, "heating")) list.push("heated");
  if (tags.fee === "no") list.push("free");
  if (yes(tags, "changing_table")) list.push("changing", "family");
  if (food && (yes(tags, "kids_area") || yes(tags, "highchair") || yes(tags, "changing_table") || yes(tags, "playground"))) list.push("familyeats");
  if (yes(tags, "shower")) list.push("showers");
  const net = (tags.internet_access || "").toLowerCase();
  if (yes(tags, "wifi") || net === "yes" || net === "wlan" || net === "wifi") list.push("wifi");
  if (tags.amenity === "fuel" || tags.fuel) list.push("fuel");
  if (food) list.push("food");
  if (tags.amenity === "charging_station" || tags.charging_station) list.push("ev");
  if (tags.hgv === "yes" || tags.hgv === "designated" || tags.truck === "yes") list.push("truck");
  if (tags.motorhome === "yes" || tags.caravan === "yes" || tags.tourism === "camp_site" || tags.tourism === "caravan_site") list.push("rv");
  if (tags.dog === "yes" || tags.pet === "yes" || tags.leisure === "dog_park") list.push("pet");
  if (tags.leisure === "dog_park") list.push("dogpark");
  if (tags.natural === "beach" || tags.leisure === "beach") list.push("beach");
  if (tags.leisure === "playground") list.push("playground");
  if (tags.tourism === "viewpoint") list.push("scenic");
  if (tags.leisure === "park") list.push("park");
  if (yes(tags, "picnic_table") || tags.leisure === "picnic_table" || tags.leisure === "picnic_site" || tags.tourism === "picnic_site") list.push("picnic");
  if (yes(tags, "sanitary_dump_station")) list.push("dump");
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
  node["leisure"="picnic_site"](${box.south},${box.west},${box.north},${box.east});
  way["leisure"="picnic_site"](${box.south},${box.west},${box.north},${box.east});
  node["tourism"="viewpoint"](${box.south},${box.west},${box.north},${box.east});
  node["sanitary_dump_station"="yes"](${box.south},${box.west},${box.north},${box.east});
  way["sanitary_dump_station"="yes"](${box.south},${box.west},${box.north},${box.east});
);
out center 100;`;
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
      if (lat == null || lon == null || placeIsGone(tags)) return null;
      const kind =
        tags.leisure === "dog_park"
          ? "Dog park"
          : tags.natural === "beach" || tags.leisure === "beach"
            ? "Beach"
            : tags.leisure === "playground"
              ? "Playground"
              : tags.leisure === "picnic_site"
                ? "Picnic site"
                : tags.sanitary_dump_station === "yes"
                  ? "Dump station"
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
        name: readableName(tags.name, tags.brand, tags.operator) || kind,
        lat,
        lon,
        location: [tags["addr:city"], tags["addr:state"] || tags["addr:province"]].filter(Boolean).join(", ") || "Listed on the public map",
        region: regionOf(lat, lon, tags["addr:country"]),
        highway: tags.ref || kind.toUpperCase(),
        corridor: "All",
        amenities: amenitiesFromTags(tags),
        image: photoFromTags(tags),
        source: "osm",
        hours: tags.opening_hours,
        diets: dietsFrom(tags),
        evNetwork: tags.amenity === "charging_station" ? tags.network || "Public charger" : undefined,
        tip: kind,
        tags: [kind, "Live"],
      });
    })
    .filter((stop): stop is Stop => Boolean(stop))
    .sort((a, b) => Number(b.amenities.includes("ev") || b.tags.includes("Rest area")) - Number(a.amenities.includes("ev") || a.tags.includes("Rest area")))
    .slice(0, 100);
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
  for (const url of ["https://overpass.openstreetmap.fr/api/interpreter", "https://overpass-api.de/api/interpreter", "https://overpass.osm.ch/api/interpreter"]) {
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
        "places.id,places.displayName,places.formattedAddress,places.location,places.rating,places.userRatingCount,places.types,places.regularOpeningHours,places.photos.name",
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
      photos?: Array<{ name?: string }>;
    }>;
  };
  const places = payload.places || [];
  const photos = new Map<string, string>();
  await Promise.all(
    places.slice(0, 8).map(async (place) => {
      const photoName = place.photos?.[0]?.name;
      if (!photoName) return;
      try {
        const photo = await fetch(`https://places.googleapis.com/v1/${photoName}/media?maxHeightPx=480&skipHttpRedirect=true`, {
          headers: { "X-Goog-Api-Key": key },
          signal: AbortSignal.timeout(8000),
        });
        if (!photo.ok) return;
        const body = (await photo.json()) as { photoUri?: string };
        if (body.photoUri) photos.set(place.id, body.photoUri);
      } catch {
        return;
      }
    }),
  );
  return places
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
        image: photos.get(place.id) || "",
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
  const lat = (box.north + box.south) / 2;
  const lon = (box.east + box.west) / 2;
  const googleKey = env("GOOGLE_MAPS_API_KEY");
  const appleToken = await appleMapsToken();
  const [osm, google, apple] = await Promise.all([
    searchByKinds(lat, lon, ["rest", "fuel", "food"], box, "ca,us", [
      { lat: box.south + (box.north - box.south) * 0.25, lon },
      { lat, lon },
      { lat: box.north - (box.north - box.south) * 0.25, lon },
    ]).catch(() => [] as Stop[]),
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

const ESRI_CATEGORY: Record<string, string> = {
  fuel: "Gas Station",
  food: "Restaurant",
  beach: "Beach",
  park: "Park",
  rv: "Campground",
};

const ESRI_TEXT: Record<string, string> = {
  fuel: "gas station",
  food: "restaurant",
  ev: "ev charging station",
  beach: "beach",
  dogpark: "dog park",
  park: "park",
  playground: "playground",
  scenic: "viewpoint",
  picnic: "picnic area",
  pet: "dog park",
  rv: "campground",
  dump: "dump station",
  showers: "rest area",
  wifi: "cafe",
  truck: "truck stop",
  rest: "rest area",
};

async function esriSearch(lat: number, lon: number, kind: string, query: { category?: string; text?: string }, maxKm = 30): Promise<Stop[]> {
  const url = new URL("https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates");
  url.searchParams.set("f", "json");
  url.searchParams.set("location", `${lon},${lat}`);
  url.searchParams.set("maxLocations", "12");
  url.searchParams.set("outFields", "PlaceName,Place_addr");
  if (query.category) url.searchParams.set("category", query.category);
  if (query.text) url.searchParams.set("singleLine", query.text);
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) return [];
    const payload = (await response.json()) as {
      candidates?: Array<{ address?: string; location?: { x: number; y: number } }>;
    };
    return (payload.candidates || [])
      .map((candidate) => {
        const pointLat = candidate.location?.y;
        const pointLon = candidate.location?.x;
        if (pointLat == null || pointLon == null) return null;
        if (kmBetween(lat, lon, pointLat, pointLon) > maxKm) return null;
        const address = candidate.address || query.text || kind;
        const name = address.split(",")[0]?.trim() || kind;
        const rest = kind === "rest";
        return baseStop({
          id: `find-${kind}-${pointLat.toFixed(4)}-${pointLon.toFixed(4)}`,
          name,
          lat: pointLat,
          lon: pointLon,
          location: address,
          source: "osm",
          amenities: rest ? ["open"] : [kind as Amenity, "open"],
          tags: rest ? ["Rest area", "Live"] : [query.category || query.text || kind, "Live"],
          tip: query.category || query.text || kind,
          highway: rest ? "REST AREA" : (query.category || query.text || kind).toUpperCase(),
        });
      })
      .filter((stop): stop is Stop => Boolean(stop));
  } catch {
    return [];
  }
}

function stopsAlong(points: { lat: number; lon: number }[]) {
  if (points.length <= 2) return points;
  const maxCenters = 8;
  let total = 0;
  const walked = [0];
  for (let index = 1; index < points.length; index += 1) {
    total += kmBetween(points[index - 1].lat, points[index - 1].lon, points[index].lat, points[index].lon);
    walked.push(total);
  }
  const picked: { lat: number; lon: number }[] = [];
  for (let index = 0; index < maxCenters; index += 1) {
    const target = (total * index) / (maxCenters - 1);
    let at = walked.findIndex((value) => value >= target);
    if (at < 0) at = points.length - 1;
    const point = points[at];
    const prev = picked[picked.length - 1];
    if (!prev || kmBetween(prev.lat, prev.lon, point.lat, point.lon) > 8) picked.push(point);
  }
  return picked;
}

function boxPad(centers: { lat: number; lon: number }[]) {
  let span = 0;
  for (let index = 1; index < centers.length; index += 1) {
    span = Math.max(span, kmBetween(centers[index - 1].lat, centers[index - 1].lon, centers[index].lat, centers[index].lon));
  }
  const latPad = Math.min(0.85, Math.max(0.2, (span / 111) * 0.55));
  const lonPad = Math.min(1.15, latPad * 1.35);
  return { latPad, lonPad };
}

function centersInBox(lat: number, lon: number, box?: { south: number; west: number; north: number; east: number }) {
  const area = box ?? { south: lat - 0.4, north: lat + 0.4, west: lon - 0.5, east: lon + 0.5 };
  const midLat = (area.north + area.south) / 2;
  const midLon = (area.east + area.west) / 2;
  return [{ lat: midLat, lon: midLon }];
}

const KIND_FILTER: Record<string, string[]> = {
  rest: ['["highway"="rest_area"]', '["highway"="services"]'],
  fuel: ['["amenity"="fuel"]'],
  food: ['["amenity"~"^(restaurant|fast_food|cafe)$"]'],
  ev: ['["amenity"="charging_station"]'],
  picnic: ['["leisure"="picnic_site"]', '["tourism"="picnic_site"]'],
  dump: ['["sanitary_dump_station"="yes"]'],
  dogpark: ['["leisure"="dog_park"]'],
  pet: ['["leisure"="dog_park"]'],
  park: ['["leisure"="park"]["name"]'],
  playground: ['["leisure"="playground"]'],
  scenic: ['["tourism"="viewpoint"]'],
  beach: ['["natural"="beach"]'],
  showers: ['["shower"="yes"]'],
  wifi: ['["internet_access"]'],
  truck: ['["hgv"~"yes|designated"]'],
  rv: ['["tourism"="camp_site"]', '["tourism"="caravan_site"]'],
  changing: ['["changing_table"="yes"]'],
  family: ['["changing_table"="yes"]'],
  familyeats: [
    '["amenity"~"^(restaurant|fast_food|cafe)$"]["kids_area"="yes"]',
    '["amenity"~"^(restaurant|fast_food|cafe)$"]["highchair"="yes"]',
    '["amenity"~"^(restaurant|fast_food|cafe)$"]["changing_table"="yes"]',
  ],
  heated: ['["heated"="yes"]', '["heating"="yes"]'],
  accessible: [
    '["highway"~"^(rest_area|services)$"]["wheelchair"~"^(yes|designated)$"]',
    '["highway"~"^(rest_area|services)$"]["toilets:wheelchair"~"^(yes|designated)$"]',
    '["amenity"~"^(toilets|fuel|restaurant|fast_food|cafe|charging_station)$"]["wheelchair"~"^(yes|designated)$"]',
    '["amenity"~"^(toilets|fuel|restaurant|fast_food|cafe|charging_station)$"]["toilets:wheelchair"~"^(yes|designated)$"]',
    '["leisure"~"^(picnic_site|park)$"]["wheelchair"~"^(yes|designated)$"]',
  ],
  free: ['["fee"="no"]'],
  clean: ['["highway"="rest_area"]', '["highway"="services"]'],
  safety: ['["highway"="rest_area"]', '["highway"="services"]'],
  open: ['["highway"="rest_area"]', '["highway"="services"]'],
  restroom: ['["amenity"="toilets"]', '["toilets"="yes"]', '["highway"="rest_area"]', '["highway"="services"]'],
  "gluten-free": ['["amenity"~"^(restaurant|fast_food|cafe)$"]["diet:gluten_free"~"yes|only"]'],
  "dairy-free": ['["amenity"~"^(restaurant|fast_food|cafe)$"]["diet:dairy_free"~"yes|only"]', '["amenity"~"^(restaurant|fast_food|cafe)$"]["diet:lactose_free"~"yes|only"]'],
  vegetarian: ['["amenity"~"^(restaurant|fast_food|cafe)$"]["diet:vegetarian"~"yes|only"]'],
  vegan: ['["amenity"~"^(restaurant|fast_food|cafe)$"]["diet:vegan"~"yes|only"]'],
  "nut-free": ['["amenity"~"^(restaurant|fast_food|cafe)$"]["diet:nut_free"~"yes|only"]', '["amenity"~"^(restaurant|fast_food|cafe)$"]["diet:peanut_free"~"yes|only"]'],
  halal: ['["amenity"~"^(restaurant|fast_food|cafe)$"]["diet:halal"~"yes|only"]'],
};

function hasKind(stop: Stop, kind: string) {
  if (kind === "rest" || kind === "clean" || kind === "safety" || kind === "open") return stop.tags.includes("Rest area");
  if (kind === "restroom") return stop.amenities.includes("restroom") || stop.tags.includes("Rest area");
  if (stop.diets?.includes(kind)) return true;
  return stop.amenities.includes(kind as Amenity);
}

function elementToStop(
  element: { type: string; id: number; lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Record<string, string> },
  kinds: string[],
): Stop | null {
  const lat = element.lat ?? element.center?.lat;
  const lon = element.lon ?? element.center?.lon;
  const tags = element.tags || {};
  if (lat == null || lon == null || placeIsGone(tags)) return null;
  const amenities = amenitiesFromTags(tags);
  const diets = dietsFrom(tags);
  const rest = tags.highway === "rest_area" || tags.highway === "services";
  const labels: Record<string, string> = {
    rest: "Rest area",
    picnic: "Picnic site",
    fuel: "Fuel stop",
    food: "Food stop",
    ev: "EV charging",
    dump: "Dump station",
    dogpark: "Dog park",
    pet: "Pet area",
    park: "Park",
    playground: "Playground",
    scenic: "Viewpoint",
    beach: "Beach",
    showers: "Showers",
    wifi: "Wi-Fi",
    truck: "Truck stop",
    rv: "RV stop",
    changing: "Changing station",
    family: "Family washroom",
    familyeats: "Family friendly",
    heated: "Heated",
    accessible: "Accessible stop",
  };
  const matched = kinds.find((kind) => (kind === "rest" ? rest : diets.includes(kind) || amenities.includes(kind as Amenity)));
  const name = readableName(tags.name, tags.brand, tags.operator) || (matched ? labels[matched] : "") || (rest ? "Rest area" : "Stop");
  return baseStop({
    id: `osm-${element.type}-${element.id}`,
    name,
    lat,
    lon,
    location: [tags["addr:city"], tags["addr:state"] || tags["addr:province"]].filter(Boolean).join(", ") || "Listed on the public map",
    region: regionOf(lat, lon, tags["addr:country"]),
    highway: tags.ref || (rest ? "REST AREA" : (tags.brand || name).toUpperCase()),
    amenities,
    image: photoFromTags(tags),
    source: "osm",
    hours: tags.opening_hours,
    diets,
    evNetwork: tags.network || tags.brand,
    tip: [tags.brand, tags.operator, diets.join(", ")].filter(Boolean).join(" · ") || name,
    tags: ["Live", ...(rest ? ["Rest area"] : []), ...amenities.filter((amenity) => amenity !== "open")],
  });
}

async function overpassAt(center: { lat: number; lon: number }, kinds: string[]): Promise<Stop[]> {
  const selectors = kinds.flatMap((kind) => KIND_FILTER[kind] || []);
  if (!selectors.length) return [];
  const latPad = 0.28;
  const lonPad = 0.38;
  const area = `(${(center.lat - latPad).toFixed(3)},${(center.lon - lonPad).toFixed(3)},${(center.lat + latPad).toFixed(3)},${(center.lon + lonPad).toFixed(3)})`;
  const clauses = selectors.flatMap((selector) => [`node${selector}${area};`, `way${selector}${area};`]);
  const query = `[out:json][timeout:8];(${clauses.join("")});out center 20;`;
  const response = await fetch("https://overpass.openstreetmap.fr/api/interpreter", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": "RestRoute/1.0 (https://restroute.ai)" },
    body: `data=${encodeURIComponent(query)}`,
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) return [];
  const payload = (await response.json()) as {
    elements?: Array<{ type: string; id: number; lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Record<string, string> }>;
  };
  return (payload.elements || [])
    .map((element) => elementToStop(element, kinds))
    .filter((stop): stop is Stop => Boolean(stop))
    .filter((stop) => kmBetween(center.lat, center.lon, stop.lat, stop.lon) <= 45);
}

function pickSpread(group: Stop[]) {
  const rest = group.filter((stop) => stop.tags.includes("Rest area")).slice(0, 3);
  const fuel = group.filter((stop) => stop.amenities.includes("fuel") && !rest.some((item) => item.id === stop.id)).slice(0, 3);
  const other = group.filter((stop) => !rest.some((item) => item.id === stop.id) && !fuel.some((item) => item.id === stop.id)).slice(0, 4);
  return [...rest, ...fuel, ...other];
}

async function overpassForKinds(centers: { lat: number; lon: number }[], kinds: string[]): Promise<Stop[]> {
  if (!kinds.length || !centers.length) return [];
  const groups = await Promise.all(centers.slice(0, 5).map((center) => overpassAt(center, kinds).catch(() => [] as Stop[])));
  const index = new GeoIndex<Stop>();
  for (const group of groups) index.addAll(group);
  const seen = new Set<string>();
  const merged: Stop[] = [];
  for (const center of centers.slice(0, 5)) {
    for (const stop of index.nearest(center.lat, center.lon, 8, 45, kmBetween)) {
      if (seen.has(stop.id)) continue;
      seen.add(stop.id);
      merged.push(stop);
    }
  }
  return merged.length ? merged : groups.flatMap((group) => pickSpread(group));
}

async function overpassNear(center: { lat: number; lon: number }, kinds: string[], radiusKm: number): Promise<Stop[]> {
  const selectors = kinds.flatMap((kind) => KIND_FILTER[kind] || []);
  if (!selectors.length) return [];
  const radius = Math.round(Math.min(70, Math.max(3, radiusKm)) * 1000);
  const around = `(around:${radius},${center.lat.toFixed(5)},${center.lon.toFixed(5)})`;
  const clauses = selectors.flatMap((selector) => [`node${selector}${around};`, `way${selector}${around};`]);
  const query = `[out:json][timeout:12];(${clauses.join("")});out center 60;`;
  const response = await fetch("https://overpass.openstreetmap.fr/api/interpreter", {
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
    .map((element) => elementToStop(element, kinds))
    .filter((stop): stop is Stop => Boolean(stop))
    .filter((stop) => kmBetween(center.lat, center.lon, stop.lat, stop.lon) <= radiusKm + 1)
    .sort((a, b) => kmBetween(center.lat, center.lon, a.lat, a.lon) - kmBetween(center.lat, center.lon, b.lat, b.lon));
}

const CELL_TTL_MS = 5 * 60 * 1000;
const cellCache = new Map<string, { at: number; stops: Stop[] }>();

function cellKey(cell: string, kinds: string[]) {
  return `${cell}|${[...kinds].sort().join(",")}`;
}

function cellContains(cell: string, lat: number, lon: number) {
  const box = decodeGeohash(cell);
  return lat >= box.south && lat <= box.north && lon >= box.west && lon <= box.east;
}

async function overpassCells(cells: string[], kinds: string[]): Promise<Stop[]> {
  const selectors = kinds.flatMap((kind) => KIND_FILTER[kind] || []);
  if (!selectors.length || !cells.length) return [];
  const groups = cells.map((cell, index) => {
    const box = decodeGeohash(cell);
    const bbox = `(${box.south.toFixed(5)},${box.west.toFixed(5)},${box.north.toFixed(5)},${box.east.toFixed(5)})`;
    const body = selectors.flatMap((selector) => [`node${selector}${bbox};`, `way${selector}${bbox};`]).join("");
    return `(${body})->.c${index};.c${index} out center 25;`;
  });
  const query = `[out:json][timeout:14];${groups.join("")}`;
  const response = await fetch("https://overpass.openstreetmap.fr/api/interpreter", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": "RestRoute/1.0 (https://restroute.ai)" },
    body: `data=${encodeURIComponent(query)}`,
    signal: AbortSignal.timeout(14000),
  });
  if (!response.ok) throw new Error("cell index unavailable");
  const payload = (await response.json()) as {
    elements?: Array<{ type: string; id: number; lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Record<string, string> }>;
  };
  return (payload.elements || []).map((element) => elementToStop(element, kinds)).filter((stop): stop is Stop => Boolean(stop));
}

async function loadGeohashCells(cells: string[], kinds: string[]): Promise<Stop[]> {
  const now = Date.now();
  const missing: string[] = [];
  const stops: Stop[] = [];
  for (const cell of cells) {
    const hit = cellCache.get(cellKey(cell, kinds));
    if (hit && now - hit.at < CELL_TTL_MS) stops.push(...hit.stops);
    else missing.push(cell);
  }
  const chunks: string[][] = [];
  for (let index = 0; index < missing.length; index += 8) chunks.push(missing.slice(index, index + 8));
  await Promise.all(
    chunks.map(async (chunk) => {
      let found: Stop[] = [];
      try {
        found = await overpassCells(chunk, kinds);
      } catch {
        return;
      }
      const buckets = new Map<string, Stop[]>(chunk.map((cell) => [cell, []]));
      for (const stop of found) {
        const owner = chunk.find((cell) => cellContains(cell, stop.lat, stop.lon));
        if (owner) buckets.get(owner)?.push(stop);
        stops.push(stop);
      }
      const stamped = Date.now();
      for (const [cell, list] of buckets) cellCache.set(cellKey(cell, kinds), { at: stamped, stops: list });
    }),
  );
  return stops;
}

async function searchNearest(lat: number, lon: number, kinds: string[], country: string): Promise<Stop[]> {
  const origin = { lat, lon };
  const index = new GeoIndex<Stop>();
  index.addAll(await loadGeohashCells(geohashRing(lat, lon, 5, 1), kinds).catch(() => [] as Stop[]));
  let ranked = index.nearest(lat, lon, 40, 30, kmBetween, (stop) => inCountry(stop, country));
  if (ranked.length < 5) {
    index.addAll(await loadGeohashCells(geohashRing(lat, lon, 5, 2), kinds).catch(() => [] as Stop[]));
    ranked = index.nearest(lat, lon, 40, 40, kmBetween, (stop) => inCountry(stop, country));
  }
  const closest = ranked[0] ? kmBetween(origin.lat, origin.lon, ranked[0].lat, ranked[0].lon) : Number.POSITIVE_INFINITY;
  if (ranked.length >= 8 && closest <= 12) return ranked;
  const wide = await overpassNear(origin, kinds, closest <= 12 ? 20 : 30).catch(() => [] as Stop[]);
  const needed = kinds.filter((kind) => !ranked.some((stop) => hasKind(stop, kind)) && !wide.some((stop) => hasKind(stop, kind)));
  const fallback =
    needed.length
      ? (
          await Promise.all(
            needed.slice(0, 2).map(async (kind) => {
              const category = ESRI_CATEGORY[kind];
              const found = category ? await esriSearch(lat, lon, kind, { category }, 40) : [];
              return found.length ? found : esriSearch(lat, lon, kind, { text: ESRI_TEXT[kind] || kind }, 40);
            }),
          )
        ).flat()
      : [];
  index.addAll([...wide, ...fallback]);
  return index.nearest(lat, lon, 40, 70, kmBetween, (stop) => inCountry(stop, country));
}

function inCountry(stop: Stop, country: string) {
  if (country === "ca") return stop.region === "Canada";
  if (country === "us") return stop.region === "USA";
  return stop.region === "Canada" || stop.region === "USA";
}

export async function searchByKinds(
  lat: number,
  lon: number,
  kinds: string[],
  box?: { south: number; west: number; north: number; east: number },
  country = "ca,us",
  points: { lat: number; lon: number }[] = [],
): Promise<Stop[]> {
  const requested = kinds.filter((kind) => KIND_FILTER[kind] || ESRI_TEXT[kind]).slice(0, 6);
  const chosen = requested.length ? requested : points.length > 1 ? ["rest", "fuel", "food"] : [];
  if (!chosen.length) return [];
  if (points.length <= 1) return searchNearest(lat, lon, chosen, country);
  const centers = (points.length > 1 ? stopsAlong(points) : centersInBox(lat, lon, box)).slice(0, 5);
  const fromMap = await overpassForKinds(centers, chosen);
  const needed = chosen.filter((kind) => !fromMap.some((stop) => hasKind(stop, kind)));
  const fallback =
    fromMap.length < 3 && needed.length
      ? (
          await Promise.all(
            needed.slice(0, 2).flatMap((kind) =>
              centers.slice(0, 3).map(async (center) => {
                const category = ESRI_CATEGORY[kind];
                const found = category ? await esriSearch(center.lat, center.lon, kind, { category }, 30) : [];
                return found.length ? found : esriSearch(center.lat, center.lon, kind, { text: ESRI_TEXT[kind] || kind }, 30);
              }),
            ),
          )
        ).flat()
      : [];
  const seen = new Set<string>();
  return [...fromMap, ...fallback]
    .filter((stop) => {
      if (country === "ca" && stop.region !== "Canada") return false;
      if (country === "us" && stop.region !== "USA") return false;
      if (stop.region !== "Canada" && stop.region !== "USA") return false;
      if (seen.has(stop.id)) return false;
      seen.add(stop.id);
      return true;
    })
    .slice(0, 60);
}
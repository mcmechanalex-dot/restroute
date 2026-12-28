import { kmBetween, readableName, wheelchairAccess, type Amenity, type Stop } from "@/data/stops";
import type { DietId, TripConditions, TripIdea, TripPlan, TripRequest } from "@/lib/trip-plan";

type Place = { lat: number; lon: number; label: string };
type Box = { south: number; west: number; north: number; east: number };

const NEED_FILTER: Record<string, string> = {
  fuel: '["amenity"="fuel"]',
  food: '["amenity"~"^(restaurant|fast_food|cafe)$"]',
  ev: '["amenity"="charging_station"]',
  picnic: '["leisure"="picnic_site"]',
  dump: '["sanitary_dump_station"="yes"]',
  dogpark: '["leisure"="dog_park"]',
  pet: '["leisure"="dog_park"]',
  park: '["leisure"="park"]["name"]',
  playground: '["leisure"="playground"]',
  scenic: '["tourism"="viewpoint"]',
  beach: '["natural"="beach"]',
  changing: '["changing_table"="yes"]',
  family: '["changing_table"="yes"]',
  familyeats: '["amenity"~"^(restaurant|fast_food|cafe)$"]["kids_area"="yes"]',
  heated: '["heated"="yes"]',
  showers: '["shower"="yes"]',
  truck: '["hgv"~"yes|designated"]',
  rv: '["tourism"="camp_site"]',
};

const DIET_TAGS: Record<DietId, string[]> = {
  "gluten-free": ["diet:gluten_free"],
  vegan: ["diet:vegan"],
  vegetarian: ["diet:vegetarian"],
  "dairy-free": ["diet:dairy_free", "diet:lactose_free"],
  halal: ["diet:halal"],
  "nut-free": ["diet:nut_free", "diet:peanut_free"],
};

function dietsFrom(tags: Record<string, string>): string[] {
  return (Object.entries(DIET_TAGS) as Array<[DietId, string[]]>)
    .filter(([, keys]) => keys.some((key) => tags[key] === "yes" || tags[key] === "only"))
    .map(([id]) => id);
}

function toStop(partial: Pick<Stop, "id" | "name" | "lat" | "lon" | "location"> & Partial<Stop>): Stop {
  return {
    highway: partial.highway || "ON THE WAY",
    corridor: "All",
    region: partial.region || (partial.lat > 49 ? "Canada" : "USA"),
    rating: partial.rating ?? 0,
    reviews: partial.reviews ?? 0,
    tags: partial.tags || ["Live"],
    amenities: partial.amenities || ["open"],
    image: "",
    safety: 0,
    clean: 0,
    confidence: "medium",
    source: "osm",
    ...partial,
  };
}

export async function geocodePlace(query: string): Promise<Place | null> {
  if (!query) return null;
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("q", query);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("limit", "1");
  url.searchParams.set("countrycodes", "ca,us");
  const response = await fetch(url, {
    headers: { "user-agent": "RestRoute/1.0 (https://restroute.ai)", accept: "application/json" },
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) return null;
  const payload = (await response.json()) as Array<{ lat?: string; lon?: string; display_name?: string }>;
  const hit = Array.isArray(payload) ? payload[0] : undefined;
  const lat = Number(hit?.lat);
  const lon = Number(hit?.lon);
  if (!hit || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const short = hit.display_name?.split(",").slice(0, 2).join(",").trim();
  return { lat, lon, label: short || query };
}

function boxesBetween(start: Place, dest: Place | null): Box[] {
  const end = dest ?? start;
  const steps = dest ? 3 : 1;
  const boxes: Box[] = [];
  for (let index = 0; index < steps; index += 1) {
    const t = steps === 1 ? 0 : index / (steps - 1);
    const lat = start.lat + (end.lat - start.lat) * t;
    const lon = start.lon + (end.lon - start.lon) * t;
    boxes.push({ south: lat - 0.4, north: lat + 0.4, west: lon - 0.5, east: lon + 0.5 });
  }
  return boxes;
}

async function placesAlong(boxes: Box[], diets: DietId[], needs: string[]): Promise<Stop[]> {
  const parts = boxes.flatMap((box) => {
    const area = `(${box.south},${box.west},${box.north},${box.east})`;
    const dietNodes = diets.flatMap((diet) => DIET_TAGS[diet].map((key) => `node["amenity"~"cafe|restaurant|fast_food"]["${key}"~"yes|only"]${area};`));
    const needNodes = needs.flatMap((need) => {
      const selector = NEED_FILTER[need];
      if (!selector) return [];
      return [`node${selector}${area};`, `way${selector}${area};`];
    });
    return [
      `node["highway"="rest_area"]${area};`,
      `way["highway"="rest_area"]${area};`,
      `node["highway"="services"]${area};`,
      `way["highway"="services"]${area};`,
      `node["amenity"="fuel"]${area};`,
      `node["amenity"="charging_station"]${area};`,
      `node["amenity"~"cafe|restaurant|fast_food"]${area};`,
      `node["leisure"="picnic_site"]${area};`,
      `node["sanitary_dump_station"="yes"]${area};`,
      ...dietNodes,
      ...needNodes,
    ];
  });
  const query = `[out:json][timeout:22];(${parts.join("\n")});out center 80;`;
  for (const url of ["https://overpass.openstreetmap.fr/api/interpreter", "https://overpass-api.de/api/interpreter", "https://overpass.osm.ch/api/interpreter"]) {
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": "RestRoute/1.0 (https://restroute.ai)" },
        body: `data=${encodeURIComponent(query)}`,
        signal: AbortSignal.timeout(20000),
      });
      if (!response.ok) continue;
      const payload = (await response.json()) as {
        elements?: Array<{ type: string; id: number; lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Record<string, string> }>;
      };
      const stops = (payload.elements || [])
        .map((element) => {
          const lat = element.lat ?? element.center?.lat;
          const lon = element.lon ?? element.center?.lon;
          const tags = element.tags || {};
          if (lat == null || lon == null) return null;
          if (tags.disused === "yes" || tags.abandoned === "yes" || tags["disused:amenity"] || tags["was:amenity"]) return null;
          const hours = (tags.opening_hours || "").trim().toLowerCase();
          if (hours === "closed" || hours === "off") return null;
          const dietsFound = dietsFrom(tags);
          const food = tags.amenity === "cafe" || tags.amenity === "restaurant" || tags.amenity === "fast_food";
          const amenities: Amenity[] = ["open"];
          if (food) amenities.push("food");
          if (tags.amenity === "fuel") amenities.push("fuel");
          if (tags.amenity === "charging_station") amenities.push("ev");
          if (tags.leisure === "picnic_site" || tags.tourism === "picnic_site") amenities.push("picnic");
          if (tags.sanitary_dump_station === "yes") amenities.push("dump");
          if (tags.leisure === "dog_park") amenities.push("dogpark", "pet");
          if (tags.leisure === "park") amenities.push("park");
          if (tags.leisure === "playground") amenities.push("playground");
          if (tags.natural === "beach") amenities.push("beach");
          if (tags.tourism === "viewpoint") amenities.push("scenic");
          if (tags.tourism === "camp_site" || tags.tourism === "caravan_site") amenities.push("rv");
          if (tags.shower === "yes") amenities.push("showers");
          if (tags.hgv === "yes" || tags.hgv === "designated") amenities.push("truck");
          if (tags.toilets === "yes" || tags.highway === "rest_area" || tags.highway === "services") amenities.push("clean");
          if (tags.changing_table === "yes") amenities.push("changing", "family");
          if (food && (tags.kids_area === "yes" || tags.highchair === "yes" || tags.changing_table === "yes")) amenities.push("familyeats");
          if (tags.heated === "yes" || tags.heating === "yes") amenities.push("heated");
          if (wheelchairAccess(tags)) amenities.push("accessible");
          return toStop({
            id: `plan-${element.type}-${element.id}`,
            name: readableName(tags.name, tags.brand) || (food ? "Cafe" : tags.highway === "rest_area" ? "Rest area" : "Stop"),
            lat,
            lon,
            location: [tags["addr:city"], tags["addr:state"]].filter(Boolean).join(", ") || "Along the way",
            region: lat > 49 ? "Canada" : "USA",
            highway: food ? (tags.amenity || "FOOD").toUpperCase() : tags.ref || "REST AREA",
            amenities,
            diets: dietsFound,
            tags: [...(food ? ["Food"] : ["Rest area"]), ...(dietsFound.length ? dietsFound : []), "Live"],
            tip: dietsFound.length ? `Lists ${dietsFound.join(", ")}` : food ? "Serves food" : "Rest stop",
          });
        })
        .filter((stop): stop is Stop => Boolean(stop));
      if (stops.length) return stops;
    } catch {
      continue;
    }
  }
  return [];
}

function unique(stops: Stop[]) {
  const seen = new Set<string>();
  return stops.filter((stop) => {
    const key = `${stop.name.toLowerCase()}@${stop.lat.toFixed(3)},${stop.lon.toFixed(3)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function emptyConditions(summary: string): TripConditions {
  return { summary, places: [], alerts: [], traffic: [] };
}

function emptyPlan(message: string): TripPlan {
  return { assumptions: [message], ideas: [], conditions: emptyConditions(message), line: [], path: [], stops: [] };
}

async function driveLine(start: Place, dest: Place | null) {
  if (!dest) return [{ lat: start.lat, lon: start.lon }];
  try {
    const response = await fetch(
      `https://router.project-osrm.org/route/v1/driving/${start.lon},${start.lat};${dest.lon},${dest.lat}?overview=simplified&geometries=geojson`,
      { signal: AbortSignal.timeout(12000) },
    );
    if (response.ok) {
      const payload = (await response.json()) as { routes?: Array<{ geometry?: { coordinates?: [number, number][] } }> };
      const coords = payload.routes?.[0]?.geometry?.coordinates;
      if (coords?.length) return coords.map(([lon, lat]) => ({ lat, lon }));
    }
  } catch {
    /* straight line below */
  }
  return Array.from({ length: 8 }, (_, index) => {
    const t = index / 7;
    return { lat: start.lat + (dest.lat - start.lat) * t, lon: start.lon + (dest.lon - start.lon) * t };
  });
}

function sky(code: number) {
  if (code === 0) return "clear";
  if (code <= 3) return "cloudy";
  if (code === 45 || code === 48) return "fog";
  if (code >= 71 && code <= 77) return "snow";
  if (code >= 85 && code <= 86) return "snow showers";
  if (code >= 95) return "thunderstorms";
  if (code >= 51 && code <= 67) return "rain";
  if (code >= 80 && code <= 82) return "showers";
  return "mixed";
}

type ForecastPlace = { name: string; detail: string; temp: number; wind: number; vis: number; snow: number; precip: number; code: number };

async function forecastAt(points: Place[]): Promise<ForecastPlace[]> {
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.searchParams.set("latitude", points.map((point) => point.lat).join(","));
  url.searchParams.set("longitude", points.map((point) => point.lon).join(","));
  url.searchParams.set("current", "temperature_2m,weather_code,wind_speed_10m,visibility,snowfall,precipitation");
  url.searchParams.set("wind_speed_unit", "kmh");
  url.searchParams.set("timezone", "auto");
  const response = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (!response.ok) return [];
  const payload = (await response.json()) as
    | { current?: Record<string, number> }
    | Array<{ current?: Record<string, number> }>;
  const rows = Array.isArray(payload) ? payload : [payload];
  return rows.slice(0, points.length).map((row, index) => {
    const current = row.current || {};
    const temp = Math.round(current.temperature_2m ?? 0);
    const wind = Math.round(current.wind_speed_10m ?? 0);
    const visKm = Math.round((current.visibility ?? 10000) / 1000);
    return {
      name: points[index].label,
      detail: `${temp}°C, ${sky(current.weather_code ?? 0)}, wind ${wind} km/h, visibility ${visKm} km`,
      temp,
      wind,
      vis: current.visibility ?? 10000,
      snow: current.snowfall ?? 0,
      precip: current.precipitation ?? 0,
      code: current.weather_code ?? 0,
    };
  });
}

async function canadaAlerts(box: Box): Promise<string[]> {
  const url = new URL("https://api.weather.gc.ca/collections/weather-alerts/items");
  url.searchParams.set("f", "json");
  url.searchParams.set("limit", "5");
  url.searchParams.set("bbox", `${box.west},${box.south},${box.east},${box.north}`);
  const response = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (!response.ok) return [];
  const payload = (await response.json()) as {
    features?: Array<{ properties?: { feature_name_en?: string; alert_name_en?: string } }>;
  };
  return (payload.features || [])
    .map((feature) => {
      const name = feature.properties?.feature_name_en;
      const alert = feature.properties?.alert_name_en;
      return name && alert ? `${name}: ${alert}` : "";
    })
    .filter(Boolean)
    .slice(0, 3);
}

async function usAlerts(point: Place): Promise<string[]> {
  const url = `https://api.weather.gov/alerts/active?point=${point.lat},${point.lon}`;
  const response = await fetch(url, {
    headers: { accept: "application/geo+json", "user-agent": "RestRoute/1.0 (https://restroute.ai)" },
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) return [];
  const payload = (await response.json()) as { features?: Array<{ properties?: { event?: string; headline?: string } }> };
  return (payload.features || [])
    .map((feature) => feature.properties?.headline || feature.properties?.event || "")
    .filter(Boolean)
    .slice(0, 3);
}

async function bcTraffic(box: Box): Promise<string[]> {
  const overlaps = box.west < -114 && box.east > -139 && box.north > 48 && box.south < 60;
  if (!overlaps) return [];
  const url = new URL("https://api.open511.gov.bc.ca/events");
  url.searchParams.set("status", "ACTIVE");
  url.searchParams.set("limit", "8");
  url.searchParams.set("bbox", `${Math.max(box.west, -139)},${Math.max(box.south, 48)},${Math.min(box.east, -114)},${Math.min(box.north, 60)}`);
  const response = await fetch(url, {
    headers: { "user-agent": "RestRoute/1.0 (https://restroute.ai)" },
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) return [];
  const payload = (await response.json()) as {
    events?: Array<{ headline?: string; event_type?: string; severity?: string; roads?: Array<{ name?: string; state?: string }> }>;
  };
  return (payload.events || [])
    .filter((event) => {
      const closed = event.roads?.some((road) => road.state && road.state !== "ALL_LANES_OPEN");
      const kind = event.event_type || "";
      return closed || kind === "INCIDENT" || kind === "WEATHER_CONDITION" || event.severity === "MAJOR" || event.severity === "SEVERE";
    })
    .slice(0, 3)
    .map((event) => {
      const road = event.roads?.[0]?.name;
      return road ? `${event.headline || "Road event"} on ${road}` : event.headline || "Road event";
    });
}

export async function roadConditions(start: Place, dest: Place | null): Promise<TripConditions> {
  const end = dest ?? start;
  const box: Box = {
    south: Math.min(start.lat, end.lat) - 0.4,
    north: Math.max(start.lat, end.lat) + 0.4,
    west: Math.min(start.lon, end.lon) - 0.4,
    east: Math.max(start.lon, end.lon) + 0.4,
  };
  const inCanada = box.north > 41.7 && box.west < -52 && box.east > -141;
  const inUs = box.south < 49.5 && box.south > 24 && box.east < -66 && box.west > -125;
  const inBc = box.west < -114 && box.east > -139 && box.north > 48 && box.south < 60;
  const [places, alerts, us, traffic] = await Promise.all([
    forecastAt([start, ...(dest ? [dest] : [])]).catch(() => []),
    inCanada ? canadaAlerts(box).catch(() => []) : Promise.resolve([]),
    inUs ? usAlerts(end).catch(() => []) : Promise.resolve([]),
    inBc ? bcTraffic(box).catch(() => []) : Promise.resolve([]),
  ]);
  const risky = places as Array<{ temp: number; wind: number; vis: number; snow: number; precip: number; code: number; name: string; detail: string }>;
  const notes: string[] = [];
  if (risky.some((place) => place.vis < 1000 || place.code === 45 || place.code === 48)) {
    notes.push("Fog or low visibility. Use the next well-lit stop instead of pushing on.");
  }
  if (risky.some((place) => place.snow > 0 || (place.code >= 71 && place.code <= 86))) {
    notes.push("Snow on this stretch. A staffed, lit stop is the safer choice.");
  }
  if (risky.some((place) => place.temp <= 0 && place.precip > 0)) {
    notes.push("It is freezing with moisture. Roads may be icy.");
  }
  if (risky.some((place) => place.wind >= 60)) notes.push("Strong wind. Skip exposed rest areas.");
  if (!notes.length) notes.push(places.length ? "Weather is not bad enough to change the stop list." : "Live weather did not answer.");
  const alertLines = [
    ...alerts,
    ...us,
    ...(inCanada && alerts.length === 0 ? ["No Environment Canada warning on this stretch."] : []),
    ...(inUs && !inCanada && us.length === 0 ? ["No U.S. weather warning at the destination."] : []),
  ];
  const trafficLines = inBc
    ? traffic.length
      ? traffic
      : ["No active B.C. closure or major incident in this area."]
    : ["Live traffic incidents are free only for B.C. highways. Other provinces and states keep that feed behind a paid key."];
  return {
    summary: notes.join(" "),
    places: places.map(({ name, detail }) => ({ name, detail })),
    alerts: alertLines.slice(0, 4),
    traffic: trafficLines,
  };
}

function ideasFor(stops: Stop[], diets: DietId[], start: Place, needs: string[]): TripIdea[] {
  const distance = (stop: Stop) => kmBetween(start.lat, start.lon, stop.lat, stop.lon);
  const ordered = [...stops].sort((a, b) => distance(a) - distance(b));
  const dietMatch = (stop: Stop) => diets.some((diet) => stop.diets?.includes(diet));
  const food = ordered.filter((stop) => stop.amenities.includes("food") || stop.diets?.length);
  const foodSorted = [...food].sort((a, b) => Number(dietMatch(b)) - Number(dietMatch(a)) || distance(a) - distance(b));
  const rest = ordered.filter((stop) => !stop.amenities.includes("food") || stop.tags.includes("Rest area"));
  const comfort = [...ordered].sort((a, b) => b.amenities.length - a.amenities.length || distance(a) - distance(b));
  const ideas: TripIdea[] = [];
  const wanted = needs.filter((need) => need && need !== "all" && need !== "saved");
  const matched = wanted.length
    ? ordered.filter((stop) => wanted.some((need) => stop.amenities.includes(need as Amenity)))
    : [];
  if (matched.length) {
    ideas.push({
      id: "filters",
      title: "Matches your filters",
      why: "These sit along the drive and match the filters you selected.",
      stops: matched.slice(0, 8),
    });
  }
  if (rest.length) {
    ideas.push({
      id: "clean",
      title: "Clean and quick",
      why: "Restrooms first, close to the way you are heading.",
      stops: rest.slice(0, 4),
    });
  }
  if (foodSorted.length) {
    const confirmed = foodSorted.filter(dietMatch);
    ideas.push({
      id: "eat",
      title: diets.length ? `Food: ${diets.join(", ")}` : "Somewhere to eat",
      why: diets.length
        ? confirmed.length
          ? "Places that list this diet come first. A city name was enough to search."
          : "No place on this stretch confirms that diet. These serve food and are the closest match."
        : "Cafes and food stops, without asking for a full menu.",
      stops: foodSorted.slice(0, 4),
    });
  }
  if (comfort.length) {
    ideas.push({
      id: "comfort",
      title: "Room to stretch",
      why: "More services, still along the trip.",
      stops: comfort.slice(0, 4),
    });
  }
  if (ideas.length < 2 && ordered.length) {
    ideas.push({
      id: "closest",
      title: "Closest stops",
      why: "The nearest places we could match from what you typed.",
      stops: ordered.slice(0, 4),
    });
  }
  return ideas.slice(0, 3);
}

function boxesAlong(path: { lat: number; lon: number }[], fallback: Box[]) {
  if (path.length < 2) return fallback;
  const max = 6;
  const boxes: Box[] = [];
  const step = Math.max(1, Math.floor((path.length - 1) / (max - 1)));
  for (let index = 0; index < path.length && boxes.length < max; index += step) {
    const point = path[index];
    boxes.push({ south: point.lat - 0.32, north: point.lat + 0.32, west: point.lon - 0.42, east: point.lon + 0.42 });
  }
  const last = path[path.length - 1];
  boxes.push({ south: last.lat - 0.32, north: last.lat + 0.32, west: last.lon - 0.42, east: last.lon + 0.42 });
  return boxes.slice(0, max);
}

function thinLine(points: { lat: number; lon: number }[], max = 180) {
  if (points.length <= max) return points;
  const step = Math.ceil(points.length / max);
  const thin = points.filter((_, index) => index % step === 0);
  const last = points[points.length - 1];
  if (thin[thin.length - 1] !== last) thin.push(last);
  return thin;
}

function nearLine(stop: Stop, line: { lat: number; lon: number }[]) {
  if (line.length < 2) return true;
  const step = Math.max(1, Math.floor(line.length / 80));
  for (let index = 0; index < line.length; index += step) {
    if (kmBetween(line[index].lat, line[index].lon, stop.lat, stop.lon) <= 40) return true;
  }
  const last = line[line.length - 1];
  return kmBetween(last.lat, last.lon, stop.lat, stop.lon) <= 40;
}

export async function buildTripPlan(request: TripRequest): Promise<TripPlan> {
  const assumptions: string[] = [];
  const typedStart = request.startText.toLowerCase() === "current location" ? "" : request.startText;
  const startFromText = await geocodePlace(typedStart);
  const dest = await geocodePlace(request.destText);
  const start = startFromText ?? (request.startPoint ? { ...request.startPoint, label: "Your location" } : dest);
  if (!start) return emptyPlan("Add a starting point or a destination. A city is enough.");
  if (startFromText) assumptions.push(`Started from “${startFromText.label}”. A full street address was not required.`);
  else if (request.startPoint) assumptions.push("Started from the location shared by this phone.");
  else assumptions.push("No start was given, so this begins at the destination and looks nearby.");
  if (dest && dest !== start) assumptions.push(`Headed toward “${dest.label}”.`);
  else if (!request.destText) assumptions.push("No destination yet, so these are stops near the start.");
  else assumptions.push(`Could not place “${request.destText}”. Showing stops near the start instead.`);
  assumptions.push("A restroom is assumed, even if you did not ask.");
  if (request.diets.length) assumptions.push(`${request.diets.join(", ")} is preferred. Confirmed places are listed first.`);

  const heading = dest && dest !== start ? dest : null;
  const line = await driveLine(start, heading);
  const wanted = request.needs.filter((need) => need && need !== "all" && need !== "saved" && need !== "open");
  const kinds = [...new Set(wanted.length ? wanted.map((need) => (need === "clean" || need === "safety" ? "rest" : need)) : ["rest", "fuel", "food"])].slice(0, 4);
  const { searchByKinds } = await import("./live-places.server.ts");
  const [conditions, found] = await Promise.all([
    Promise.race([
      roadConditions(start, heading),
      new Promise<TripConditions>((resolve) => {
        setTimeout(() => resolve(emptyConditions("Weather is still loading. Stops are not waiting on it.")), 3500);
      }),
    ]),
    searchByKinds(start.lat, start.lon, kinds, undefined, "ca,us", thinLine(line, 48)).catch(() => [] as Stop[]),
  ]);
  const along = unique(found).filter((stop) => nearLine(stop, line));
  const pool = along.length ? along : unique(found);
  const ideas = ideasFor(pool, request.diets, start, request.needs);
  const stops = pool.slice(0, 60);
  if (!ideas.length) assumptions.push("Nothing new was found on the public map for that stretch.");
  if (request.needs.length) assumptions.push(`Looking for ${request.needs.join(", ")} along this drive.`);
  const path = thinLine(line);
  return { assumptions, ideas, conditions, line: path, path, stops };
}

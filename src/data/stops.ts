export type Region = "Canada" | "USA";

export type Amenity =
  | "clean"
  | "safety"
  | "accessible"
  | "open"
  | "restroom"
  | "free"
  | "changing"
  | "showers"
  | "wifi"
  | "fuel"
  | "food"
  | "ev"
  | "pet"
  | "picnic"
  | "dump"
  | "family"
  | "familyeats"
  | "heated"
  | "truck"
  | "rv"
  | "beach"
  | "dogpark"
  | "playground"
  | "scenic"
  | "park";

export type Confidence = "high" | "medium" | "low";

export type Stop = {
  id: string;
  name: string;
  highway: string;
  corridor: string;
  region: Region;
  location: string;
  rating: number;
  reviews: number;
  tags: string[];
  amenities: Amenity[];
  image: string;
  lat: number;
  lon: number;
  safety: number;
  clean: number;
  confidence?: Confidence;
  recentPhoto?: string;
  weather?: string;
  distOffRoute?: string;
  tip?: string;
  safetyNote?: string;
  evNetwork?: string;
  sponsored?: boolean;
  discount?: string;
  source?: "sample" | "osm" | "google" | "apple";
  hours?: string;
  diets?: string[];
};

export const FILTERS: { id: Amenity | "all"; label: string }[] = [
  { id: "all", label: "All" },
  { id: "restroom", label: "Washroom" },
  { id: "clean", label: "Cleanliness" },
  { id: "safety", label: "Safety" },
  { id: "accessible", label: "Accessible" },
  { id: "open", label: "Open now" },
  { id: "free", label: "Free" },
  { id: "changing", label: "Changing station" },
  { id: "family", label: "Family washroom" },
  { id: "familyeats", label: "Family friendly" },
  { id: "heated", label: "Heated" },
  { id: "showers", label: "Showers" },
  { id: "wifi", label: "Wi-Fi" },
  { id: "fuel", label: "Fuel" },
  { id: "food", label: "Food" },
  { id: "ev", label: "EV charging" },
  { id: "truck", label: "Truck parking" },
  { id: "rv", label: "RV parking" },
  { id: "pet", label: "Pet area" },
  { id: "dogpark", label: "Dog park" },
  { id: "beach", label: "Beach" },
  { id: "park", label: "Park" },
  { id: "playground", label: "Playground" },
  { id: "scenic", label: "Viewpoint" },
  { id: "picnic", label: "Picnic" },
  { id: "dump", label: "Sanidump" },
];

export const EV_NETWORKS = [
  "All EV networks",
  "Tesla Supercharger",
  "Electrify America",
  "EVgo",
  "FLO",
  "Electrify Canada",
  "Petro-Canada",
];

export const CHECKLIST_NEEDS: { id: Amenity; label: string }[] = [
  { id: "fuel", label: "Fuel" },
  { id: "food", label: "Food" },
  { id: "restroom", label: "Washroom" },
  { id: "changing", label: "Baby changing" },
  { id: "pet", label: "Dog area" },
  { id: "picnic", label: "Picnic" },
  { id: "dump", label: "Sanidump" },
  { id: "ev", label: "EV charging" },
];

export function readableName(...values: Array<string | undefined>) {
  for (const value of values) {
    const text = (value || "").replace(/\s+/g, " ").trim();
    if (text.length < 3) continue;
    if (text.length < 4 && !/[aeiouy0-9&]/i.test(text)) continue;
    return text;
  }
  return "";
}

export function wheelchairAccess(tags: Record<string, string | undefined>) {
  const marked = (value?: string) => {
    const text = (value || "").trim().toLowerCase();
    return text === "yes" || text === "designated";
  };
  return marked(tags.wheelchair) || marked(tags["toilets:wheelchair"]);
}

export function isOpenNow(hours?: string, now = new Date()): boolean | null {
  if (!hours) return null;
  const text = hours.trim().toLowerCase();
  if (!text) return null;
  if (text.includes("24/7") || text.includes("24 hours") || text.includes("00:00-24:00")) return true;
  if (text === "off" || text === "closed" || text === "no") return false;
  if (text.includes(";") || text.includes("sunrise") || text.includes("sunset") || /jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec/.test(text)) {
    return null;
  }
  const days = ["su", "mo", "tu", "we", "th", "fr", "sa"];
  const span = text.match(/(su|mo|tu|we|th|fr|sa)\s*-\s*(su|mo|tu|we|th|fr|sa)/);
  const allWeek = span && ((span[1] === "mo" && span[2] === "su") || (span[1] === "su" && span[2] === "sa"));
  if (span && !allWeek) {
    const startDay = days.indexOf(span[1]);
    const endDay = days.indexOf(span[2]);
    const currentDay = now.getDay();
    const todayOpen = startDay <= endDay ? currentDay >= startDay && currentDay <= endDay : currentDay >= startDay || currentDay <= endDay;
    if (!todayOpen) return false;
  }
  const match = text.match(/(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/);
  if (!match) return null;
  const startHour = Number(match[1]);
  const startMinute = Number(match[2]);
  const endHour = Number(match[3]);
  const endMinute = Number(match[4]);
  if (startHour > 24 || endHour > 24 || startMinute > 59 || endMinute > 59 || (startHour === 24 && startMinute !== 0)) return null;
  const start = startHour * 60 + startMinute;
  const end = endHour * 60 + endMinute;
  const current = now.getHours() * 60 + now.getMinutes();
  if (end === start || endHour === 24) return true;
  if (end > start) return current >= start && current < end;
  return current >= start || current < end;
}

export function travelNote(fromLat: number, fromLon: number, stop: Stop, offRoute = false) {
  const km = kmBetween(fromLat, fromLon, stop.lat, stop.lon);
  const minutes = Math.max(1, Math.round((km / 80) * 60));
  const distance = km < 10 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`;
  return offRoute ? `${distance} off route · about ${minutes} min` : `${distance} · about ${minutes} min`;
}

export const SEED_STOPS: Stop[] = [
  {
    id: "port-hope",
    name: "Port Hope Rest Stop",
    highway: "HWY 401 E · EAST OF PORT HOPE, ON",
    corridor: "401",
    region: "Canada",
    location: "Port Hope, Ontario",
    rating: 4.6,
    reviews: 12,
    tags: ["Clean", "Safe", "Accessible"],
    amenities: ["clean", "safety", "accessible", "open", "free", "changing", "wifi", "picnic", "family"],
    image: "/stops/port-hope.jpg",
    lat: 43.95,
    lon: -78.29,
    safety: 4.5,
    clean: 4.7,
    hours: "24/7",
    confidence: "high",
    recentPhoto: "2 hours ago",
    weather: "4°C",
    distOffRoute: "0.2 mi",
    tip: "Picnic tables on the east side",
    safetyNote: "Well-lit, staffed",
  },
  {
    id: "ridgeview",
    name: "Ridgeview Rest Area",
    highway: "I-5 N · EXIT 36, WA",
    corridor: "I-5",
    region: "USA",
    location: "Ridgeview, Washington",
    rating: 4.8,
    reviews: 8,
    tags: ["Clean", "Safe", "Showers"],
    amenities: ["clean", "safety", "open", "free", "showers", "wifi", "fuel", "food", "ev", "pet", "truck", "rv"],
    image: "/stops/ridgeview.jpg",
    lat: 48.72,
    lon: -122.48,
    safety: 4.6,
    clean: 4.9,
    confidence: "high",
    recentPhoto: "1 hour ago",
    weather: "8°C",
    distOffRoute: "0.1 mi",
    tip: "Showers open until 10",
    safetyNote: "Security cameras noted",
    evNetwork: "Electrify America",
    hours: "24/7",
    sponsored: true,
    discount: "10% off coffee",
  },
  {
    id: "kicking-horse",
    name: "Kicking Horse Rest Stop",
    highway: "TRANS-CANADA HWY · EAST OF GOLDEN, BC",
    corridor: "Trans-Canada",
    region: "Canada",
    location: "Golden, British Columbia",
    rating: 4.2,
    reviews: 15,
    tags: ["Clean", "Accessible"],
    amenities: ["clean", "accessible", "open", "free", "changing", "picnic", "pet", "dump"],
    image: "/stops/kicking-horse.jpg",
    lat: 51.3,
    lon: -116.96,
    safety: 3.8,
    clean: 4.3,
    confidence: "medium",
    recentPhoto: "6 hours ago",
    weather: "-2°C",
    distOffRoute: "0.4 mi",
    tip: "Dog run is plowed",
    safetyNote: "Lit parking, quiet after dark",
  },
  {
    id: "silver-creek",
    name: "Silver Creek Rest Area",
    highway: "I-90 W · EXIT 74, ID",
    corridor: "I-90",
    region: "USA",
    location: "Silver Creek, Idaho",
    rating: 3.9,
    reviews: 6,
    tags: ["Clean", "Safe"],
    amenities: ["clean", "safety", "open", "free", "wifi", "ev", "dump"],
    image: "/stops/silver-creek.jpg",
    lat: 47.54,
    lon: -116.56,
    safety: 4.1,
    clean: 3.8,
    confidence: "medium",
    recentPhoto: "12 hours ago",
    weather: "2°C",
    distOffRoute: "0.6 mi",
    tip: "Sanidump is free",
    safetyNote: "Busy but lit",
    evNetwork: "EVgo",
  },
  {
    id: "onroute",
    name: "ONroute Cambridge North",
    highway: "HWY 401 · EASTBOUND",
    corridor: "401",
    region: "Canada",
    location: "Cambridge, Ontario",
    rating: 4.4,
    reviews: 21,
    tags: ["Clean", "Food", "Fuel"],
    amenities: ["clean", "safety", "open", "food", "fuel", "wifi", "changing", "accessible", "ev", "family", "truck", "rv"],
    image: "/stops/onroute.jpg",
    lat: 43.36,
    lon: -80.31,
    safety: 4.2,
    clean: 4.4,
    confidence: "high",
    recentPhoto: "3 hours ago",
    weather: "5°C",
    distOffRoute: "0.2 mi",
    tip: "Soap dispensers refilled this morning",
    safetyNote: "Well-lit parking",
    evNetwork: "Electrify Canada",
    sponsored: true,
    discount: "Free coffee with fuel",
  },
  {
    id: "welcome-kingston",
    name: "Welcome Centre Kingston",
    highway: "HWY 401 · WESTBOUND",
    corridor: "401",
    region: "Canada",
    location: "Kingston, Ontario",
    rating: 4.7,
    reviews: 41,
    tags: ["Clean", "Safe", "Accessible"],
    amenities: ["clean", "safety", "accessible", "open", "free", "changing", "wifi", "family", "pet", "picnic"],
    image: "/stops/port-hope.jpg",
    lat: 44.23,
    lon: -76.48,
    safety: 4.8,
    clean: 4.8,
    confidence: "high",
    recentPhoto: "2 hours ago",
    weather: "3°C",
    distOffRoute: "0.3 mi",
    tip: "Excellent family facilities",
    safetyNote: "Well-lit, staffed",
    evNetwork: "FLO",
  },
  {
    id: "petro-woodstock",
    name: "Petro-Canada Travel Centre",
    highway: "HWY 401 · EASTBOUND",
    corridor: "401",
    region: "Canada",
    location: "Woodstock, Ontario",
    rating: 4.3,
    reviews: 12,
    tags: ["Fuel", "Pet area", "Open"],
    amenities: ["clean", "open", "fuel", "food", "pet", "ev"],
    image: "/stops/onroute.jpg",
    lat: 43.13,
    lon: -80.75,
    safety: 4.0,
    clean: 4.1,
    confidence: "high",
    recentPhoto: "1 hour ago",
    weather: "5°C",
    distOffRoute: "0.1 mi",
    tip: "Pet area was clean this morning",
    safetyNote: "Security cameras noted",
    evNetwork: "Petro-Canada",
  },
];

export const CORRIDORS = ["All highways", "401", "Trans-Canada", "I-5", "I-90", "I-95"];

export function kmBetween(aLat: number, aLon: number, bLat: number, bLon: number) {
  const rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad;
  const dLon = (bLon - aLon) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function parseGpx(xml: string) {
  const points: { lat: number; lon: number }[] = [];
  const pattern = /<(?:trkpt|rtept|wpt)\b([^>]*)\/?>/g;
  let match = pattern.exec(xml);
  while (match) {
    const attrs = match[1] ?? "";
    const lat = attrs.match(/lat="([-0-9.]+)"/);
    const lon = attrs.match(/lon="([-0-9.]+)"/);
    if (lat && lon) points.push({ lat: Number(lat[1]), lon: Number(lon[1]) });
    match = pattern.exec(xml);
  }
  return points.filter((point) => Number.isFinite(point.lat) && Number.isFinite(point.lon));
}

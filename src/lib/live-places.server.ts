import { kmBetween, type Amenity, type Region, type Stop } from "@/data/stops";
import { appleMapsConfigured, appleMapsToken } from "@/lib/apple-maps-token.server";
import { env } from "@/lib/env.server";
import type { LivePlaces, MapBounds } from "@/lib/live-places";

const OVERPASS = ["https://overpass.openstreetmap.fr/api/interpreter", "https://overpass-api.de/api/interpreter", "https://overpass.osm.ch/api/interpreter"];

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
  if (lat >= 49) return "Canada";
  if (lat > 41.7 && lon < -74 && lon > -95 && lat < 47) return "Canada";
  return "USA";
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
  if (tags.amenity === "restaurant" || tags.amenity === "fast_food" || tags.amenity === "cafe" || tags.food === "yes") list.push("food");
  if (tags.amenity === "charging_station" || tags.charging_station) list.push("ev");
  if (tags.hgv === "yes" || tags.hgv === "designated" || tags.truck === "yes") list.push("truck");
  if (tags.motorhome === "yes" || tags.caravan === "yes" || tags.tourism === "camp_site" || tags.tourism === "caravan_site") list.push("rv");
  if (tags.dog === "yes" || tags.pet === "yes" || tags.leisure === "dog_park") list.push("pet");
  if (tags.leisure === "dog_park") list.push("dogpark");
  if (tags.natural === "beach" || tags.leisure === "beach") list.push("beach");
  if (tags.leisure === "playground") list.push("playground");
  if (tags.tourism === "viewpoint" || tags.tourism === "picnic_site" || tags.leisure === "picnic_site") list.push("scenic");
  if (tags.leisure === "park") list.push("park");
  if (tags.picnic_table === "yes" || tags.leisure === "picnic_table" || tags.leisure === "picnic_site" || tags.tourism === "picnic_site") list.push("picnic");
  if (tags.sanitary_dump_station === "yes") list.push("dump");
  return [...new Set(list)];
}

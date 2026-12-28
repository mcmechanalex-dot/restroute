import type { Amenity } from "@/data/stops";

const BY_KIND: [Amenity, string][] = [
  ["fuel", "/stops/onroute.jpg"],
  ["food", "/stops/ridgeview.jpg"],
  ["ev", "/stops/onroute.jpg"],
  ["beach", "/stops/kicking-horse.jpg"],
  ["scenic", "/stops/kicking-horse.jpg"],
  ["park", "/stops/silver-creek.jpg"],
  ["picnic", "/stops/silver-creek.jpg"],
  ["playground", "/stops/silver-creek.jpg"],
  ["dogpark", "/stops/silver-creek.jpg"],
];

export function placePhoto(stop: { image?: string; amenities?: string[] }, own?: string) {
  if (own) return own;
  if (stop.image) return stop.image;
  const amenities = stop.amenities || [];
  return BY_KIND.find(([id]) => amenities.includes(id))?.[1] || "/stops/port-hope.jpg";
}

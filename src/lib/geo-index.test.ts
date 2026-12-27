import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { GeoIndex, decodeGeohash, encodeGeohash, geohashNeighbors, geohashRing } from "./geo-index.ts";

function km(lat1: number, lon1: number, lat2: number, lon2: number) {
  const x = (lon2 - lon1) * 111 * Math.cos((lat1 * Math.PI) / 180);
  const y = (lat2 - lat1) * 111;
  return Math.hypot(x, y);
}

describe("geohash index", () => {
  it("matches the well-known geohash for a published coordinate", () => {
    assert.equal(encodeGeohash(57.64911, 10.40744, 11), "u4pruydqqvj");
    const box = decodeGeohash("u4pruydqqvj");
    assert.ok(Math.abs(box.lat - 57.64911) < 0.0001);
    assert.ok(Math.abs(box.lon - 10.40744) < 0.0001);
  });

  it("keeps a point inside the cell it encodes", () => {
    const hash = encodeGeohash(43.65, -79.38, 5);
    const box = decodeGeohash(hash);
    assert.ok(box.south <= 43.65 && 43.65 <= box.north);
    assert.ok(box.west <= -79.38 && -79.38 <= box.east);
    assert.equal(encodeGeohash(box.lat, box.lon, 5), hash);
  });

  it("rings the eight cells around a point", () => {
    const hash = encodeGeohash(43.65, -79.38, 5);
    const neighbors = geohashNeighbors(hash);
    assert.equal(neighbors.length, 8);
    assert.equal(new Set(neighbors).size, 8);
    assert.equal(neighbors.includes(hash), false);
    const ring = geohashRing(43.65, -79.38, 5, 1);
    assert.equal(ring.length, 9);
    assert.ok(ring.includes(hash));
  });

  it("returns the closest indexed places, not the first ones stored", () => {
    const index = new GeoIndex<{ id: string; lat: number; lon: number; kind: string }>(5);
    index.addAll([
      { id: "far", lat: 43.9, lon: -79.7, kind: "fuel" },
      { id: "near-food", lat: 43.66, lon: -79.39, kind: "food" },
      { id: "near-fuel", lat: 43.652, lon: -79.381, kind: "fuel" },
      { id: "mid-fuel", lat: 43.72, lon: -79.45, kind: "fuel" },
    ]);
    const fuel = index.nearest(43.65, -79.38, 2, 40, km, (item) => item.kind === "fuel");
    assert.deepEqual(fuel.map((item) => item.id), ["near-fuel", "mid-fuel"]);
  });
});

// Geohash cells used to fetch and rank the nearest places.
const BASE32 = "0123456789bcdefghjkmnpqrstuvwxyz";

export type CellBox = {
  lat: number;
  lon: number;
  south: number;
  north: number;
  west: number;
  east: number;
};

export function encodeGeohash(lat: number, lon: number, precision = 5): string {
  let minLat = -90;
  let maxLat = 90;
  let minLon = -180;
  let maxLon = 180;
  let hash = "";
  let bit = 0;
  let value = 0;
  let even = true;
  while (hash.length < precision) {
    if (even) {
      const mid = (minLon + maxLon) / 2;
      if (lon >= mid) {
        value = (value << 1) | 1;
        minLon = mid;
      } else {
        value <<= 1;
        maxLon = mid;
      }
    } else {
      const mid = (minLat + maxLat) / 2;
      if (lat >= mid) {
        value = (value << 1) | 1;
        minLat = mid;
      } else {
        value <<= 1;
        maxLat = mid;
      }
    }
    even = !even;
    bit += 1;
    if (bit === 5) {
      hash += BASE32[value];
      bit = 0;
      value = 0;
    }
  }
  return hash;
}

export function decodeGeohash(hash: string): CellBox {
  let minLat = -90;
  let maxLat = 90;
  let minLon = -180;
  let maxLon = 180;
  let even = true;
  for (const character of hash) {
    const index = BASE32.indexOf(character);
    if (index < 0) continue;
    for (let mask = 16; mask > 0; mask >>= 1) {
      if (even) {
        const mid = (minLon + maxLon) / 2;
        if (index & mask) minLon = mid;
        else maxLon = mid;
      } else {
        const mid = (minLat + maxLat) / 2;
        if (index & mask) minLat = mid;
        else maxLat = mid;
      }
      even = !even;
    }
  }
  return {
    lat: (minLat + maxLat) / 2,
    lon: (minLon + maxLon) / 2,
    south: minLat,
    north: maxLat,
    west: minLon,
    east: maxLon,
  };
}

export function geohashNeighbors(hash: string): string[] {
  const box = decodeGeohash(hash);
  const latStep = box.north - box.south;
  const lonStep = box.east - box.west;
  const cells: string[] = [];
  const seen = new Set<string>();
  for (const dLat of [-1, 0, 1]) {
    for (const dLon of [-1, 0, 1]) {
      if (dLat === 0 && dLon === 0) continue;
      const lat = box.lat + dLat * latStep * 1.000001;
      let lon = box.lon + dLon * lonStep * 1.000001;
      if (lat >= 90 || lat <= -90) continue;
      if (lon > 180) lon -= 360;
      if (lon < -180) lon += 360;
      const next = encodeGeohash(lat, lon, hash.length);
      if (next === hash || seen.has(next)) continue;
      seen.add(next);
      cells.push(next);
    }
  }
  return cells;
}

/** Center cell plus every cell within `rings` steps. Ring 1 is the 3×3 block around a point. */
export function geohashRing(lat: number, lon: number, precision = 5, rings = 1): string[] {
  const origin = encodeGeohash(lat, lon, precision);
  const seen = new Set<string>([origin]);
  let frontier = [origin];
  for (let step = 0; step < rings; step += 1) {
    const next: string[] = [];
    for (const cell of frontier) {
      for (const neighbor of geohashNeighbors(cell)) {
        if (seen.has(neighbor)) continue;
        seen.add(neighbor);
        next.push(neighbor);
      }
    }
    frontier = next;
  }
  return [...seen];
}

export function cellsCovered(points: { lat: number; lon: number }[], precision = 5): number {
  const seen = new Set<string>();
  for (const point of points) seen.add(encodeGeohash(point.lat, point.lon, precision));
  return seen.size;
}

type Point = { id: string; lat: number; lon: number };

export class GeoIndex<T extends Point> {
  private cells = new Map<string, T[]>();
  private precision: number;

  constructor(precision = 5) {
    this.precision = precision;
  }

  add(item: T) {
    const key = encodeGeohash(item.lat, item.lon, this.precision);
    const list = this.cells.get(key);
    if (list) list.push(item);
    else this.cells.set(key, [item]);
  }

  addAll(items: T[]) {
    const seen = new Set<string>();
    for (const item of items) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      this.add(item);
    }
  }

  nearest(
    lat: number,
    lon: number,
    limit: number,
    maxKm: number,
    km: (lat1: number, lon1: number, lat2: number, lon2: number) => number,
    keep?: (item: T) => boolean,
  ): T[] {
    const hits: { item: T; distance: number }[] = [];
    const seen = new Set<string>();
    for (const [cell, items] of this.cells) {
      const box = decodeGeohash(cell);
      if (km(lat, lon, box.lat, box.lon) > maxKm + 12) continue;
      for (const item of items) {
        if (seen.has(item.id)) continue;
        if (keep && !keep(item)) continue;
        const distance = km(lat, lon, item.lat, item.lon);
        if (distance > maxKm) continue;
        seen.add(item.id);
        hits.push({ item, distance });
      }
    }
    hits.sort((a, b) => a.distance - b.distance);
    return hits.slice(0, limit).map((hit) => hit.item);
  }
}

import { useEffect, useRef, useState } from "react";
import type { Stop } from "@/data/stops";
import { cachedTileSrc } from "@/lib/map-tile-cache";
import "leaflet/dist/leaflet.css";

const TILES = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}";

function leafletApi(mod: typeof import("leaflet")) {
  const wrapped = mod as typeof import("leaflet") & { default?: typeof import("leaflet") };
  return typeof wrapped.map === "function" ? wrapped : wrapped.default ?? wrapped;
}

const STAR =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2 14.7 9l6.3.6-4.8 4.2 1.5 6.1L12 16.8 6.3 19.9 7.8 13.8 3 9.6 9.3 9z"/></svg>';

function pinClass(stop: Stop, selected: boolean) {
  const tone = stop.rating >= 4.5 ? "pin-good" : stop.rating >= 4 ? "pin-mid" : "pin-low";
  return `pin ${tone}${selected ? " pin-on" : ""}`;
}

export function StopMap({
  stops,
  selectedId,
  onSelect,
  onBounds,
  route = [],
  you = null,
  focus = null,
}: {
  stops: Stop[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onBounds?: (bounds: { south: number; west: number; north: number; east: number }, fromUser?: boolean) => void;
  route?: { lat: number; lon: number }[];
  you?: { lat: number; lon: number } | null;
  focus?: { lat: number; lon: number; token: number } | null;
}) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<import("leaflet").Map | null>(null);
  const layerRef = useRef<import("leaflet").LayerGroup | null>(null);
  const onSelectRef = useRef(onSelect);
  const onBoundsRef = useRef(onBounds);
  onSelectRef.current = onSelect;
  onBoundsRef.current = onBounds;
  const [ready, setReady] = useState(false);
  const frameKey = useRef("");
  const browsing = useRef(false);

  useEffect(() => {
    let cancelled = false;
    let observer: ResizeObserver | null = null;
    const node = el.current;
    (async () => {
      const L = leafletApi(await import("leaflet"));
      if (cancelled || !node || mapRef.current) return;
      const map = L.map(node, { zoomControl: false, attributionControl: false }).setView([43.7, -79.4], 8);
      L.control.zoom({ position: "bottomright" }).addTo(map);
      const Cached = L.TileLayer.extend({
        createTile(coords: { x: number; y: number; z: number }, done: (error: Error | undefined, tile: HTMLElement) => void) {
          const img = document.createElement("img");
          img.alt = "";
          const key = `${coords.z}/${coords.x}/${coords.y}`;
          const url = (this as unknown as { getTileUrl: (point: { x: number; y: number; z: number }) => string }).getTileUrl(coords);
          cachedTileSrc(key, url)
            .then((src) => {
              img.src = src;
              done(undefined, img);
            })
            .catch((error: Error) => done(error, img));
          return img;
        },
      });
      const tiles = new (Cached as unknown as new (url: string, options: object) => import("leaflet").TileLayer)(TILES, {
        attribution: 'Places &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors · Tiles &copy; Esri',
        maxZoom: 18,
      });
      tiles.on("tileunload", (event) => {
        const src = (event.tile as HTMLImageElement).src;
        if (src.startsWith("blob:")) URL.revokeObjectURL(src);
      });
      tiles.addTo(map);
      let fromUser = false;
      map.on("dragstart", () => {
        browsing.current = true;
        fromUser = true;
      });
      map.on("zoomstart", (event) => {
        if ("originalEvent" in event && event.originalEvent) {
          browsing.current = true;
          fromUser = true;
        }
      });
      map.on("moveend", () => {
        const bounds = map.getBounds();
        const user = fromUser;
        fromUser = false;
        onBoundsRef.current?.(
          {
            south: bounds.getSouth(),
            west: bounds.getWest(),
            north: bounds.getNorth(),
            east: bounds.getEast(),
          },
          user,
        );
      });
      mapRef.current = map;
      layerRef.current = L.layerGroup().addTo(map);
      const redraw = () => map.invalidateSize();
      observer = new ResizeObserver(redraw);
      observer.observe(node);
      window.setTimeout(redraw, 80);
      if (!cancelled) setReady(true);
    })();
    return () => {
      cancelled = true;
      observer?.disconnect();
      mapRef.current?.remove();
      mapRef.current = null;
      layerRef.current = null;
      setReady(false);
    };
  }, []);

  const routeKey = route.length > 1 ? `${route.length}:${route[0].lat.toFixed(3)},${route[0].lon.toFixed(3)}:${route[route.length - 1].lat.toFixed(3)},${route[route.length - 1].lon.toFixed(3)}` : "";
  const nearKey = stops
    .slice(0, 8)
    .map((stop) => stop.id)
    .join(",");

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!ready || !map || !layer) return;
    let cancelled = false;
    (async () => {
      const L = leafletApi(await import("leaflet"));
      if (cancelled) return;
      layer.clearLayers();
      if (route.length > 1) {
        const line = route.map((point) => [point.lat, point.lon] as import("leaflet").LatLngExpression);
        L.polyline(line, { color: "#0f766e", weight: 5, opacity: 0.9 }).addTo(layer);
        L.circleMarker(line[0], { radius: 7, color: "#062a33", fillColor: "#1eb8b0", fillOpacity: 1, weight: 2 }).addTo(layer);
        L.circleMarker(line[line.length - 1], { radius: 7, color: "#062a33", fillColor: "#e8a317", fillOpacity: 1, weight: 2 }).addTo(layer);
      }
      if (you) {
        const icon = L.divIcon({
          className: "pin-wrap",
          iconSize: [18, 18],
          iconAnchor: [9, 9],
          html: '<div class="you-pin" title="You"></div>',
        });
        L.marker([you.lat, you.lon], { icon, title: "You", zIndexOffset: 800, interactive: false }).addTo(layer);
      }
      for (const stop of stops) {
        const icon = L.divIcon({
          className: "pin-wrap",
          iconSize: [28, 28],
          iconAnchor: [14, 14],
          html: `<div class="${pinClass(stop, stop.id === selectedId)}">${STAR}</div>`,
        });
        L.marker([stop.lat, stop.lon], { icon, title: stop.name, zIndexOffset: stop.id === selectedId ? 700 : 0 })
          .on("click", () => onSelectRef.current(stop.id))
          .addTo(layer);
      }
      const signature = routeKey || `${you ? `${you.lat.toFixed(2)},${you.lon.toFixed(2)}` : "map"}:${nearKey}`;
      if (!browsing.current && !focus && signature && frameKey.current !== signature) {
        frameKey.current = signature;
        const points: import("leaflet").LatLngExpression[] = [];
        if (route.length > 1) points.push(...route.map((point) => [point.lat, point.lon] as import("leaflet").LatLngExpression));
        else {
          if (you) points.push([you.lat, you.lon]);
          for (const stop of stops.slice(0, 8)) points.push([stop.lat, stop.lon]);
        }
        if (points.length > 1) map.fitBounds(L.latLngBounds(points), { padding: [32, 32], maxZoom: route.length > 1 ? 11 : 13 });
        else if (points.length === 1) map.setView(points[0], 12);
      }
      map.invalidateSize();
    })();
    return () => {
      cancelled = true;
    };
  }, [ready, stops, selectedId, route, routeKey, you, nearKey, focus]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !focus?.token) return;
    browsing.current = false;
    map.setView([focus.lat, focus.lon], 12);
  }, [ready, focus?.token]);

  const seenSelection = useRef(false);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !selectedId) return;
    if (!seenSelection.current) {
      seenSelection.current = true;
      return;
    }
    if (browsing.current) return;
    const selected = stops.find((stop) => stop.id === selectedId);
    if (!selected) return;
    const point = map.latLngToContainerPoint([selected.lat, selected.lon]);
    const size = map.getSize();
    const inside = point.x > 24 && point.y > 24 && point.x < size.x - 24 && point.y < size.y - 24;
    if (!inside) map.panTo([selected.lat, selected.lon], { animate: true });
  }, [ready, selectedId]);

  return <div ref={el} className="absolute inset-0" />;
}

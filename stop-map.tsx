import { useEffect, useRef, useState } from "react";
import type { Stop } from "@/data/stops";
import "leaflet/dist/leaflet.css";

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
  center,
  route = [],
}: {
  stops: Stop[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onBounds?: (bounds: { south: number; west: number; north: number; east: number }) => void;
  center?: { lat: number; lon: number } | null;
  route?: { lat: number; lon: number }[];
}) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<import("leaflet").Map | null>(null);
  const layerRef = useRef<import("leaflet").LayerGroup | null>(null);
  const onSelectRef = useRef(onSelect);
  const onBoundsRef = useRef(onBounds);
  onSelectRef.current = onSelect;
  onBoundsRef.current = onBounds;
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const L = leafletApi(await import("leaflet"));
      if (cancelled || !el.current || mapRef.current) return;
      const map = L.map(el.current, { zoomControl: true }).setView([43.7, -79.4], 8);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        maxZoom: 19,
      }).addTo(map);
      map.on("moveend", () => {
        const bounds = map.getBounds();
        onBoundsRef.current?.({
          south: bounds.getSouth(),
          west: bounds.getWest(),
          north: bounds.getNorth(),
          east: bounds.getEast(),
        });
      });
      mapRef.current = map;
      layerRef.current = L.layerGroup().addTo(map);
      const report = () => {
        const bounds = map.getBounds();
        onBoundsRef.current?.({
          south: bounds.getSouth(),
          west: bounds.getWest(),
          north: bounds.getNorth(),
          east: bounds.getEast(),
        });
      };
      map.whenReady(() => {
        map.invalidateSize();
        report();
      });
      setReady(true);
    })();
    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
      layerRef.current = null;
      setReady(false);
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!ready || !map || !layer) return;
    let cancelled = false;
    (async () => {
      const L = leafletApi(await import("leaflet"));
      if (cancelled) return;
      layer.clearLayers();
      const points: import("leaflet").LatLngExpression[] = [];
      for (const stop of stops) {
        const icon = L.divIcon({
          className: "pin-wrap",
          iconSize: [28, 28],
          iconAnchor: [14, 14],
          html: `<div class="${pinClass(stop, stop.id === selectedId)}">${STAR}</div>`,
        });
        L.marker([stop.lat, stop.lon], { icon, title: stop.name })
          .on("click", () => onSelectRef.current(stop.id))
          .addTo(layer);
        points.push([stop.lat, stop.lon]);
      }
      if (route.length > 1) {
        const line = L.polyline(
          route.map((point) => [point.lat, point.lon] as [number, number]),
          { color: "#0b6b63", weight: 6, opacity: 1 },
        ).addTo(layer);
        const start = route[0];
        const end = route[route.length - 1];
        L.circleMarker([start.lat, start.lon], { radius: 7, color: "#0b1520", weight: 2, fillColor: "#14c4b8", fillOpacity: 1 }).addTo(layer);
        L.circleMarker([end.lat, end.lon], { radius: 7, color: "#0b1520", weight: 2, fillColor: "#e8a317", fillOpacity: 1 }).addTo(layer);
        map.fitBounds(line.getBounds().pad(0.25));
      } else if (points.length === 1) map.panTo(points[0]);
      map.invalidateSize();
    })();
    return () => {
      cancelled = true;
    };
  }, [ready, stops, selectedId, route]);

  useEffect(() => {
    const map = mapRef.current;
    const node = el.current;
    if (!ready || !map || !node) return;
    const fix = () => map.invalidateSize();
    fix();
    const observer = new ResizeObserver(fix);
    observer.observe(node);
    return () => observer.disconnect();
  }, [ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !center) return;
    map.flyTo([center.lat, center.lon], Math.max(map.getZoom(), 10), { duration: 0.4 });
  }, [ready, center]);

  const lastFly = useRef<string | null>(null);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !selectedId || lastFly.current === selectedId) return;
    const selected = stops.find((stop) => stop.id === selectedId);
    if (!selected) return;
    lastFly.current = selectedId;
    map.flyTo([selected.lat, selected.lon], Math.max(map.getZoom(), 8), { duration: 0.45 });
  }, [ready, selectedId, stops]);

  return <div ref={el} className="absolute inset-0" />;
}

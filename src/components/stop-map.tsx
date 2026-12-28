import { useEffect, useRef, useState } from "react";
import type { Stop } from "@/data/stops";
import "maplibre-gl/dist/maplibre-gl.css";

const STAR =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2 14.7 9l6.3.6-4.8 4.2 1.5 6.1L12 16.8 6.3 19.9 7.8 13.8 3 9.6 9.3 9z"/></svg>';

// OpenFreeMap allows commercial use and needs no key. A later paid host can
// replace this one style URL; the map itself stays the same.
const MAP_STYLE = "https://tiles.openfreemap.org/styles/liberty";

function pinClass(stop: Stop, selected: boolean) {
  const tone = stop.rating >= 4.5 ? "pin-good" : stop.rating >= 4 ? "pin-mid" : "pin-low";
  return `pin ${tone}${selected ? " pin-on" : ""}`;
}

function padding() {
  const wide = window.matchMedia("(min-width: 1024px)").matches;
  return wide ? { top: 72, bottom: 48, left: 400, right: 48 } : { top: 88, bottom: 180, left: 28, right: 28 };
}

export function StopMap({
  stops,
  selectedId,
  onSelect,
  onBounds,
  route = [],
  you = null,
}: {
  stops: Stop[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onBounds?: (bounds: { south: number; west: number; north: number; east: number }) => void;
  route?: { lat: number; lon: number }[];
  you?: { lat: number; lon: number } | null;
}) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<import("maplibre-gl").Map | null>(null);
  const markersRef = useRef<import("maplibre-gl").Marker[]>([]);
  const onSelectRef = useRef(onSelect);
  const onBoundsRef = useRef(onBounds);
  onSelectRef.current = onSelect;
  onBoundsRef.current = onBounds;
  const [ready, setReady] = useState(false);
  const frameKey = useRef("");

  useEffect(() => {
    let cancelled = false;
    let observer: ResizeObserver | null = null;
    const node = el.current;
    (async () => {
      const maplibregl = await import("maplibre-gl");
      if (cancelled || !node || mapRef.current) return;
      const map = new maplibregl.Map({
        container: node,
        style: MAP_STYLE,
        center: [-79.4, 43.7],
        zoom: 8,
        attributionControl: { compact: true },
      });
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
      map.on("moveend", () => {
        const bounds = map.getBounds();
        onBoundsRef.current?.({
          south: bounds.getSouth(),
          west: bounds.getWest(),
          north: bounds.getNorth(),
          east: bounds.getEast(),
        });
      });
      map.once("load", () => {
        if (!cancelled) setReady(true);
      });
      mapRef.current = map;
      observer = new ResizeObserver(() => map.resize());
      observer.observe(node);
    })();
    return () => {
      cancelled = true;
      observer?.disconnect();
      markersRef.current.forEach((marker) => marker.remove());
      markersRef.current = [];
      mapRef.current?.remove();
      mapRef.current = null;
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
    if (!ready || !map) return;
    let cancelled = false;
    (async () => {
      const maplibregl = await import("maplibre-gl");
      if (cancelled) return;
      markersRef.current.forEach((marker) => marker.remove());
      markersRef.current = [];
      const add = (lng: number, lat: number, element: HTMLElement) => {
        const marker = new maplibregl.Marker({ element, anchor: "center" }).setLngLat([lng, lat]).addTo(map);
        markersRef.current.push(marker);
      };
      if (route.length > 1) {
        const lineId = "drive-line";
        const data = {
          type: "Feature" as const,
          properties: {},
          geometry: { type: "LineString" as const, coordinates: route.map((point) => [point.lon, point.lat]) },
        };
        const source = map.getSource(lineId) as import("maplibre-gl").GeoJSONSource | undefined;
        if (source) source.setData(data);
        else {
          map.addSource(lineId, { type: "geojson", data });
          map.addLayer({
            id: lineId,
            type: "line",
            source: lineId,
            paint: { "line-color": "#0f766e", "line-width": 5, "line-opacity": 0.9 },
          });
        }
        for (const [point, color] of [
          [route[0], "#1eb8b0"],
          [route[route.length - 1], "#e8a317"],
        ] as const) {
          const dot = document.createElement("div");
          dot.style.cssText = `width:14px;height:14px;border-radius:999px;background:${color};border:2px solid #062a33`;
          add(point.lon, point.lat, dot);
        }
      } else if (map.getLayer("drive-line")) {
        map.removeLayer("drive-line");
        map.removeSource("drive-line");
      }
      if (you) {
        const dot = document.createElement("div");
        dot.className = "you-pin";
        dot.title = "You";
        add(you.lon, you.lat, dot);
      }
      for (const stop of stops) {
        const button = document.createElement("button");
        button.type = "button";
        button.title = stop.name;
        button.className = "pin-wrap";
        button.style.cssText = "border:0;background:transparent;padding:0;cursor:pointer";
        button.innerHTML = `<div class="${pinClass(stop, stop.id === selectedId)}">${STAR}</div>`;
        button.addEventListener("click", (event) => {
          event.stopPropagation();
          onSelectRef.current(stop.id);
        });
        add(stop.lon, stop.lat, button);
      }
      const signature = routeKey || `${you ? `${you.lat.toFixed(2)},${you.lon.toFixed(2)}` : "map"}:${nearKey}`;
      if (signature && frameKey.current !== signature) {
        frameKey.current = signature;
        const bounds = new maplibregl.LngLatBounds();
        const points = route.length > 1 ? route : [...(you ? [you] : []), ...stops.slice(0, 8)];
        for (const point of points) bounds.extend([point.lon, point.lat]);
        if (!bounds.isEmpty()) map.fitBounds(bounds, { padding: padding(), maxZoom: route.length > 1 ? 11 : 13, duration: 0 });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ready, stops, selectedId, route, routeKey, you, nearKey]);

  const seenSelection = useRef(false);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !selectedId) return;
    if (!seenSelection.current) {
      seenSelection.current = true;
      return;
    }
    const selected = stops.find((stop) => stop.id === selectedId);
    if (!selected) return;
    const point = map.project([selected.lon, selected.lat]);
    const box = map.getContainer().getBoundingClientRect();
    const inside = point.x > 24 && point.y > 24 && point.x < box.width - 24 && point.y < box.height - 24;
    if (!inside) map.easeTo({ center: [selected.lon, selected.lat], duration: 450 });
  }, [ready, selectedId, stops]);

  return <div ref={el} className="absolute inset-0" />;
}

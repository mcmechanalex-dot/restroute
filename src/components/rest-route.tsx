import { lazy, Suspense, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ChevronRight, ClipboardList, CloudSun, Heart, MapPin, Plus, Route, Search, SlidersHorizontal, Star } from "lucide-react";
import {
  CHECKLIST_NEEDS,
  CORRIDORS,
  EV_NETWORKS,
  FILTERS,
  SEED_STOPS,
  kmBetween,
  parseGpx,
  isOpenNow,
  travelNote,
  type Amenity,
  type Region,
  type Stop,
} from "@/data/stops";
import { Logo } from "@/components/logo";
import "leaflet/dist/leaflet.css";
const StopMap = lazy(() => import("@/components/stop-map").then((mod) => ({ default: mod.StopMap })));
import { getLivePlaces, searchFilterPlaces, watchPlaceChanges, type LivePlaces, type MapBounds, type PlaceChanges } from "@/lib/live-places";
import { RateDialog } from "@/components/rate-dialog";
import { AdvertiseDialog } from "@/components/advertise-dialog";
import { Dashboard } from "@/components/dashboard";
import { PrivacyCopy, TermsCopy } from "@/components/legal-notices";
import { placePhoto } from "@/lib/place-photo";
import { recentCheckAt, reviewClock } from "@/lib/review-time";
import { restPhrase } from "@/lib/rest-words";
import { checkWeather, findPlace, planTrip, FOOD_DIETS, type DietId, type TripConditions, type TripPlan } from "@/lib/trip-plan";
import { listStopChecks, saveStopCheck, type StopCheck } from "@/lib/stop-checks";
import { listGuestDetails, saveGuestDetails, type GuestAmenity } from "@/lib/stop-details";
import { createGuestStop, loadGuestStops, removeGuestStop, updateGuestStop } from "@/lib/guest-stops";
import { loadPlacePhotos } from "@/lib/place-photos";
import { OWNER_SESSION_KEY, checkOwnerSession, signInOwner } from "@/lib/owner-auth";

type View = "explore" | "business" | "revenue";
type FilterId = (typeof FILTERS)[number]["id"] | "saved";

const FAV_KEY = "restroute-favorites";
const EXTRA_KEY = "restroute-added";
const TERMS_KEY = "restroute_terms_accepted";
const CHECK_KEY = "restroute-checklist";
const RATE_KEY = "restroute-ratings";
const CHECKS_KEY = "restroute-checks";
const DRIVE_KEY = "restroute-drive-stops";
const CLOSURE_KEY = "restroute-closures";
const CLAIM_KEY = "restroute-claims";
const PHOTO_KEY = "restroute-photos";
const WEATHER_KEY = "restroute-weather";
const RECENT_KEY = "restroute-recent";

const DETAIL_CHOICES: { id: GuestAmenity; label: string }[] = [
  { id: "restroom", label: "Washroom" },
  { id: "accessible", label: "Accessible" },
  { id: "changing", label: "Changing station" },
  { id: "heated", label: "Heated" },
  { id: "family", label: "Family washroom" },
  { id: "picnic", label: "Picnic" },
  { id: "fuel", label: "Fuel" },
  { id: "food", label: "Food" },
];

type RecentView = { label: string; lat: number; lon: number; at: string };

type Closure = { id: string; what: string; at: string };
type OfferClaim = { id: string; name: string; offer: string; at: string };
type Visit = { id: string; stars: number; safety?: number; comment?: string; at: string };

function tileFilters(stop: Stop) {
  return FILTERS.filter(
    (item) => item.id !== "all" && item.id !== "open" && item.id !== "clean" && item.id !== "safety" && stop.amenities.includes(item.id as Amenity),
  );
}

function eateryNote(stop: Stop, pool: Stop[]) {
  if (!stop.amenities.includes("fuel")) return "";
  if (stop.amenities.includes("food")) return "Eat in";
  const beside = pool.some(
    (other) => other.id !== stop.id && other.amenities.includes("food") && kmBetween(stop.lat, stop.lon, other.lat, other.lon) <= 0.1,
  );
  return beside ? "Eatery next door" : "";
}

function freshClosure(closure: Closure) {
  return Date.now() - new Date(closure.at).getTime() < 18 * 60 * 60 * 1000;
}

function loadList(key: string): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function relevance(stop: Stop, corridor: string, filters: FilterId[], needle: string) {
  if (!stop.sponsored) return stop.rating;
  let score = 10 + stop.rating;
  if (corridor !== "All highways" && stop.corridor === corridor) score += 40;
  if (filters.some((filter) => filter !== "all" && filter !== "saved" && stop.amenities.includes(filter as Amenity))) score += 30;
  if (needle && `${stop.name} ${stop.highway} ${stop.location}`.toLowerCase().includes(needle)) score += 25;
  if (stop.discount) score += 15;
  return score;
}

function placeNeeds(filters: FilterId[], checklist: Amenity[]) {
  const kinds = [
    ...filters.flatMap((id) => {
      if (id === "all" || id === "saved") return [];
      if (id === "clean" || id === "safety" || id === "open") return ["rest"];
      return [id];
    }),
    ...checklist.filter((id) => id !== "open"),
  ];
  const unique = [...new Set(kinds)];
  const lead = ["restroom", "accessible"].filter((id) => unique.includes(id));
  return [...lead, ...unique.filter((id) => !lead.includes(id))].slice(0, 4);
}

function searchKinds(filters: FilterId[], checklist: Amenity[], onRoute: boolean, evNetwork: string) {
  const kinds = placeNeeds(filters, checklist);
  if (evNetwork !== "All EV networks" && !kinds.includes("ev")) kinds.push("ev");
  if (kinds.includes("restroom") || kinds.includes("accessible")) {
    const lead = ["restroom", "accessible"].filter((id) => kinds.includes(id));
    return [...lead, ...kinds.filter((id) => !lead.includes(id))].slice(0, 4);
  }
  if (kinds.length) return kinds.slice(0, 4);
  return ["rest", "fuel", "food"];
}

function stopKind(stop: Stop) {
  if (stop.tags?.includes("Rest area") || stop.highway === "REST AREA") return "Rest area";
  const labels: [Amenity, string][] = [
    ["fuel", "Fuel"],
    ["food", "Food"],
    ["ev", "EV charging"],
    ["picnic", "Picnic"],
    ["dump", "Sanidump"],
    ["dogpark", "Dog park"],
    ["pet", "Pet area"],
    ["showers", "Showers"],
    ["truck", "Truck"],
    ["rv", "RV"],
    ["park", "Park"],
    ["beach", "Beach"],
  ];
  return labels.find(([id]) => stop.amenities.includes(id))?.[1] || "Stop";
}

function formatAway(origin: { lat: number; lon: number }, stop: Stop) {
  const km = kmBetween(origin.lat, origin.lon, stop.lat, stop.lon);
  if (km < 1) return `${Math.max(1, Math.round(km * 1000))} m away`;
  return `${km < 10 ? km.toFixed(1) : Math.round(km)} km away`;
}

function scoreLine(stars: number) {
  const score = Math.max(1, Math.min(5, Math.round(stars)));
  const phrase = restPhrase(score);
  return phrase ? `${score} · ${phrase}` : String(score);
}

function directionsUrl(stop: Stop) {
  const apple = typeof navigator !== "undefined" && /iPhone|iPad|Macintosh/.test(navigator.userAgent);
  return apple
    ? `https://maps.apple.com/?daddr=${stop.lat},${stop.lon}&dirflg=d`
    : `https://www.google.com/maps/dir/?api=1&destination=${stop.lat},${stop.lon}`;
}

function meetsNeed(stop: Stop, need: Amenity) {
  if (need === "restroom") {
    return stop.amenities.includes("restroom") || /rest area|rest stop|services/i.test(`${stop.name} ${stop.highway}`);
  }
  return stop.amenities.includes(need);
}

const QUICK_FILTERS = ["restroom", "accessible", "fuel", "food", "ev", "picnic", "open", "dogpark"];
const SPARSE_FILTERS = ["heated", "showers", "wifi", "truck", "rv", "changing", "family", "free", "dump"];

function nearRoute(stop: Stop, route: { lat: number; lon: number }[]) {
  if (route.length < 2) return true;
  const step = Math.max(1, Math.floor(route.length / 70));
  for (let index = 0; index < route.length; index += step) {
    if (kmBetween(route[index].lat, route[index].lon, stop.lat, stop.lon) <= 80) return true;
  }
  const last = route[route.length - 1];
  return kmBetween(last.lat, last.lon, stop.lat, stop.lon) <= 80;
}

export function RestRouteApp() {
  const [view, setView] = useState<View>("explore");
  const [query, setQuery] = useState("");
  const [region, setRegion] = useState<"Canada + USA" | Region>("Canada + USA");
  const [corridor, setCorridor] = useState("All highways");
  const [minRating, setMinRating] = useState(0);
  const [filters, setFilters] = useState<FilterId[]>([]);
  const [filterHits, setFilterHits] = useState<Stop[]>([]);
  const [filterLoading, setFilterLoading] = useState(false);
  const [driveStops, setDriveStops] = useState<{ id: string; name: string }[]>([]);
  const [showDriveStop, setShowDriveStop] = useState(false);
  const [hideAds, setHideAds] = useState(false);
  const [evNetwork, setEvNetwork] = useState("All EV networks");
  const [checklist, setChecklist] = useState<Amenity[]>([]);
  const [route, setRoute] = useState<{ lat: number; lon: number }[]>([]);
  const [ratings, setRatings] = useState<Visit[]>([]);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [added, setAdded] = useState<Stop[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>("port-hope");
  const [ratingStop, setRatingStop] = useState<Stop | null>(null);
  const [showAd, setShowAd] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [editStop, setEditStop] = useState<Stop | null>(null);
  const [showCheck, setShowCheck] = useState(false);
  const [showSummary, setShowSummary] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [showTerms, setShowTerms] = useState(false);
  const [note, setNote] = useState("");
  const [accountNote, setAccountNote] = useState(false);
  const [owner, setOwner] = useState(false);
  const [showOwnerLogin, setShowOwnerLogin] = useState(false);
  const [ownerName, setOwnerName] = useState("");
  const [ownerPassword, setOwnerPassword] = useState("");
  const [ownerError, setOwnerError] = useState("");
  const [ownerBusy, setOwnerBusy] = useState(false);
  const [live, setLive] = useState<Stop[]>([]);
  const [guestStops, setGuestStops] = useState<Stop[]>([]);
  const [googlePhotos, setGooglePhotos] = useState<Record<string, string>>({});
  const [liveInfo, setLiveInfo] = useState<LivePlaces | null>(null);
  const [placeChanges, setPlaceChanges] = useState<PlaceChanges | null>(null);
  const [here, setHere] = useState<{ lat: number; lon: number } | null>(null);
  const [locateState, setLocateState] = useState<"pending" | "ready" | "denied">("pending");
  const [closures, setClosures] = useState<Closure[]>([]);
  const [reportStop, setReportStop] = useState<Stop | null>(null);
  const [checks, setChecks] = useState<Record<string, StopCheck>>({});
  const [details, setDetails] = useState<Record<string, GuestAmenity[]>>({});
  const [detailStop, setDetailStop] = useState<Stop | null>(null);
  const [recent, setRecent] = useState<RecentView[]>([]);
  const [showRecent, setShowRecent] = useState(false);
  const [claims, setClaims] = useState<OfferClaim[]>([]);
  const [startText, setStartText] = useState("");
  const [destText, setDestText] = useState("");
  const [diets, setDiets] = useState<DietId[]>([]);
  const [planning, setPlanning] = useState(false);
  const [tripPlan, setTripPlan] = useState<TripPlan | null>(null);
  const [areaWeather, setAreaWeather] = useState<TripConditions | null>(null);
  const [showWeather, setShowWeather] = useState(false);
  const [sheet, setSheet] = useState<"peek" | "stops" | "plan">("peek");
  const [searching, setSearching] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [lookAt, setLookAt] = useState<{ lat: number; lon: number; label: string; token: number } | null>(null);
  const [ownPhotos, setOwnPhotos] = useState<Record<string, string>>({});
  const [activeIdea, setActiveIdea] = useState<string | null>(null);
  const [mapBounds, setMapBounds] = useState<MapBounds | null>(null);
  const boundsHandler = useRef<(bounds: MapBounds, fromUser?: boolean) => void>(() => {});

  useEffect(() => {
    setFavorites(loadList(FAV_KEY));
    setChecklist(loadList(CHECK_KEY).filter((item): item is Amenity => CHECKLIST_NEEDS.some((need) => need.id === item)));
    try {
      const stored = JSON.parse(localStorage.getItem(EXTRA_KEY) || "[]");
      if (Array.isArray(stored)) setAdded(stored as Stop[]);
      const savedRatings = JSON.parse(localStorage.getItem(RATE_KEY) || "[]");
      if (Array.isArray(savedRatings)) setRatings(savedRatings as Visit[]);
      const savedChecks = JSON.parse(localStorage.getItem(CHECKS_KEY) || "{}");
      if (savedChecks && typeof savedChecks === "object") setChecks(savedChecks as Record<string, StopCheck>);
      const storedDrive = JSON.parse(localStorage.getItem(DRIVE_KEY) || "[]");
      if (Array.isArray(storedDrive)) setDriveStops(storedDrive.filter((item) => item && typeof item.name === "string"));
      const storedClaims = JSON.parse(localStorage.getItem(CLAIM_KEY) || "[]");
      if (Array.isArray(storedClaims)) setClaims(storedClaims as OfferClaim[]);
      const storedPhotos = JSON.parse(localStorage.getItem(PHOTO_KEY) || "{}");
      if (storedPhotos && typeof storedPhotos === "object") setOwnPhotos(storedPhotos as Record<string, string>);
      const storedRecent = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
      if (Array.isArray(storedRecent)) {
        setRecent(
          storedRecent.filter(
            (item) => item && typeof item.label === "string" && typeof item.lat === "number" && typeof item.lon === "number",
          ) as RecentView[],
        );
      }
      setShowWeather(localStorage.getItem(WEATHER_KEY) === "1");
      const storedClosures = JSON.parse(localStorage.getItem(CLOSURE_KEY) || "[]");
      if (Array.isArray(storedClosures)) setClosures(storedClosures as Closure[]);
    } catch {
      setAdded([]);
    }
    const token = localStorage.getItem(OWNER_SESSION_KEY) || "";
    if (token) {
      checkOwnerSession({ data: { token } })
        .then((result) => {
          if (result.ok) setOwner(true);
          else localStorage.removeItem(OWNER_SESSION_KEY);
        })
        .catch(() => localStorage.removeItem(OWNER_SESSION_KEY));
    }
  }, []);

  const stops = useMemo(() => {
    const seen = new Set<string>();
    const merged: Stop[] = [];
    for (const stop of [...guestStops, ...filterHits, ...live, ...added, ...SEED_STOPS]) {
      if (seen.has(stop.id)) continue;
      seen.add(stop.id);
      const extra = details[stop.id];
      merged.push(extra?.length ? { ...stop, amenities: [...new Set([...stop.amenities, ...extra])] } : stop);
    }
    return merged;
  }, [added, live, filterHits, details, guestStops]);

  const lookAtRef = useRef(lookAt);
  lookAtRef.current = lookAt;
  const routeRef = useRef(route);
  routeRef.current = route;

  useEffect(() => {
    const boundsRef: { current: MapBounds | null } = { current: null };
    let timer = 0;
    let stopped = false;
    async function pull(bounds: MapBounds) {
      try {
        const result = await getLivePlaces({ data: bounds });
        if (stopped) return;
        if (result.stops.length) {
          const focus = lookAtRef.current;
          if (focus && routeRef.current.length < 2) {
            const midLat = (bounds.south + bounds.north) / 2;
            const midLon = (bounds.west + bounds.east) / 2;
            if (kmBetween(focus.lat, focus.lon, midLat, midLon) > 40) return;
          }
          setLive(result.stops);
          setPlaceChanges(watchPlaceChanges(bounds, result.stops));
          const guests = await loadGuestStops({ data: bounds }).catch(() => [] as Stop[]);
          if (!stopped && guests.length) {
            setGuestStops((current) => {
              const seen = new Set(guests.map((stop) => stop.id));
              return [...guests, ...current.filter((stop) => !seen.has(stop.id))];
            });
          }
        }
        setLiveInfo(result);
      } catch {
        if (!stopped) setLiveInfo(null);
      }
    }
    let firstMove = true;
    let userMove = false;
    const onBounds = (bounds: MapBounds, fromUser = false) => {
      boundsRef.current = bounds;
      if (fromUser) userMove = true;
      window.clearTimeout(timer);
      const wait = firstMove ? 0 : 400;
      firstMove = false;
      timer = window.setTimeout(() => {
        const movedByUser = userMove;
        userMove = false;
        setMapBounds((current) => {
          if (!current) return bounds;
          const shift =
            Math.abs(current.south - bounds.south) +
            Math.abs(current.north - bounds.north) +
            Math.abs(current.west - bounds.west) +
            Math.abs(current.east - bounds.east);
          return shift < 0.25 ? current : bounds;
        });
        if (movedByUser && routeRef.current.length < 2) {
          const midLat = (bounds.south + bounds.north) / 2;
          const midLon = (bounds.west + bounds.east) / 2;
          const current = lookAtRef.current;
          if (!current || kmBetween(current.lat, current.lon, midLat, midLon) >= 6) {
            const next = { lat: midLat, lon: midLon, label: "this area", token: current?.token ?? 0 };
            lookAtRef.current = next;
            setLookAt(next);
          }
        }
        pull(bounds);
      }, wait);
    };
    const poll = window.setInterval(() => {
      if (boundsRef.current) pull(boundsRef.current);
    }, 120000);
    boundsHandler.current = onBounds;
    const around = (lat: number, lon: number) => ({ south: lat - 0.45, west: lon - 0.55, north: lat + 0.45, east: lon + 0.55 });
    let saved: { lat: number; lon: number } | null = null;
    try {
      const parsed = JSON.parse(localStorage.getItem("restroute-here") || "null");
      if (parsed && typeof parsed.lat === "number" && typeof parsed.lon === "number") saved = parsed;
    } catch {
      saved = null;
    }
    if (saved) {
      setHere(saved);
      setLocateState("ready");
      pull(around(saved.lat, saved.lon));
    }
    if (!navigator.geolocation) {
      setLocateState(saved ? "ready" : "denied");
    } else {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const nextHere = { lat: position.coords.latitude, lon: position.coords.longitude };
          setHere(nextHere);
          setLocateState("ready");
          localStorage.setItem("restroute-here", JSON.stringify(nextHere));
          pull(around(nextHere.lat, nextHere.lon));
        },
        () => setLocateState(saved ? "ready" : "denied"),
        { enableHighAccuracy: false, timeout: 4000, maximumAge: 300000 },
      );
    }
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      window.clearInterval(poll);
    };
  }, []);

  useEffect(() => {
    if (!showWeather) return;
    let stopped = false;
    const point = here ?? { lat: 43.7, lon: -79.4 };
    checkWeather({ data: { lat: point.lat, lon: point.lon, label: here ? "Your location" : "Near the map" } })
      .then((weather) => {
        if (!stopped) setAreaWeather(weather);
      })
      .catch(() => {
        if (!stopped) setAreaWeather(null);
      });
    return () => {
      stopped = true;
    };
  }, [here, showWeather]);

  const routeKey = route.length > 1 ? `${route.length}:${route[0].lat.toFixed(2)},${route[0].lon.toFixed(2)}:${route[route.length - 1].lat.toFixed(2)},${route[route.length - 1].lon.toFixed(2)}` : "";
  const boundsKey =
    route.length > 1 || here
      ? ""
      : mapBounds
        ? [mapBounds.south, mapBounds.west, mapBounds.north, mapBounds.east].map((value) => value.toFixed(1)).join(",")
        : "";

  useEffect(() => {
    const onRoute = route.length > 1;
    const kinds = searchKinds(filters, checklist, onRoute, evNetwork);
    const foodOn = filters.includes("food") || checklist.includes("food");
    const dietKinds = foodOn ? diets : [];
    const askedKinds = [...(dietKinds.length ? kinds.filter((kind) => kind !== "food") : kinds), ...dietKinds].slice(0, 6);
    if (!askedKinds.length) {
      setFilterLoading(false);
      return;
    }
    if (!onRoute && !lookAt && locateState === "pending") {
      setFilterLoading(true);
      return;
    }
    const origin = onRoute
      ? (here ?? route[0])
      : lookAt
        ? { lat: lookAt.lat, lon: lookAt.lon }
        : locateState === "ready" && here
          ? here
          : mapBounds
            ? { lat: (mapBounds.north + mapBounds.south) / 2, lon: (mapBounds.east + mapBounds.west) / 2 }
            : null;
    if (!origin) {
      setFilterLoading(false);
      return;
    }
    let stopped = false;
    setFilterLoading(true);
    const timer = window.setTimeout(() => {
      const country = region === "Canada" ? "ca" : region === "USA" ? "us" : "ca,us";
      const step = Math.max(1, Math.floor(route.length / 36));
      const points = onRoute ? route.filter((_, index) => index % step === 0).slice(0, 36) : [];
      const asked = placeNeeds(filters, checklist);
      searchFilterPlaces({
        data: {
          lat: origin.lat,
          lon: origin.lon,
          kinds: askedKinds,
          country,
          points,
        },
      })
        .then((found) => {
          if (stopped) return;
          const onDrive = onRoute ? found.filter((stop) => nearRoute(stop, route)) : found;
          const nearest = [...onDrive].sort(
            (a, b) => kmBetween(origin.lat, origin.lon, a.lat, a.lon) - kmBetween(origin.lat, origin.lon, b.lat, b.lon),
          );
          if (nearest.length) setFilterHits(nearest);
          else if (onRoute && !asked.length) setFilterHits((current) => (current.length ? current : nearest));
          else {
            setFilterHits((current) => current.filter((stop) => kmBetween(origin.lat, origin.lon, stop.lat, stop.lon) <= 40));
          }
          const close = nearest.find((stop) => kmBetween(origin.lat, origin.lon, stop.lat, stop.lon) <= 8);
          if (close) {
            setSelectedId((current) => (nearest.some((stop) => stop.id === current) ? current : close.id));
          }
          if (!nearest.length) setNote("");
        })
        .catch(() => {
          if (!stopped) setNote("Could not load nearby stops. Try again in a moment.");
        })
        .finally(() => {
          if (!stopped) setFilterLoading(false);
        });
    }, 250);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [filters, checklist, here, region, route, routeKey, boundsKey, evNetwork, locateState, diets, lookAt]);

  const visible = useMemo(() => {
    const pool = [...stops];
    const keep = (stop: Stop) => {
      if (hideAds && stop.sponsored) return false;
      const near = route.length > 1 ? null : lookAt ?? here;
      if (near && kmBetween(near.lat, near.lon, stop.lat, stop.lon) > 70) return false;
      if (route.length > 1 && !nearRoute(stop, route)) return false;
      if (region !== "Canada + USA" && stop.region !== region) return false;
      if (corridor !== "All highways") {
        const highway = `${stop.corridor} ${stop.highway} ${stop.name} ${stop.location}`.toLowerCase();
        if (!highway.includes(corridor.toLowerCase())) return false;
      }
      if (minRating > 0 && stop.rating < minRating) return false;
      if (evNetwork !== "All EV networks") {
        const listed = `${stop.evNetwork || ""} ${stop.name}`.toLowerCase();
        const wanted = evNetwork.toLowerCase();
        const brandHit = wanted.startsWith("tesla")
          ? listed.includes("tesla")
          : wanted.startsWith("petro")
            ? listed.includes("petro")
            : wanted === "flo"
              ? /(^|[^a-z])flo([^a-z]|$)/.test(listed)
              : wanted === "evgo"
                ? listed.includes("evgo")
                : listed.includes(wanted);
        if (!stop.amenities.includes("ev") || !brandHit) return false;
      }
      if (filters.includes("saved") && !favorites.includes(stop.id)) return false;
      if (filters.includes("clean") && stop.clean < 4) return false;
      if (filters.includes("safety") && stop.safety < 4) return false;
      if (filters.includes("food") && diets.length && !diets.every((diet) => stop.diets?.includes(diet))) return false;
      if (filters.includes("open")) {
        const siteClosed = closures.some((item) => item.id === stop.id && item.what === "Whole site" && freshClosure(item));
        if (siteClosed) return false;
        if (isOpenNow(stop.hours) === false) return false;
      }
      if (filters.includes("restroom") && !meetsNeed(stop, "restroom")) return false;
      if (filters.includes("accessible") && !stop.amenities.includes("accessible")) return false;
      if (filters.includes("familyeats") && !stop.amenities.includes("familyeats")) return false;
      const chosenFilters = filters.filter((id) => !["all", "saved", "clean", "safety", "open", "familyeats", "restroom", "accessible"].includes(id));
      if (chosenFilters.length) {
        const blob = `${stop.name} ${(stop.tags || []).join(" ")} ${stop.tip || ""} ${stop.highway}`.toLowerCase();
        const hit = chosenFilters.every((chosen) => {
          if (stop.amenities.includes(chosen as Amenity)) return true;
          const words = chosen === "dogpark" ? "dog park" : chosen === "scenic" ? "viewpoint" : chosen;
          return blob.includes(words);
        });
        if (!hit) return false;
      }
      return true;
    };
    const matched = pool.filter(keep);
    const shown = checklist.length ? matched.filter((stop) => checklist.every((need) => meetsNeed(stop, need))) : matched;
    const origin = lookAt ?? here;
    if (origin && route.length < 2) {
      return [...shown].sort(
        (a, b) => kmBetween(origin.lat, origin.lon, a.lat, a.lon) - kmBetween(origin.lat, origin.lon, b.lat, b.lon),
      );
    }
    return shown.sort((a, b) => relevance(b, corridor, filters, "") - relevance(a, corridor, filters, "") || b.rating - a.rating);
  }, [stops, region, corridor, minRating, filters, favorites, hideAds, evNetwork, checklist, route, closures, tripPlan, activeIdea, filterHits, here, lookAt, diets]);

  const showRail = filters.length > 0 ||
    corridor !== "All highways" ||
    minRating > 0 ||
    region !== "Canada + USA" ||
    evNetwork !== "All EV networks" ||
    checklist.length > 0 ||
    query.trim().length > 0;

  const month = new Date().getMonth();
  const seasonal =
    month >= 10 || month <= 2
      ? "Winter tip: Prioritize heated restrooms and well-lit stops."
      : "Summer tip: Look for shaded picnic areas and pet relief.";
  const gap =
    corridor !== "All highways" && visible.filter((stop) => stop.clean >= 4).length === 0
      ? `Gap alert: No highly rated stops on ${corridor} with these filters.`
      : "";
  const ratingTotal = stops.reduce((sum, stop) => sum + stop.reviews, 0) + ratings.length;

  function distanceFrom(stop: Stop) {
    if (route.length > 1) {
      let best = Number.POSITIVE_INFINITY;
      const step = Math.max(1, Math.floor(route.length / 40));
      for (let index = 0; index < route.length; index += step) {
        best = Math.min(best, kmBetween(route[index].lat, route[index].lon, stop.lat, stop.lon));
      }
      if (!Number.isFinite(best)) return "On this drive";
      if (best < 1) return "On this drive";
      return `${best < 10 ? best.toFixed(1) : Math.round(best)} km off this drive`;
    }
    const origin = lookAt ?? here;
    return origin ? formatAway(origin, stop) : stop.location;
  }

  const filterSummary = [
    ...FILTERS.filter((item) => filters.includes(item.id)).map((item) => item.label),
    ...FOOD_DIETS.filter((diet) => diets.includes(diet.id)).map((diet) => diet.label),
  ];
  const sparseMarks = [
    ...FILTERS.filter((item) => SPARSE_FILTERS.includes(item.id) && filters.includes(item.id)).map((item) => item.label),
    ...FOOD_DIETS.filter((diet) => diets.includes(diet.id)).map((diet) => diet.label),
  ];
  const ratingAsked = minRating > 0 || filters.includes("clean") || filters.includes("safety");
  const emptyReason = checklist.length
    ? "No place has every item on the checklist. Remove one and try again."
    : ratingAsked
      ? "No stop here has a high enough rating yet. Unrated places stay hidden so a high score means a high score."
      : corridor !== "All highways"
        ? `No stops are marked on ${corridor}. The public map often leaves the highway name blank.`
        : evNetwork !== "All EV networks"
          ? `No chargers near here are marked ${evNetwork}.`
          : sparseMarks.length
            ? `No stops here are marked ${sparseMarks.join(", ")} on the public map. A blank mark usually means the detail was never added, not that the stop lacks it.`
            : filters.length || diets.length
              ? `No place near here has ${filterSummary.join(" and ")}. Every chosen filter has to match. Clear one to see more.`
              : route.length > 1
              ? "No places came back for this drive."
              : "No matching places near you. Move the map or change a filter.";

  const visibleKey = visible.slice(0, 40).map((stop) => stop.id).join("|");
  useEffect(() => {
    const ids = visibleKey ? visibleKey.split("|") : [];
    if (!ids.length) return;
    let stopped = false;
    listStopChecks({ data: { ids } })
      .then((rows) => {
        if (stopped || !rows.length) return;
        setChecks((current) => {
          const merged = { ...current };
          for (const row of rows) {
            const previous = merged[row.stopId];
            if (!previous || previous.at < row.at) merged[row.stopId] = row;
          }
          localStorage.setItem(CHECKS_KEY, JSON.stringify(merged));
          return merged;
        });
      })
      .catch(() => undefined);
    listGuestDetails({ data: { ids } })
      .then((rows) => {
        if (stopped || !rows.length) return;
        setDetails((current) => {
          const merged = { ...current };
          for (const row of rows) merged[row.stopId] = row.amenities;
          return merged;
        });
      })
      .catch(() => undefined);
    return () => {
      stopped = true;
    };
  }, [visibleKey]);

  const photoKey = visible
    .slice(0, 6)
    .filter((stop) => !googlePhotos[stop.id] && !ownPhotos[stop.id] && !String(stop.image || "").startsWith("http"))
    .map((stop) => stop.id)
    .join("|");
  useEffect(() => {
    const places = visible
      .filter((stop) => photoKey.split("|").includes(stop.id))
      .slice(0, 6)
      .map((stop) => ({ id: stop.id, name: stop.name, lat: stop.lat, lon: stop.lon }));
    if (!places.length) return;
    let stopped = false;
    loadPlacePhotos({ data: { places } })
      .then((rows) => {
        if (stopped || !rows.length) return;
        setGooglePhotos((current) => {
          const next = { ...current };
          for (const row of rows) next[row.id] = row.url;
          return next;
        });
      })
      .catch(() => undefined);
    return () => {
      stopped = true;
    };
  }, [photoKey]);

  function rememberView(label: string, lat: number, lon: number) {
    const short = label.split(",")[0]?.trim();
    if (!short || short === "this area") return;
    setRecent((current) => {
      const next = [{ label: short, lat, lon, at: new Date().toISOString() }, ...current.filter((item) => item.label !== short)].slice(0, 12);
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      return next;
    });
  }

  function knownLine(stop: Stop) {
    const check = checks[stop.id];
    const visit = ratings.find((item) => item.id === stop.id);
    const at = !check ? visit?.at : !visit || check.at >= visit.at ? check.at : visit.at;
    if (!at) return "Listed on the public map";
    const clock = reviewClock(at);
    const word = check && (!visit || check.at >= visit.at) ? (check.clean ? "Clean" : "Not clean") : "Checked";
    return clock ? `${word} · ${clock.ago}` : word;
  }

  function markCheck(stopId: string, clean: boolean) {
    const optimistic: StopCheck = { stopId, clean, at: new Date().toISOString() };
    setChecks((current) => {
      const merged = { ...current, [stopId]: optimistic };
      localStorage.setItem(CHECKS_KEY, JSON.stringify(merged));
      return merged;
    });
    saveStopCheck({ data: { stopId, clean } })
      .then((saved) => {
        setChecks((current) => {
          const merged = { ...current, [saved.stopId]: saved };
          localStorage.setItem(CHECKS_KEY, JSON.stringify(merged));
          return merged;
        });
      })
      .catch(() => setNote("Saved on this phone. It could not be shared just now."));
  }

  function nextWashroom() {
    const origin = lookAt ?? here ?? (route[0] ? { lat: route[0].lat, lon: route[0].lon, label: "this drive" } : null);
    if (!origin) {
      setNote("Search a place, or use Near me, then ask for the next washroom.");
      return;
    }
    const nearby = stops.filter((stop) => kmBetween(origin.lat, origin.lon, stop.lat, stop.lon) <= 120 && meetsNeed(stop, "restroom"));
    const open = nearby.filter((stop) => isOpenNow(stop.hours) !== false);
    const ranked = [...(open.length ? open : nearby)].sort(
      (a, b) => kmBetween(origin.lat, origin.lon, a.lat, a.lon) - kmBetween(origin.lat, origin.lon, b.lat, b.lon),
    );
    const best = ranked[0];
    setSheet("stops");
    if (!best) {
      setNote("No washroom is listed within 120 km.");
      return;
    }
    const km = kmBetween(origin.lat, origin.lon, best.lat, best.lon);
    setSelectedId(best.id);
    setNote(
      km > 50
        ? `Next washroom is ${best.name}, ${formatAway(origin, best)}. That is a long gap, so plan the stop.`
        : `Next washroom is ${best.name}, ${formatAway(origin, best)}.`,
    );
  }

  const narrowed =
    filters.length > 0 ||
    diets.length > 0 ||
    checklist.length > 0 ||
    minRating > 0 ||
    corridor !== "All highways" ||
    region !== "Canada + USA" ||
    evNetwork !== "All EV networks";

  function clearNarrowing() {
    setFilters([]);
    setDiets([]);
    setChecklist([]);
    setMinRating(0);
    setCorridor("All highways");
    setRegion("Canada + USA");
    setEvNetwork("All EV networks");
    localStorage.setItem(CHECK_KEY, "[]");
  }

  function toggleFilter(id: FilterId) {
    setFilters((current) => (id === "all" ? [] : current.includes(id) ? current.filter((chosen) => chosen !== id) : [...current, id]));
    setSheet("stops");
  }

  function toggleFavorite(id: string) {
    setFavorites((current) => {
      const next = current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
      localStorage.setItem(FAV_KEY, JSON.stringify(next));
      return next;
    });
  }

  function saveRating(overall: number, safety: number, comment: string, photo: string | null) {
    if (!ratingStop) return;
    const at = new Date().toISOString();
    const next = [{ id: ratingStop.id, stars: overall, safety, comment, at }, ...ratings];
    setRatings(next);
    localStorage.setItem(RATE_KEY, JSON.stringify(next));
    if (photo) {
      setOwnPhotos((current) => {
        const trimmed = Object.fromEntries([...Object.entries({ ...current, [ratingStop.id]: photo })].slice(-12));
        localStorage.setItem(PHOTO_KEY, JSON.stringify(trimmed));
        return trimmed;
      });
    }
    const timed = reviewClock(at);
    setNote(`Saved “${restPhrase(overall)}” for ${ratingStop.name} at ${timed?.clock ?? "just now"}. ${timed?.expect ?? ""}`);
    setRatingStop(null);
  }

  function toggleWeather() {
    setShowWeather((value) => {
      const next = !value;
      localStorage.setItem(WEATHER_KEY, next ? "1" : "0");
      if (!next) setAreaWeather(null);
      return next;
    });
  }

  function focusCleanest() {
    const best = [...visible].filter((stop) => stop.clean >= 4).sort((a, b) => b.clean - a.clean)[0];
    if (!best) {
      setNote("No stop here has a cleanliness rating of 4 or better.");
      return;
    }
    setSelectedId(best.id);
    setSheet("peek");
    setNote(`Next clean stop is ${best.name}. ${best.safetyNote ?? ""}`.trim());
  }

  function addSponsored(draft: { name: string; corridor: string; discount: string; message: string; amenities: Amenity[] }) {
    const stop: Stop = {
      id: `biz-${Date.now()}`,
      name: draft.name,
      highway: `${draft.corridor} · SPONSORED LISTING`,
      corridor: draft.corridor,
      region: draft.corridor === "401" || draft.corridor === "Trans-Canada" ? "Canada" : "USA",
      location: draft.message || "Sponsored highway stop",
      rating: 4.5,
      reviews: 0,
      tags: ["Sponsored"],
      amenities: draft.amenities.length ? draft.amenities : ["open"],
      image: "/stops/onroute.jpg",
      lat: (lookAt ?? here)?.lat ?? 43.7,
      lon: (lookAt ?? here)?.lon ?? -79.4,
      safety: 4,
      clean: 4.2,
      sponsored: true,
      discount: draft.discount || undefined,
    };
    const next = [stop, ...added];
    setAdded(next);
    localStorage.setItem(EXTRA_KEY, JSON.stringify(next));
    setShowAd(false);
    setView("explore");
    setSelectedId(stop.id);
    setNote(`${draft.name} is now a sponsored card in the list.`);
  }

  function approach(stop: Stop) {
    if (here) return travelNote(here.lat, here.lon, stop);
    if (route.length) {
      let nearest = route[0];
      let best = Number.POSITIVE_INFINITY;
      for (const point of route) {
        const km = kmBetween(point.lat, point.lon, stop.lat, stop.lon);
        if (km < best) {
          best = km;
          nearest = point;
        }
      }
      return travelNote(nearest.lat, nearest.lon, stop, true);
    }
    return stop.distOffRoute ? `${stop.distOffRoute} off route` : "";
  }

  function saveClosure(what: string) {
    if (!reportStop) return;
    const next = [
      { id: reportStop.id, what, at: new Date().toISOString() },
      ...closures.filter((item) => !(item.id === reportStop.id && item.what === what)),
    ];
    setClosures(next);
    localStorage.setItem(CLOSURE_KEY, JSON.stringify(next));
    setNote(`${what} reported closed at ${reportStop.name}. That stays on this phone for 18 hours.`);
    setReportStop(null);
  }

  function claimOffer(stop: Stop) {
    if (!stop.sponsored || !stop.discount || claims.some((item) => item.id === stop.id)) return;
    const next = [{ id: stop.id, name: stop.name, offer: stop.discount, at: new Date().toISOString() }, ...claims];
    setClaims(next);
    localStorage.setItem(CLAIM_KEY, JSON.stringify(next));
    setNote(`Offer saved for ${stop.name}. The count stays on this phone.`);
  }

  function useMyLocation() {
    if (!navigator.geolocation) {
      setLocateState("denied");
      setNote("This browser cannot share your location. Type a city instead.");
      return;
    }
    setLocateState("pending");
    setRoute([]);
    setFilterHits([]);
    setQuery("");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const next = { lat: position.coords.latitude, lon: position.coords.longitude };
        setHere(next);
        setLocateState("ready");
        setStartText("Current location");
        setLookAt({ ...next, label: "You", token: Date.now() });
        rememberView("Near me", next.lat, next.lon);
        localStorage.setItem("restroute-here", JSON.stringify(next));
        setNote("Showing the closest stops to you.");
      },
      () => {
        setLocateState("denied");
        setNote("Location was blocked. Allow it to see the nearest stops.");
      },
      { enableHighAccuracy: false, timeout: 4000, maximumAge: 300000 },
    );
  }

  async function suggestTrip(override?: { start?: string; dest?: string }) {
    const start = override?.start ?? startText;
    const dest = override?.dest ?? destText;
    setPlanning(true);
    const needs = placeNeeds(filters, checklist);
    try {
      const next = await planTrip({
        data: { startText: start, destText: dest, startPoint: here, diets, needs },
      });
      setLookAt(null);
      setTripPlan(next);
      setActiveIdea(null);
      const line = next.path?.length ? next.path : next.line;
      if (line.length > 1) setRoute(line);
      const along = (next.stops?.length ? next.stops : next.ideas.flatMap((idea) => idea.stops)).filter((stop) =>
        line.length > 1 ? nearRoute(stop, line) : true,
      );
      if (along.length) {
        setFilterHits(along);
        setSelectedId(along[0].id);
      }
      setNote(
        line.length > 1
          ? along.length
            ? `${along.length} stops are on this drive${needs.length ? ` for ${needs.join(", ")}` : ""}.`
            : needs.length
              ? `Driving route is on the map. Looking for ${needs.join(", ")} along it.`
              : "The driving path is on the map."
          : next.ideas[0]
            ? `${next.ideas[0].title} is ready.`
            : next.assumptions[0] || "No stops found.",
      );
    } catch {
      setNote("The trip search did not answer. Try a city name.");
    } finally {
      setPlanning(false);
    }
  }

  async function runSearch(event: FormEvent) {
    event.preventDefault();
    const text = query.trim();
    if (!text) {
      setSheet("stops");
      return;
    }
    const parts = text.split(/\s+to\s+/i);
    if (parts.length === 2 && parts[0].trim() && parts[1].trim()) {
      const start = parts[0].trim();
      const dest = parts[1].trim();
      setStartText(start);
      setDestText(dest);
      setLookAt(null);
      setShowMore(false);
      setSheet("peek");
      await suggestTrip({ start, dest });
      return;
    }
    const needle = text.toLowerCase();
    const named = stops.find((stop) => stop.name.toLowerCase() === needle);
    if (named) {
      setSelectedId(named.id);
      setLookAt({ lat: named.lat, lon: named.lon, label: named.name, token: Date.now() });
      rememberView(named.name, named.lat, named.lon);
      setSheet("peek");
      setNote(`Showing ${named.name}.`);
      return;
    }
    setSearching(true);
    try {
      const place = await findPlace({ data: { query: text } });
      if (!place) {
        const partial = stops.find((stop) => stop.name.toLowerCase().includes(needle));
        if (partial) {
          setSelectedId(partial.id);
          setLookAt({ lat: partial.lat, lon: partial.lon, label: partial.name, token: Date.now() });
          rememberView(partial.name, partial.lat, partial.lon);
          setSheet("peek");
          setNote(`Showing ${partial.name}.`);
          return;
        }
        setNote("No place matched that search. Try a city, a stop name, or Calgary to Banff.");
        return;
      }
      setLookAt({ lat: place.lat, lon: place.lon, label: place.label, token: Date.now() });
      rememberView(place.label, place.lat, place.lon);
      setShowMore(false);
      setSheet("peek");
      setNote(`Showing stops near ${place.label}.`);
      const around = { south: place.lat - 0.45, west: place.lon - 0.55, north: place.lat + 0.45, east: place.lon + 0.55 };
      const result = await getLivePlaces({ data: around });
      if (result.stops.length) setLive(result.stops);
    } catch {
      setNote("The place search did not answer. Try a city name.");
    } finally {
      setSearching(false);
    }
  }

  async function submitOwnerLogin(event: FormEvent) {
    event.preventDefault();
    setOwnerBusy(true);
    setOwnerError("");
    try {
      const result = await signInOwner({ data: { username: ownerName, password: ownerPassword, stay: true } });
      if (!result.ok) {
        setOwnerError("That username or password is not right.");
        return;
      }
      localStorage.setItem(OWNER_SESSION_KEY, result.token);
      setOwner(true);
      setOwnerPassword("");
      setShowOwnerLogin(false);
      setView("revenue");
    } catch {
      setOwnerError("Sign-in did not answer. Try again.");
    } finally {
      setOwnerBusy(false);
    }
  }

  useEffect(() => {
    if (!note) return;
    const timer = window.setTimeout(() => setNote(""), 6000);
    return () => window.clearTimeout(timer);
  }, [note]);

  const featured = visible.find((stop) => stop.id === selectedId) ?? visible[0] ?? null;
  const timedVisit = (stop: Stop) => {
    const visit = ratings.find((item) => item.id === stop.id);
    const at = visit?.at || recentCheckAt(stop.recentPhoto);
    return { visit, timed: at ? reviewClock(at) : null, own: Boolean(visit) };
  };

  return (
    <div className="flex min-h-dvh min-w-0 flex-col overflow-x-hidden bg-paper text-ink lg:h-dvh">
      <header className="flex shrink-0 flex-wrap items-center gap-2 bg-navy px-3 py-2 text-card sm:gap-3 sm:px-5">
        <button type="button" onClick={() => setView("explore")} className="flex items-center gap-2 font-extrabold tracking-tight" aria-label="RestRoute home">
          <Logo />
        </button>
      </header>

      {view === "revenue" && owner ? (
        <Dashboard
          claims={claims}
          ratings={ratings.length}
          saved={favorites.length}
          places={visible.length}
          onLock={() => {
            localStorage.removeItem(OWNER_SESSION_KEY);
            setOwner(false);
            setView("explore");
          }}
        />
      ) : (
        <div className="relative min-h-0 flex-1">
          <Suspense fallback={<div className="absolute inset-0 bg-paper" />}>
          <StopMap
            stops={visible}
            selectedId={selectedId}
            onSelect={(id) => {
              setSelectedId(id);
              setSheet("peek");
            }}
            onBounds={(bounds, fromUser) => boundsHandler.current(bounds, fromUser)}
            you={here}
            route={route}
            focus={lookAt}
          />
          </Suspense>
          <div className="pointer-events-none absolute inset-x-0 top-0 z-[500] flex flex-col gap-2 p-3 lg:pl-[25rem]">
            <form onSubmit={runSearch} className="pointer-events-auto w-full max-w-xl rounded-3xl bg-card p-2 shadow-lg">
              <div className="flex items-center gap-2">
                <label className="flex min-w-0 flex-1 items-center gap-2 rounded-full bg-paper px-3">
                  <Search className="size-4 shrink-0 text-teal-deep" />
                  <input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="City, stop, or Calgary to Banff"
                    aria-label="Search for a city, a stop, or a route"
                    className="h-11 w-full bg-transparent text-sm text-navy outline-none placeholder:text-muted"
                  />
                </label>
                <button type="submit" disabled={searching || planning} className="h-11 shrink-0 rounded-full bg-teal px-4 text-sm font-semibold text-navy disabled:opacity-60">
                  {searching || planning ? "Finding…" : "Search"}
                </button>
                <button type="button" onClick={useMyLocation} aria-label="Near me" className="inline-flex h-11 shrink-0 items-center gap-1 rounded-full bg-navy px-3 text-sm font-semibold text-card">
                  <MapPin className="size-4" /> Near me
                </button>
              </div>
            </form>
            <div className="pointer-events-auto flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={nextWashroom}
                className="inline-flex h-10 items-center gap-1.5 rounded-full bg-navy px-3 text-sm font-semibold text-card shadow"
              >
                Next washroom
              </button>
              <button
                type="button"
                onClick={() => setShowAdd(true)}
                className="inline-flex h-10 items-center gap-1.5 rounded-full bg-card px-3 text-sm font-semibold text-navy shadow"
              >
                <Plus className="size-4" /> Add new stop
              </button>
              <button
                type="button"
                aria-pressed={showWeather}
                onClick={toggleWeather}
                className={`inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-sm font-semibold shadow ${showWeather ? "bg-teal text-navy" : "bg-card text-navy"}`}
              >
                <CloudSun className="size-4" /> Weather
              </button>
              <button
                type="button"
                aria-pressed={showMore}
                onClick={() => setShowMore((value) => !value)}
                className={`inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-sm font-semibold shadow ${showMore ? "bg-teal text-navy" : "bg-card text-navy"}`}
              >
                <SlidersHorizontal className="size-4" /> More
              </button>
            </div>
            <div className="pointer-events-auto flex gap-2 overflow-x-auto pb-1">
              {QUICK_FILTERS.map((id) => FILTERS.find((item) => item.id === id)).filter((item): item is (typeof FILTERS)[number] => Boolean(item)).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={filters.includes(item.id)}
                  onClick={() => toggleFilter(item.id)}
                  className={`shrink-0 rounded-full px-3 py-1.5 text-sm shadow ${
                    filters.includes(item.id) ? "bg-navy font-semibold text-card ring-2 ring-teal" : "bg-card text-navy"
                  }`}
                >
                  {item.label}
                </button>
              ))}
              {narrowed ? (
                <button type="button" onClick={clearNarrowing} className="shrink-0 rounded-full bg-navy px-3 py-1.5 text-sm font-semibold text-card shadow">
                  Clear
                </button>
              ) : null}
            </div>
            <p className="pointer-events-none w-fit max-w-xl rounded-full bg-card/95 px-3 py-1 text-xs font-semibold text-navy shadow">
              {filterLoading ? "Updating the map and the list…" : `${visible.length} ${visible.length === 1 ? "place" : "places"}`}
              {filterSummary.length ? ` with ${filterSummary.join(" and ")}` : " on the map"}
            </p>
            {filters.includes("food") ? (
              <div className="pointer-events-auto flex gap-2 overflow-x-auto pb-1">
                {FOOD_DIETS.map((diet) => (
                  <button
                    key={diet.id}
                    type="button"
                    onClick={() => {
                      setDiets((current) => (current.includes(diet.id) ? current.filter((item) => item !== diet.id) : [...current, diet.id]));
                      setSheet("stops");
                    }}
                    className={`shrink-0 rounded-full px-3 py-1.5 text-sm shadow ${diets.includes(diet.id) ? "bg-teal font-semibold text-navy" : "bg-card"}`}
                  >
                    {diet.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() =>
                    toggleFilter("familyeats")
                  }
                  className={`shrink-0 rounded-full px-3 py-1.5 text-sm shadow ${filters.includes("familyeats") ? "bg-teal font-semibold text-navy" : "bg-card"}`}
                >
                  Family friendly
                </button>
              </div>
            ) : null}
            {showMore ? (
              <div className="pointer-events-auto max-h-[42dvh] max-w-xl overflow-y-auto rounded-3xl bg-card p-3 shadow-lg">
                <div className="grid grid-cols-2 gap-2">
                    <select value={region} onChange={(event) => setRegion(event.target.value as "Canada + USA" | Region)} aria-label="Country" className="h-10 rounded-xl border border-line bg-card px-2 text-sm">
                      <option>Canada + USA</option>
                      <option>Canada</option>
                      <option>USA</option>
                    </select>
                    <select value={corridor} onChange={(event) => setCorridor(event.target.value)} aria-label="Highway" className="h-10 rounded-xl border border-line bg-card px-2 text-sm">
                      {CORRIDORS.map((item) => (
                        <option key={item}>{item}</option>
                      ))}
                    </select>
                    <select value={String(minRating)} onChange={(event) => setMinRating(Number(event.target.value))} aria-label="Minimum rating" className="h-10 rounded-xl border border-line bg-card px-2 text-sm">
                      <option value="0">Any rest</option>
                      <option value="3">3 · A short rest or better</option>
                      <option value="4">4 · Worth the rest or better</option>
                      <option value="5">5 · Returning to rest</option>
                    </select>
                    <select value={evNetwork} onChange={(event) => setEvNetwork(event.target.value)} className="h-10 rounded-xl border border-line bg-card px-2 text-sm" aria-label="EV network">
                      {EV_NETWORKS.map((item) => (
                        <option key={item}>{item}</option>
                      ))}
                    </select>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {FILTERS.filter((item) => item.id === "all" || !QUICK_FILTERS.includes(item.id)).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => toggleFilter(item.id)}
                        className={`rounded-full border px-3 py-1 text-xs ${
                          (item.id === "all" ? filters.length === 0 : filters.includes(item.id)) ? "border-teal bg-teal font-semibold text-navy" : "border-line bg-card"
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setFilters((current) => (current.includes("saved") ? current.filter((chosen) => chosen !== "saved") : [...current, "saved"]))}
                      className={`rounded-full border px-3 py-1 text-xs ${filters.includes("saved") ? "border-teal bg-mint font-semibold text-teal-deep" : "border-line bg-card"}`}
                    >
                      Saved
                    </button>
                    <button
                      type="button"
                      onClick={() => setHideAds((value) => !value)}
                      className={`rounded-full border px-3 py-1 text-xs ${hideAds ? "border-teal bg-mint font-semibold text-teal-deep" : "border-line bg-card"}`}
                    >
                      Hide sponsored
                    </button>
                    <details className="w-full">
                      <summary className="cursor-pointer text-xs font-semibold text-navy">Trip tools</summary>
                      <div className="mt-2 flex flex-wrap gap-2">
                    <button type="button" onClick={() => setShowCheck(true)} className="inline-flex items-center gap-1 rounded-full border border-line bg-card px-3 py-1 text-xs">
                      <ClipboardList className="size-3.5" /> Checklist
                    </button>
                    <button type="button" onClick={focusCleanest} className="inline-flex items-center gap-1 rounded-full bg-teal-deep px-3 py-1 text-xs font-semibold text-card">
                      Next clean stop
                    </button>
                    <button type="button" onClick={() => setShowAdd(true)} className="inline-flex items-center gap-1 rounded-full bg-green px-3 py-1 text-xs font-semibold text-card">
                      <Plus className="size-3.5" /> Add new stop
                    </button>
                    <button type="button" onClick={() => setShowDriveStop(true)} className="rounded-full border border-navy px-3 py-1 text-xs font-semibold text-navy">
                      Add a stop on this drive
                    </button>
                    <label className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-line bg-card px-3 py-1 text-xs">
                      <Route className="size-3.5 text-teal-deep" /> Import GPX
                      <input
                        type="file"
                        accept=".gpx,application/gpx+xml,text/xml"
                        className="sr-only"
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          if (!file) return;
                          file.text().then((text) => {
                            const points = parseGpx(text);
                            setRoute(points);
                            setLookAt(null);
                            setNote(points.length ? `Route loaded. Stops within 80 km stay on the list.` : "That GPX file had no route points.");
                          });
                        }}
                      />
                    </label>
                    {route.length ? (
                      <button type="button" onClick={() => { setRoute([]); setFilterHits([]); setNote("Route cleared."); }} className="rounded-full border border-line px-3 py-1 text-xs">
                        Clear route
                      </button>
                    ) : null}
                      </div>
                    </details>
                  </div>
                
              </div>
            ) : null}
            {showWeather ? (
              <p className="pointer-events-auto max-w-md rounded-2xl bg-card/95 px-3 py-2 text-xs text-ink shadow">
                {areaWeather?.summary || "Checking the weather…"}
              </p>
            ) : null}
            {note ? (
              <button type="button" onClick={() => setNote("")} className="pointer-events-auto max-w-md rounded-2xl bg-mint px-3 py-2 text-left text-xs text-teal-deep shadow">
                {note}
              </button>
            ) : null}
          </div>

          <p className="pointer-events-auto absolute inset-x-0 bottom-0 z-[600] bg-navy/92 px-3 py-1.5 text-center text-[11px] leading-5 text-card/90 lg:left-[25rem]">
            Places ©{" "}
            <a className="underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
              OpenStreetMap
            </a>{" "}
            contributors · Map tiles © Esri · <a className="underline" href="/privacy">Privacy</a>
            {" · "}
            <a className="underline" href="/terms">Terms</a>
          </p>
          <aside
            className={`absolute inset-x-0 bottom-8 z-[500] flex flex-col rounded-t-3xl bg-card shadow-[0_-12px_40px_rgb(6_42_51/0.18)] ${
              sheet === "peek" ? "h-[9.25rem]" : sheet === "stops" ? "h-[min(62dvh,34rem)]" : "h-[min(78dvh,42rem)]"
            } lg:bottom-4 lg:left-4 lg:right-auto lg:top-4 lg:h-auto lg:max-h-[calc(100%-2rem)] lg:w-[23rem] lg:rounded-3xl`}
          >
            <button
              type="button"
              onClick={() => setSheet((current) => (current === "peek" ? "stops" : "peek"))}
              className="flex items-center justify-center gap-2 py-2 text-sm font-semibold text-navy lg:hidden"
              aria-label={sheet === "peek" ? "Show the stop list" : "Show the map"}
            >
              <span className="h-1.5 w-10 rounded-full bg-line" />
              {sheet === "peek" ? "Stops" : "Map"}
            </button>
            <div className="flex items-center justify-between gap-2 px-4 pb-2">
              <div className="min-w-0">
                <h2 className="truncate font-bold">{route.length > 1 ? "Stops on this drive" : lookAt?.label === "this area" ? "Around this area" : lookAt && lookAt.label !== "You" ? `Near ${lookAt.label.split(",")[0]}` : here || lookAt ? "Nearest to you" : "Rest stops"}</h2>
                <p className="text-xs text-muted">
                  {showRecent ? "Searches you can reopen" : filterLoading && visible.length === 0 ? "Loading…" : `${visible.length} ${visible.length === 1 ? "place" : "places"}`}
                  {!showRecent && filterSummary.length ? ` · ${filterSummary.join(" · ")}` : ""}
                </p>
              </div>
              <button
                type="button"
                aria-pressed={showRecent}
                onClick={() => {
                  setShowRecent((value) => !value);
                  setSheet("stops");
                }}
                className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ${showRecent ? "bg-navy text-card" : "bg-paper text-navy"}`}
              >
                Recent
              </button>
            </div>
            {sheet === "peek" && !featured ? (
              <p className="mx-3 mb-3 text-sm text-muted lg:hidden">{emptyReason}</p>
            ) : null}
            {sheet === "peek" && featured ? (
              <div className="mx-3 mb-3 flex items-center gap-2 lg:hidden">
              <button type="button" onClick={() => setSheet("stops")} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                <img src={placePhoto(featured, ownPhotos[featured.id] || googlePhotos[featured.id])} alt="" className="size-14 shrink-0 rounded-xl object-cover" />
                <span className="min-w-0">
                  <span className="block truncate font-bold">{featured.name}</span>
                  <span className="block truncate text-xs text-muted">{distanceFrom(featured)}</span>
                  <span className="block truncate text-xs font-semibold text-teal-deep">{knownLine(featured)}</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted" />
              </button>
              <a href={directionsUrl(featured)} target="_blank" rel="noreferrer" className="shrink-0 rounded-full bg-teal px-3 py-2 text-xs font-semibold text-navy">
                Directions
              </a>
              </div>
            ) : null}
            <div className={`min-h-0 flex-1 overflow-y-auto px-3 pb-4 ${sheet === "peek" ? "hidden lg:block" : ""}`}>
              {route.length > 1 && tripPlan?.ideas.length ? (
                <div className="mb-3 grid gap-2">
                  {tripPlan.ideas.map((idea) => (
                    <button
                      key={idea.id}
                      type="button"
                      onClick={() => {
                        setActiveIdea(idea.id);
                        if (idea.stops[0]) setSelectedId(idea.stops[0].id);
                      }}
                      className={`rounded-xl p-3 text-left ${activeIdea === idea.id ? "bg-teal text-navy" : "bg-paper"}`}
                    >
                      <p className="text-sm font-bold">{idea.title}</p>
                      <p className="mt-1 text-xs">{idea.why}</p>
                    </button>
                  ))}
                </div>
              ) : null}
              {driveStops.length ? (
                <div className="mb-3 rounded-2xl border border-navy bg-card p-3">
                  <p className="text-sm font-bold">Stops on this drive</p>
                  <ul className="mt-1 space-y-1 text-sm">
                    {driveStops.map((item, index) => (
                      <li key={item.id}>{index + 1}. {item.name}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {showRecent ? (
                recent.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-line p-4 text-sm text-muted">
                    Places you search will show up here, so you can reopen them when the signal drops.
                  </p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {recent.map((item) => (
                      <button
                        key={`${item.label}-${item.at}`}
                        type="button"
                        onClick={() => {
                          setLookAt({ lat: item.lat, lon: item.lon, label: item.label, token: Date.now() });
                          setShowRecent(false);
                          setSheet("peek");
                        }}
                        className="rounded-2xl border border-line bg-card px-3 py-3 text-left"
                      >
                        <span className="block font-bold">{item.label}</span>
                        <span className="mt-0.5 block text-xs text-muted">{reviewClock(item.at)?.ago ?? "Viewed"}</span>
                      </button>
                    ))}
                  </div>
                )
              ) : filterLoading && visible.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-line p-4 text-sm text-muted">
                  {route.length > 1 ? "Finding places along this drive…" : lookAt ? `Loading places near ${lookAt.label.split(",")[0]}…` : "Loading the nearest places…"}
                </p>
              ) : visible.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-line p-4 text-sm text-muted">
                  {emptyReason}
                </p>
              ) : (
                <div className="flex flex-col gap-2">
                  {visible.map((stop) => {
                    const { visit, timed, own } = timedVisit(stop);
                    const history = ratings.filter((item) => item.id === stop.id);
                    const marks = tileFilters(stop);
                    const eatery = eateryNote(stop, stops);
                    const googlePhoto = !ownPhotos[stop.id] && googlePhotos[stop.id] ? googlePhotos[stop.id] : "";
                    return (
                      <article key={stop.id} className={`overflow-hidden rounded-2xl border bg-card ${selectedId === stop.id ? "border-teal" : "border-line"}`}>
                        <button type="button" onClick={() => setSelectedId(stop.id)} className="flex w-full gap-3 p-2 text-left">
                          <span className="relative h-20 w-24 shrink-0">
                            <img src={placePhoto(stop, ownPhotos[stop.id] || googlePhoto)} alt="" className="h-20 w-24 rounded-xl object-cover" />
                            {googlePhoto ? <span className="absolute bottom-1 left-1 rounded bg-navy/80 px-1 text-[9px] font-semibold text-card">Google</span> : null}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-bold">{stop.name}</span>
                            <span className="mt-0.5 block truncate text-xs text-muted">{distanceFrom(stop)} · {stopKind(stop)}{stop.diets?.length ? ` · ${stop.diets.join(", ")}` : ""}</span>
                            {eatery ? <span className="mt-1 block text-xs font-semibold text-teal-deep">{eatery}</span> : null}
                            {marks.length ? (
                              <span className="mt-1 flex flex-wrap gap-1">
                                {marks.map((mark) => (
                                  <span
                                    key={mark.id}
                                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${filters.includes(mark.id) ? "bg-navy text-card" : "bg-paper text-navy"}`}
                                  >
                                    {mark.label}
                                  </span>
                                ))}
                              </span>
                            ) : null}
                            <span className={`mt-1 block text-xs font-semibold ${knownLine(stop).startsWith("Listed") ? "text-muted" : knownLine(stop).startsWith("Not clean") ? "text-warn" : "text-teal-deep"}`}>
                              {knownLine(stop)}
                            </span>
                            <span className="mt-1 flex items-center gap-1 text-xs text-muted">
                              <Star className="size-3.5 fill-gold text-gold" />
                              {visit ? scoreLine(visit.stars) : stop.reviews > 0 ? scoreLine(stop.rating) : "No rating yet"}
                            </span>
                            {details[stop.id]?.length ? (
                              <span className="mt-1 block text-xs text-teal-deep">
                                Guest added: {details[stop.id].map((id) => DETAIL_CHOICES.find((choice) => choice.id === id)?.label || id).join(", ")}
                              </span>
                            ) : null}
                            {timed ? (
                              <span className={`mt-1 block text-xs ${timed.fresh ? "text-teal-deep" : "text-warn"}`}>
                                {own ? "Your visit" : "Last check"} {timed.clock} · {timed.ago}. {timed.expect}
                              </span>
                            ) : (
                              <span className="mt-1 block text-xs text-muted">No timed visit yet</span>
                            )}
                          </span>
                        </button>
                        {selectedId === stop.id && history.length > 1 ? (
                          <ul className="space-y-1 px-3 pb-2 text-xs text-muted">
                            {history.map((item) => {
                              const clock = reviewClock(item.at);
                              return (
                                <li key={item.at}>
                                  {scoreLine(item.stars)} · {clock?.clock} · {clock?.ago}. {clock?.expect}
                                </li>
                              );
                            })}
                          </ul>
                        ) : null}
                        <div className="flex flex-wrap gap-1 px-2 pb-2">
                          <button type="button" onClick={() => toggleFavorite(stop.id)} className="inline-flex items-center gap-1 rounded-full bg-paper px-2 py-1 text-xs font-semibold" aria-label={favorites.includes(stop.id) ? "Saved" : "Save"}>
                            <Heart className={`size-3.5 ${favorites.includes(stop.id) ? "fill-warn text-warn" : "text-muted"}`} />
                            {favorites.includes(stop.id) ? "Saved" : "Save"}
                          </button>
                          <button type="button" onClick={() => markCheck(stop.id, true)} className="rounded-full bg-teal px-2 py-1 text-xs font-semibold text-navy">
                            Clean
                          </button>
                          <button type="button" onClick={() => markCheck(stop.id, false)} className="rounded-full bg-paper px-2 py-1 text-xs font-semibold text-navy">
                            Not clean
                          </button>
                          <button type="button" onClick={() => setRatingStop(stop)} className="rounded-full bg-paper px-2 py-1 text-xs font-semibold text-teal-deep">
                            Rate
                          </button>
                          <button type="button" onClick={() => setDetailStop(stop)} className="rounded-full bg-paper px-2 py-1 text-xs font-semibold text-teal-deep">
                            Add details
                          </button>
                          {stop.tags.includes("Guest") ? (
                            <button type="button" onClick={() => setEditStop(stop)} className="rounded-full bg-paper px-2 py-1 text-xs font-semibold text-navy">
                              Edit
                            </button>
                          ) : null}
                          <a href={directionsUrl(stop)} target="_blank" rel="noreferrer" className="rounded-full bg-teal px-2 py-1 text-xs font-semibold text-navy">
                            Directions
                          </a>
                          <button type="button" onClick={() => setReportStop(stop)} className="rounded-full bg-paper px-2 py-1 text-xs font-semibold text-muted">
                            Report closed
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
              <p className="mt-3 px-1 text-xs leading-relaxed text-muted">
                <a href="/privacy" className="underline">Privacy</a>
                {" · "}
                <a href="/terms" className="underline">Terms</a>
                {" · "}
                <button type="button" className="underline" onClick={() => setShowAd(true)}>For business</button>
                {" · "}
                <button type="button" className="underline" onClick={() => (owner ? setView("revenue") : setShowOwnerLogin(true))}>
                  {owner ? "Analytics" : "Owner"}
                </button>
                {" · "}
                Places © <a className="underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors. Map tiles © Esri.
              </p>
            </div>
          </aside>
        </div>
      )}

      {ratingStop ? <RateDialog stop={ratingStop} onClose={() => setRatingStop(null)} onSave={saveRating} /> : null}
      {detailStop ? (
        <DetailDialog
          stop={detailStop}
          listed={detailStop.amenities}
          onClose={() => setDetailStop(null)}
          onSave={async (amenities) => {
            const saved = await saveGuestDetails({ data: { stopId: detailStop.id, amenities } });
            setDetails((current) => ({ ...current, [saved.stopId]: saved.amenities }));
            setDetailStop(null);
            setNote(`Details added for ${detailStop.name}. The next guest can see them.`);
          }}
        />
      ) : null}
      {reportStop ? (
        <Panel title={`Report ${reportStop.name}`} onClose={() => setReportStop(null)} action="Cancel">
          <p className="mt-2 text-sm text-muted">Only you will see this. It stays on this phone for 18 hours and is not shared with other travelers.</p>
          <div className="mt-3 grid gap-2">
            {["Washroom", "Water", "Fuel", "EV charging", "Whole site"].map((what) => (
              <button key={what} type="button" onClick={() => saveClosure(what)} className="rounded-xl border border-line px-3 py-2 text-left text-sm font-semibold">
                {what} is closed
              </button>
            ))}
          </div>
        </Panel>
      ) : null}
      {showAd ? <AdvertiseDialog onClose={() => { setShowAd(false); setView("explore"); }} onSubmit={addSponsored} /> : null}
      {(showAdd || editStop) ? (
        <AddStopDialog
          key={editStop?.id || "new"}
          origin={editStop ? { lat: editStop.lat, lon: editStop.lon } : lookAt ?? here ?? { lat: 43.7, lon: -79.4 }}
          start={editStop ? { id: editStop.id, name: editStop.name, amenities: editStop.amenities } : undefined}
          onClose={() => {
            setShowAdd(false);
            setEditStop(null);
          }}
          onDelete={
            editStop
              ? async () => {
                  await removeGuestStop({ data: { id: editStop.id } });
                  setGuestStops((current) => current.filter((item) => item.id !== editStop.id));
                  setEditStop(null);
                  setShowAdd(false);
                  setNote(`${editStop.name} was removed.`);
                }
              : undefined
          }
          onSave={async (stop) => {
            if (stop.id.startsWith("guest-")) {
              const saved = await updateGuestStop({
                data: { id: stop.id, name: stop.name, lat: stop.lat, lon: stop.lon, amenities: stop.amenities },
              });
              if (saved) setGuestStops((current) => current.map((item) => (item.id === saved.id ? saved : item)));
              setEditStop(null);
              setNote(`${stop.name} was updated.`);
              return;
            }
            const saved = await createGuestStop({
              data: { name: stop.name, lat: stop.lat, lon: stop.lon, amenities: stop.amenities },
            });
            setGuestStops((current) => [saved, ...current.filter((item) => item.id !== saved.id)]);
            setSelectedId(saved.id);
            setShowAdd(false);
            setSheet("stops");
            setNote(`${saved.name} was added. Other guests can see it.`);
          }}
        />
      ) : null}
      {showDriveStop ? (
        <DriveStopDialog
          onClose={() => setShowDriveStop(false)}
          onSave={(name) => {
            const next = [...driveStops, { id: `drive-${Date.now()}`, name }];
            setDriveStops(next);
            localStorage.setItem(DRIVE_KEY, JSON.stringify(next));
            setShowDriveStop(false);
            setNote(`${name} was added as a stop on this drive, not as a rest area.`);
          }}
        />
      ) : null}
      {showOwnerLogin ? (
        <div className="fixed inset-0 z-[800] flex items-center justify-center bg-navy/50 p-4">
          <form onSubmit={submitOwnerLogin} className="w-full max-w-md rounded-3xl bg-card p-5">
            <h2 className="text-xl font-extrabold">Analytics sign-in</h2>
            <p className="mt-2 text-sm text-muted">This desk is only for you. Travelers do not need an account to use the map.</p>
            <label className="mt-4 block text-sm font-semibold">
              Username
              <input
                autoFocus
                autoComplete="username"
                value={ownerName}
                onChange={(event) => setOwnerName(event.target.value)}
                className="mt-1 h-11 w-full rounded-xl border border-line px-3 font-normal"
              />
            </label>
            <label className="mt-3 block text-sm font-semibold">
              Password
              <input
                type="password"
                autoComplete="current-password"
                value={ownerPassword}
                onChange={(event) => setOwnerPassword(event.target.value)}
                className="mt-1 h-11 w-full rounded-xl border border-line px-3 font-normal"
              />
            </label>
            {ownerError ? <p className="mt-3 text-sm text-warn">{ownerError}</p> : null}
            <button type="submit" disabled={ownerBusy} className="mt-4 w-full rounded-xl bg-green py-2.5 text-sm font-semibold text-card disabled:opacity-60">
              {ownerBusy ? "Checking…" : "View analytics"}
            </button>
            <button type="button" onClick={() => setShowOwnerLogin(false)} className="mt-2 w-full rounded-xl py-2 text-sm font-semibold text-muted">
              Cancel
            </button>
          </form>
        </div>
      ) : null}
      {accountNote ? (
        <div className="fixed inset-0 z-[800] flex items-center justify-center bg-navy/50 p-4">
          <div role="dialog" className="w-full max-w-md rounded-3xl bg-card p-5">
            <h2 className="text-xl font-extrabold">No account needed</h2>
            <p className="mt-2 text-sm text-muted">
              Ratings, photos, and saved stops stay in this browser. RestRoute does not ask you to sign in to use the map.
            </p>
            <button
              type="button"
              onClick={() => setAccountNote(false)}
              className="mt-4 w-full rounded-xl bg-green py-2.5 text-sm font-semibold text-card"
            >
              Keep browsing
            </button>
          </div>
        </div>
      ) : null}
      {showCheck ? (
        <CheckDialog
          selected={checklist}
          onClose={() => setShowCheck(false)}
          onSave={(needs) => {
            setChecklist(needs);
            localStorage.setItem(CHECK_KEY, JSON.stringify(needs));
            setShowCheck(false);
            setNote(needs.length ? "Checklist saved on this device. The list now matches those needs." : "Checklist cleared.");
          }}
        />
      ) : null}
      {showSummary ? (
        <Panel title="Trip summary" onClose={() => setShowSummary(false)}>
          <ul className="mt-3 space-y-1 text-sm text-muted">
            <li>{visible.length} stops in the current view</li>
            <li>{ratings.length} ratings saved on this device</li>
            <li>{favorites.length} favorites</li>
            <li>{stops.filter((stop) => stop.sponsored && !hideAds).length} sponsored listings still eligible</li>
            <li>{route.length ? "A GPX route is filtering the map." : "No route imported."}</li>
          </ul>
        </Panel>
      ) : null}
      {showPrivacy ? (
        <Panel title="Privacy" onClose={() => setShowPrivacy(false)}>
          <PrivacyCopy />
          <a href="/privacy" className="mt-3 inline-block text-sm font-semibold text-teal-deep">
            Open the privacy page
          </a>
        </Panel>
      ) : null}
      {showTerms ? (
        <Panel
          title="Terms of use"
          onClose={() => {
            localStorage.setItem(TERMS_KEY, "true");
            setShowTerms(false);
          }}
          action="I understand and accept"
        >
          <TermsCopy />
        </Panel>
      ) : null}
    </div>
  );
}

function Stat({ icon, value, label }: { icon: ReactNode; value: string; label: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-teal">{icon}</span>
      <span>
        <span className="block text-lg font-extrabold leading-none">{value}</span>
        <span className="text-xs text-card/80">{label}</span>
      </span>
    </div>
  );
}

function Panel({
  title,
  onClose,
  action = "Close",
  children,
}: {
  title: string;
  onClose: () => void;
  action?: string;
  children: ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-[800] flex items-end justify-center bg-navy/50 sm:items-center sm:p-6">
      <div role="dialog" className="max-h-[90dvh] w-full overflow-y-auto rounded-t-3xl bg-card p-5 sm:max-w-lg sm:rounded-3xl">
        <h2 className="text-xl font-extrabold">{title}</h2>
        {children}
        <button type="button" onClick={onClose} className="mt-4 w-full rounded-xl bg-green py-2.5 text-sm font-semibold text-card">
          {action}
        </button>
      </div>
    </div>
  );
}

function CheckDialog({
  selected,
  onClose,
  onSave,
}: {
  selected: Amenity[];
  onClose: () => void;
  onSave: (needs: Amenity[]) => void;
}) {
  const [needs, setNeeds] = useState<Amenity[]>(selected);
  return (
    <Panel title="Trip checklist" onClose={onClose}>
      <p className="mt-2 text-sm text-muted">Pick what this leg needs. Matching stays on this device.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {CHECKLIST_NEEDS.map((need) => {
          const on = needs.includes(need.id);
          return (
            <button
              key={need.id}
              type="button"
              onClick={() => setNeeds((current) => (on ? current.filter((item) => item !== need.id) : [...current, need.id]))}
              className={`rounded-full border px-3 py-1.5 text-sm ${on ? "border-teal bg-mint text-teal-deep" : "border-line"}`}
            >
              {need.label}
            </button>
          );
        })}
      </div>
      <button type="button" onClick={() => onSave(needs)} className="mt-4 w-full rounded-xl bg-green py-2.5 text-sm font-semibold text-card">
        Save checklist
      </button>
    </Panel>
  );
}

function AddStopDialog({
  origin,
  start,
  onClose,
  onSave,
  onDelete,
}: {
  origin: { lat: number; lon: number };
  start?: { id: string; name: string; amenities: Amenity[] };
  onClose: () => void;
  onSave: (stop: Stop) => Promise<void>;
  onDelete?: () => Promise<void>;
}) {
  const [name, setName] = useState(start?.name || "");
  const [placeQuery, setPlaceQuery] = useState("");
  const [pin, setPin] = useState(origin);
  const [pinNote, setPinNote] = useState(start ? "Drag the map to move this pin." : "Move the map. The pin stays in the middle.");
  const [picked, setPicked] = useState<GuestAmenity[]>(() =>
    (start?.amenities || []).filter((item): item is GuestAmenity => DETAIL_CHOICES.some((choice) => choice.id === item)),
  );
  const [busy, setBusy] = useState(false);
  const [finding, setFinding] = useState(false);
  const mapNode = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<{ setView: (center: [number, number], zoom: number) => void; getCenter: () => { lat: number; lng: number }; invalidateSize: () => void; remove: () => void } | null>(null);

  useEffect(() => {
    const node = mapNode.current;
    if (!node) return;
    let cancelled = false;
    (async () => {
      const leaflet = await import("leaflet");
      if (cancelled || !mapNode.current) return;
      const L = leaflet.default;
      const map = L.map(mapNode.current, { zoomControl: false, attributionControl: false, dragging: true }).setView([origin.lat, origin.lon], 15);
      L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19 }).addTo(map);
      const read = () => {
        const center = map.getCenter();
        setPin({ lat: center.lat, lon: center.lng });
      };
      map.on("move", read);
      map.on("moveend", read);
      mapRef.current = map;
      window.setTimeout(() => map.invalidateSize(), 80);
      window.setTimeout(() => map.invalidateSize(), 400);
    })();
    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, [origin.lat, origin.lon]);

  async function jumpToPlace() {
    const text = placeQuery.trim();
    if (!text) return;
    setFinding(true);
    setPinNote("");
    try {
      const place = await findPlace({ data: { query: text } });
      if (!place) {
        setPinNote("That name is not on the map. Search Big White, then drag until the pin sits on the spot.");
        return;
      }
      mapRef.current?.setView([place.lat, place.lon], 16);
      mapRef.current?.invalidateSize();
      setPin({ lat: place.lat, lon: place.lon });
      setName((current) => current || text);
      setPinNote(`Pin moved to ${place.label}. Drag the map if it needs to be closer.`);
    } catch {
      setPinNote("The place search did not answer. Drag the map instead.");
    } finally {
      setFinding(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[800] flex items-end justify-center bg-navy/50 sm:items-center sm:p-4">
      <form
        className="flex max-h-[94dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-card sm:max-w-md sm:rounded-3xl"
        onSubmit={(event) => {
          event.preventDefault();
          if (busy) return;
          setBusy(true);
          onSave({
            id: start?.id || "new",
            name: name.trim(),
            highway: "GUEST",
            corridor: "All",
            region: pin.lat >= 49 ? "Canada" : "USA",
            location: "Added by a guest",
            rating: 0,
            reviews: 0,
            tags: ["Guest"],
            amenities: ["open", ...picked],
            image: "",
            lat: pin.lat,
            lon: pin.lon,
            safety: 0,
            clean: 0,
          }).catch(() => setBusy(false));
        }}
      >
        <div className="shrink-0 px-5 pt-5">
          <h2 className="text-xl font-extrabold">{start ? "Edit stop" : "Add new stop"}</h2>
          <p className="mt-1 text-sm text-muted">
            {start ? "Change the name, the pin, or the details. Anyone can edit a stop a guest added." : "Drag the map under the pin. On a phone, a tap does not move it."}
          </p>
          <div className="mt-3 flex gap-2">
            <input
              value={placeQuery}
              onChange={(event) => setPlaceQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  jumpToPlace();
                }
              }}
              placeholder="Find Big White or a nearby name"
              aria-label="Find the pin location"
              className="h-11 min-w-0 flex-1 rounded-xl border border-line px-3 text-sm outline-none"
            />
            <button type="button" onClick={jumpToPlace} disabled={finding} className="h-11 shrink-0 rounded-xl bg-teal px-3 text-sm font-semibold text-navy disabled:opacity-60">
              {finding ? "…" : "Find"}
            </button>
          </div>
        </div>
        <div className="relative mx-5 mt-3 h-[42dvh] min-h-52 shrink-0 overflow-hidden rounded-2xl border border-line">
          <div ref={mapNode} className="absolute inset-0 touch-none" />
          <div className="pointer-events-none absolute left-1/2 top-1/2 z-[500] -translate-x-1/2 -translate-y-full">
            <div className="h-8 w-8 rounded-full rounded-bl-none bg-teal shadow rotate-45 border-2 border-white" />
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">
          <p className="mt-2 text-xs text-muted">{pinNote}</p>
          <input
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Stop name, such as Ridge Rocket"
            className="mt-3 w-full rounded-xl border border-line px-3 py-2.5 text-sm outline-none"
          />
          <div className="mt-3 flex flex-wrap gap-2">
            {DETAIL_CHOICES.map((choice) => {
              const on = picked.includes(choice.id);
              return (
                <button
                  key={choice.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setPicked((current) => (current.includes(choice.id) ? current.filter((item) => item !== choice.id) : [...current, choice.id]))}
                  className={`rounded-full px-3 py-1.5 text-sm ${on ? "bg-teal font-semibold text-navy" : "bg-paper text-navy"}`}
                >
                  {choice.label}
                </button>
              );
            })}
          </div>
          <div className="mt-4 flex justify-end gap-2">
            {onDelete ? (
              <button
                type="button"
                onClick={() => {
                  if (busy) return;
                  setBusy(true);
                  onDelete().catch(() => setBusy(false));
                }}
                className="mr-auto rounded-xl border border-line px-4 py-2.5 text-sm font-semibold text-warn"
              >
                Delete
              </button>
            ) : null}
            <button type="button" onClick={onClose} className="rounded-xl border border-line px-4 py-2.5 text-sm font-semibold">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="rounded-xl bg-navy px-4 py-2.5 text-sm font-semibold text-card disabled:opacity-50">
              {busy ? "Saving…" : start ? "Save" : "Add stop"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

function DriveStopDialog({ onClose, onSave }: { onClose: () => void; onSave: (name: string) => void }) {
  const [name, setName] = useState("");
  return (
    <div className="fixed inset-0 z-[800] flex items-end justify-center bg-navy/50 sm:items-center sm:p-6">
      <form
        className="w-full rounded-t-3xl bg-card p-5 sm:max-w-md sm:rounded-3xl"
        onSubmit={(event) => {
          event.preventDefault();
          onSave(name.trim());
        }}
      >
        <h2 className="text-xl font-extrabold">Add a stop on this drive</h2>
        <p className="mt-1 text-sm text-muted">This is a place on your trip, such as a town you will pass. It does not create a rest area.</p>
        <input
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Town, landmark, or address"
          className="mt-4 w-full rounded-xl border border-line px-3 py-2.5 text-sm outline-none"
        />
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-xl border border-line px-4 py-2.5 text-sm font-semibold">
            Cancel
          </button>
          <button type="submit" className="rounded-xl bg-navy px-4 py-2.5 text-sm font-semibold text-card">
            Add to this drive
          </button>
        </div>
      </form>
    </div>
  );
}

function DetailDialog({
  stop,
  listed,
  onClose,
  onSave,
}: {
  stop: Stop;
  listed: Amenity[];
  onClose: () => void;
  onSave: (amenities: GuestAmenity[]) => Promise<void>;
}) {
  const [picked, setPicked] = useState<GuestAmenity[]>([]);
  const [busy, setBusy] = useState(false);
  const already = new Set(listed);
  return (
    <div className="fixed inset-0 z-[800] flex items-end justify-center bg-navy/50 sm:items-center sm:p-6">
      <form
        className="w-full rounded-t-3xl bg-card p-5 sm:max-w-md sm:rounded-3xl"
        onSubmit={(event) => {
          event.preventDefault();
          if (!picked.length || busy) return;
          setBusy(true);
          onSave(picked).catch(() => setBusy(false));
        }}
      >
        <h2 className="text-xl font-extrabold">Add details</h2>
        <p className="mt-1 text-sm text-muted">Mark what you found at {stop.name}. The next guest sees it. Your name is not attached.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          {DETAIL_CHOICES.map((choice) => {
            const on = already.has(choice.id) || picked.includes(choice.id);
            return (
              <button
                key={choice.id}
                type="button"
                disabled={already.has(choice.id)}
                aria-pressed={on}
                onClick={() => setPicked((current) => (current.includes(choice.id) ? current.filter((item) => item !== choice.id) : [...current, choice.id]))}
                className={`rounded-full px-3 py-1.5 text-sm ${on ? "bg-teal font-semibold text-navy" : "bg-paper text-navy"} disabled:opacity-70`}
              >
                {choice.label}
                {already.has(choice.id) ? " · listed" : ""}
              </button>
            );
          })}
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-xl border border-line px-4 py-2.5 text-sm font-semibold">
            Cancel
          </button>
          <button type="submit" disabled={!picked.length || busy} className="rounded-xl bg-navy px-4 py-2.5 text-sm font-semibold text-card disabled:opacity-50">
            {busy ? "Saving…" : "Share details"}
          </button>
        </div>
      </form>
    </div>
  );
}

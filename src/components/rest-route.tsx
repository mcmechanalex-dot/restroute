import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronRight, ClipboardList, Heart, MapPin, Plus, Route, Search, Star, Volume2 } from "lucide-react";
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
import { StopMap } from "@/components/stop-map";
import { getLivePlaces, watchPlaceChanges, type LivePlaces, type MapBounds, type PlaceChanges } from "@/lib/live-places";
import { RateDialog } from "@/components/rate-dialog";
import { AdvertiseDialog } from "@/components/advertise-dialog";
import { Dashboard } from "@/components/dashboard";
import { TripPlanner } from "@/components/trip-planner";
import { checkWeather, planTrip, type DietId, type TripConditions, type TripPlan } from "@/lib/trip-plan";

type View = "explore" | "business" | "revenue";
type FilterId = (typeof FILTERS)[number]["id"] | "saved";

const FAV_KEY = "restroute-favorites";
const EXTRA_KEY = "restroute-added";
const TERMS_KEY = "restroute_terms_accepted";
const CHECK_KEY = "restroute-checklist";
const RATE_KEY = "restroute-ratings";
const OWNER_KEY = "restroute-owner";
const CACHE_KEY = "restroute-offline-stops";
const CLOSURE_KEY = "restroute-closures";
const CLAIM_KEY = "restroute-claims";

type Closure = { id: string; what: string; at: string };
type OfferClaim = { id: string; name: string; offer: string; at: string };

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

function relevance(stop: Stop, corridor: string, filter: FilterId, needle: string) {
  if (!stop.sponsored) return stop.rating;
  let score = 10 + stop.rating;
  if (corridor !== "All highways" && stop.corridor === corridor) score += 40;
  if (filter !== "all" && filter !== "saved" && stop.amenities.includes(filter as Amenity)) score += 30;
  if (needle && `${stop.name} ${stop.highway} ${stop.location}`.toLowerCase().includes(needle)) score += 25;
  if (stop.discount) score += 15;
  return score;
}

export function RestRouteApp() {
  const [view, setView] = useState<View>("explore");
  const [query, setQuery] = useState("");
  const [region, setRegion] = useState<"Canada + USA" | Region>("Canada + USA");
  const [corridor, setCorridor] = useState("All highways");
  const [minRating, setMinRating] = useState(0);
  const [filter, setFilter] = useState<FilterId>("all");
  const [hideAds, setHideAds] = useState(false);
  const [evNetwork, setEvNetwork] = useState("All EV networks");
  const [checklist, setChecklist] = useState<Amenity[]>([]);
  const [route, setRoute] = useState<{ lat: number; lon: number }[]>([]);
  const [ratings, setRatings] = useState<{ id: string; stars: number; at: string }[]>([]);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [added, setAdded] = useState<Stop[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>("port-hope");
  const [ratingStop, setRatingStop] = useState<Stop | null>(null);
  const [showAd, setShowAd] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [showCheck, setShowCheck] = useState(false);
  const [showSummary, setShowSummary] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [showTerms, setShowTerms] = useState(false);
  const [note, setNote] = useState("");
  const [accountNote, setAccountNote] = useState(false);
  const [owner, setOwner] = useState(false);
  const [live, setLive] = useState<Stop[]>([]);
  const [liveInfo, setLiveInfo] = useState<LivePlaces | null>(null);
  const [placeChanges, setPlaceChanges] = useState<PlaceChanges | null>(null);
  const [here, setHere] = useState<{ lat: number; lon: number } | null>(null);
  const [closures, setClosures] = useState<Closure[]>([]);
  const [reportStop, setReportStop] = useState<Stop | null>(null);
  const [offlineNote, setOfflineNote] = useState("");
  const [claims, setClaims] = useState<OfferClaim[]>([]);
  const [startText, setStartText] = useState("");
  const [destText, setDestText] = useState("");
  const [diets, setDiets] = useState<DietId[]>([]);
  const [planning, setPlanning] = useState(false);
  const [tripPlan, setTripPlan] = useState<TripPlan | null>(null);
  const [areaWeather, setAreaWeather] = useState<TripConditions | null>(null);
  const [activeIdea, setActiveIdea] = useState<string | null>(null);
  const boundsHandler = useRef<(bounds: MapBounds) => void>(() => {});

  useEffect(() => {
    setFavorites(loadList(FAV_KEY));
    setChecklist(loadList(CHECK_KEY).filter((item): item is Amenity => CHECKLIST_NEEDS.some((need) => need.id === item)));
    try {
      const stored = JSON.parse(localStorage.getItem(EXTRA_KEY) || "[]");
      if (Array.isArray(stored)) setAdded(stored as Stop[]);
      const savedRatings = JSON.parse(localStorage.getItem(RATE_KEY) || "[]");
      if (Array.isArray(savedRatings)) setRatings(savedRatings);
      const storedClaims = JSON.parse(localStorage.getItem(CLAIM_KEY) || "[]");
      if (Array.isArray(storedClaims)) setClaims(storedClaims as OfferClaim[]);
    } catch {
      setAdded([]);
    }
    if (!localStorage.getItem(TERMS_KEY)) setShowTerms(true);
    const params = new URLSearchParams(window.location.search);
    if (params.get("owner") === "1") {
      localStorage.setItem(OWNER_KEY, "1");
      setOwner(true);
    } else if (localStorage.getItem(OWNER_KEY) === "1") {
      setOwner(true);
    }
    try {
      const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || "[]");
      if (Array.isArray(cached) && cached.length) {
        setLive(cached as Stop[]);
        setOfflineNote("Showing the stretch saved on this phone.");
      }
      const storedClosures = JSON.parse(localStorage.getItem(CLOSURE_KEY) || "[]");
      if (Array.isArray(storedClosures)) setClosures(storedClosures as Closure[]);
    } catch {
      setOfflineNote("");
    }
  }, []);

  const stops = useMemo(() => {
    const base = live.length ? live : SEED_STOPS;
    const extras = added.filter((stop) => !base.some((item) => item.id === stop.id));
    return [...extras, ...base];
  }, [added, live]);

  useEffect(() => {
    const boundsRef: { current: MapBounds | null } = { current: null };
    let timer = 0;
    let stopped = false;
    async function pull(bounds: MapBounds) {
      try {
        const result = await getLivePlaces({ data: bounds });
        if (stopped) return;
        if (result.stops.length) {
          setLive(result.stops);
          setPlaceChanges(watchPlaceChanges(bounds, result.stops));
          localStorage.setItem(CACHE_KEY, JSON.stringify(result.stops));
          setOfflineNote("This stretch is saved on this phone for a dead zone.");
        }
        setLiveInfo(result);
      } catch {
        if (!stopped) setLiveInfo(null);
      }
    }
    const onBounds = (bounds: MapBounds) => {
      boundsRef.current = bounds;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => pull(bounds), 1500);
    };
    const poll = window.setInterval(() => {
      if (boundsRef.current) pull(boundsRef.current);
    }, 120000);
    boundsHandler.current = onBounds;
    const around = (lat: number, lon: number) => ({ south: lat - 0.45, west: lon - 0.55, north: lat + 0.45, east: lon + 0.55 });
    pull(around(43.65, -79.38));
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition((position) => {
        const next = around(position.coords.latitude, position.coords.longitude);
        setHere({ lat: position.coords.latitude, lon: position.coords.longitude });
        pull(next);
      });
    }
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      window.clearInterval(poll);
    };
  }, []);

  useEffect(() => {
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
  }, [here]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const pool = tripPlan?.path.length ? (tripPlan.ideas.find((item) => item.id === activeIdea)?.stops.length ? tripPlan.ideas.find((item) => item.id === activeIdea)!.stops : tripPlan.stops) : stops;
    const keep = (stop: Stop) => {
      if (hideAds && stop.sponsored) return false;
      if (!tripPlan?.path.length && region !== "Canada + USA" && stop.region !== region) return false;
      if (!tripPlan?.path.length && corridor !== "All highways" && stop.corridor !== "All" && stop.corridor !== corridor && !stop.highway.toLowerCase().includes(corridor.toLowerCase())) return false;
      if (minRating > 0 && stop.rating > 0 && stop.rating < minRating) return false;
      if (evNetwork !== "All EV networks" && stop.evNetwork !== evNetwork) return false;
      if (filter === "saved" && !favorites.includes(stop.id)) return false;
      if (filter === "clean" && stop.clean > 0 && stop.clean < 4) return false;
      if (filter === "safety" && stop.safety > 0 && stop.safety < 4) return false;
      if (filter === "open") {
        const siteClosed = closures.some((item) => item.id === stop.id && item.what === "Whole site" && freshClosure(item));
        if (siteClosed) return false;
        if (isOpenNow(stop.hours) === false) return false;
      } else if (filter !== "all" && filter !== "saved" && filter !== "clean" && filter !== "safety") {
        if (!stop.amenities.includes(filter)) return false;
      }
      if (checklist.some((need) => !stop.amenities.includes(need))) return false;
      if (route.length && !tripPlan?.path.length) {
        const near = route.some((point) => kmBetween(point.lat, point.lon, stop.lat, stop.lon) <= 25);
        if (!near) return false;
      }
      if (!needle) return true;
      return `${stop.name} ${stop.location} ${stop.highway} ${stop.corridor}`.toLowerCase().includes(needle);
    };
    const matched = pool.filter(keep);
    const shown = matched.length || filter === "all" ? matched : pool.filter((stop) => !needle || `${stop.name} ${stop.location}`.toLowerCase().includes(needle));
    return shown.sort((a, b) => relevance(b, corridor, filter, needle) - relevance(a, corridor, filter, needle) || b.rating - a.rating);
  }, [stops, query, region, corridor, minRating, filter, favorites, hideAds, evNetwork, checklist, route, closures, tripPlan, activeIdea]);

  const showRail =
    filter !== "all" ||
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

  function toggleFavorite(id: string) {
    setFavorites((current) => {
      const next = current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
      localStorage.setItem(FAV_KEY, JSON.stringify(next));
      return next;
    });
  }

  function saveRating(overall: number) {
    if (!ratingStop) return;
    const next = [{ id: ratingStop.id, stars: overall, at: new Date().toISOString() }, ...ratings];
    setRatings(next);
    localStorage.setItem(RATE_KEY, JSON.stringify(next));
    setNote(`Saved a ${overall}-star note for ${ratingStop.name}. Timestamped on this device only.`);
    setRatingStop(null);
  }

  function focusCleanest() {
    const best = [...visible].sort((a, b) => b.clean - a.clean)[0];
    if (!best) {
      setNote("No clean stop matches the current filters.");
      return;
    }
    setSelectedId(best.id);
    const message = `Next clean stop is ${best.name}, about ${best.distOffRoute ?? "nearby"}. ${best.safetyNote ?? ""}`.trim();
    setNote(message);
    if (window.speechSynthesis) {
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(new SpeechSynthesisUtterance(message));
    }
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
      lat: 49.2 + Math.random() * 0.4,
      lon: -120.5,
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
      setNote("This browser cannot share your location. Type a city instead.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setHere({ lat: position.coords.latitude, lon: position.coords.longitude });
        setStartText("Current location");
        setNote("Starting point set from this phone. A destination can be just a city.");
      },
      () => setNote("Location was not shared. Type a city instead."),
    );
  }

  async function suggestTrip() {
    setPlanning(true);
    try {
      const next = await planTrip({
        data: { startText, destText, startPoint: here, diets },
      });
      setTripPlan(next);
      setActiveIdea(null);
      if (next.path.length > 1) setRoute(next.path);
      const first = next.stops[0] || next.ideas[0]?.stops[0];
      if (first) setSelectedId(first.id);
      setNote(
        next.path.length
          ? `The driving path is on the map. ${next.stops.length} stops are along it.`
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

  return (
    <div className="flex min-h-dvh min-w-0 flex-col overflow-x-hidden bg-paper text-ink lg:h-dvh">
      <header className="flex shrink-0 flex-wrap items-center gap-2 bg-navy px-3 py-2 text-card sm:gap-3 sm:px-5">
        <div className="flex items-center gap-2 font-extrabold tracking-tight">
          <span className="grid size-7 place-items-center rounded-full bg-teal text-navy">
            <MapPin className="size-4" />
          </span>
          RestRoute
        </div>
        <nav className="flex w-full basis-full items-center gap-1 text-sm sm:w-auto sm:basis-auto">
          {(
            [
              ["explore", "Explore"],
              ["business", "For Business"],
              ...(owner ? [["revenue", "Revenue"] as const] : []),
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setView(id);
                if (id === "business") setShowAd(true);
              }}
              className={`rounded-lg px-3 py-1.5 font-semibold ${view === id ? "bg-teal text-navy" : "text-card/80"}`}
            >
              {label}
            </button>
          ))}
        </nav>
        <div className="ml-auto hidden gap-2 sm:flex">
          <button
            type="button"
            onClick={() => setAccountNote(true)}
            className="rounded-lg border border-card/30 px-3 py-1.5 text-sm font-semibold"
          >
            Log in
          </button>
          <button
            type="button"
            onClick={() => setAccountNote(true)}
            className="rounded-lg border border-card/30 px-3 py-1.5 text-sm font-semibold"
          >
            Sign up
          </button>
        </div>
      </header>

      {view === "revenue" && owner ? (
        <Dashboard
          claims={claims}
          onLock={() => {
            localStorage.removeItem(OWNER_KEY);
            setOwner(false);
            setView("explore");
          }}
        />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <section className="shrink-0 border-b border-line bg-card px-4 py-4 sm:px-6">
            <h1 className="text-2xl font-extrabold tracking-tight text-ink">Where are you headed?</h1>
            <p className="mt-1 text-sm text-muted">Type two places. The map draws the road, and the list shows the rest stops on that drive.</p>
            <TripPlanner
              startText={startText}
              destText={destText}
              diets={diets}
              planning={planning}
              plan={tripPlan}
              activeIdea={activeIdea}
              onStart={setStartText}
              onDest={setDestText}
              onToggleDiet={(id) => setDiets((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]))}
              onLocate={useMyLocation}
              onPlan={() => void suggestTrip()}
              onPick={(id) => {
                setActiveIdea(id);
                const idea = tripPlan?.ideas.find((item) => item.id === id);
                if (idea?.stops[0]) setSelectedId(idea.stops[0].id);
              }}
            />
          </section>

          <section className="shrink-0 border-b border-line bg-card px-3 py-3 sm:px-5">
            <div className="flex flex-col gap-2 lg:flex-row">
              <label className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-line px-3">
                <Search className="size-4 text-muted" />
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search rest stops, exits, or landmarks..."
                  className="h-11 w-full bg-transparent text-sm outline-none"
                />
              </label>
              <select
                value={region}
                onChange={(event) => setRegion(event.target.value as "Canada + USA" | Region)}
                className="h-11 rounded-xl border border-line bg-card px-3 text-sm"
              >
                <option>Canada + USA</option>
                <option>Canada</option>
                <option>USA</option>
              </select>
              <select
                value={corridor}
                onChange={(event) => setCorridor(event.target.value)}
                className="h-11 rounded-xl border border-line bg-card px-3 text-sm"
              >
                {CORRIDORS.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
              <select
                value={String(minRating)}
                onChange={(event) => setMinRating(Number(event.target.value))}
                className="h-11 rounded-xl border border-line bg-card px-3 text-sm"
              >
                <option value="0">Any rating</option>
                <option value="4">4+ stars</option>
                <option value="3">3+ stars</option>
              </select>
              <button
                type="button"
                onClick={focusCleanest}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-teal-deep px-4 text-sm font-semibold text-card"
              >
                Next clean stop
              </button>
              <button
                type="button"
                onClick={() => setShowAdd(true)}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-green px-4 text-sm font-semibold text-card"
              >
                <Plus className="size-4" /> Add stop
              </button>
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              <select
                value={evNetwork}
                onChange={(event) => setEvNetwork(event.target.value)}
                className="h-9 rounded-full border border-line bg-card px-3 text-sm"
                aria-label="EV network"
              >
                {EV_NETWORKS.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
              <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-full border border-line px-3 text-sm">
                <Route className="size-4 text-teal-deep" />
                Import GPX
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
                      setNote(
                        points.length
                          ? `Route loaded (${points.length} points). Stops within 80 km stay on the list.`
                          : "That GPX file had no route points.",
                      );
                    });
                  }}
                />
              </label>
              {route.length ? (
                <button type="button" onClick={() => { setRoute([]); setNote("Route cleared."); }} className="h-9 rounded-full border border-line px-3 text-sm">
                  Clear route
                </button>
              ) : null}
            </div>
            <div className="mt-2 flex min-w-0 gap-2 overflow-x-auto pb-1">
              {FILTERS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setFilter(item.id)}
                  className={`shrink-0 rounded-full border px-3 py-1.5 text-sm ${
                    filter === item.id ? "border-teal bg-mint font-semibold text-teal-deep" : "border-line bg-card"
                  }`}
                >
                  {item.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setFilter("saved")}
                className={`shrink-0 rounded-full border px-3 py-1.5 text-sm ${
                  filter === "saved" ? "border-teal bg-mint font-semibold text-teal-deep" : "border-line bg-card"
                }`}
              >
                Saved
              </button>
              <button
                type="button"
                onClick={() => setHideAds((value) => !value)}
                className={`shrink-0 rounded-full border px-3 py-1.5 text-sm ${
                  hideAds ? "border-teal bg-mint font-semibold text-teal-deep" : "border-line bg-card"
                }`}
              >
                Hide sponsored
              </button>
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" onClick={() => setShowCheck(true)} className="inline-flex items-center gap-1 rounded-lg border border-line px-3 py-1.5 text-sm">
                <ClipboardList className="size-4" /> Trip checklist{checklist.length ? ` (${checklist.length})` : ""}
              </button>
              <button type="button" onClick={() => setFilter("saved")} className="rounded-lg border border-line px-3 py-1.5 text-sm">
                My favorites
              </button>
              <button type="button" onClick={focusCleanest} className="inline-flex items-center gap-1 rounded-lg border border-line px-3 py-1.5 text-sm">
                <Volume2 className="size-4" /> What’s next?
              </button>
              <button type="button" onClick={() => setShowSummary(true)} className="rounded-lg border border-line px-3 py-1.5 text-sm">
                Trip summary
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!navigator.geolocation) {
                    setNote("This browser cannot share your location.");
                    return;
                  }
                  navigator.geolocation.getCurrentPosition(
                    (position) => {
                      setHere({ lat: position.coords.latitude, lon: position.coords.longitude });
                      setNote("Distance is from where you are now.");
                    },
                    () => setNote("Location was not shared. You can still import a route."),
                  );
                }}
                className="rounded-lg border border-line px-3 py-1.5 text-sm"
              >
                Use my location
              </button>
              <button
                type="button"
                onClick={() => {
                  const stretch = live.length ? live : stops;
                  localStorage.setItem(CACHE_KEY, JSON.stringify(stretch));
                  setOfflineNote("This stretch is saved on this phone for a dead zone.");
                  setNote("Saved for no signal.");
                }}
                className="rounded-lg border border-line px-3 py-1.5 text-sm"
              >
                Save this stretch
              </button>
            </div>
          </section>

          <div className={showRail ? "grid lg:grid-cols-[22rem_1fr]" : ""}>
            {showRail ? (
              <aside className="max-h-[62vh] overflow-y-auto border-b border-line bg-paper lg:max-h-[62vh] lg:border-b-0 lg:border-r">
                <div className="flex items-center justify-between px-4 py-3">
                  <h2 className="font-bold">Recommended stops</h2>
                  <span className="text-sm text-muted">{visible.length}</span>
                </div>
                <p className="px-4 pb-2 text-xs text-muted">These match the filter you chose. They are already loaded. Nothing else has to download.</p>
                <div className="flex flex-col gap-2 px-3 pb-4">
                  {visible.length === 0 ? (
                    <p className="rounded-card border border-dashed border-line bg-card p-4 text-sm text-muted">
                      No stops on this route match that filter.
                    </p>
                  ) : (
                    visible.map((stop) => {
                      const visit = ratings.find((item) => item.id === stop.id);
                      const visitText = visit
                        ? `Your visit ${new Date(visit.at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`
                        : stop.recentPhoto
                          ? `Recent visit ${stop.recentPhoto}`
                          : "No visit time posted";
                      return (
                        <article
                          key={stop.id}
                          className={`overflow-hidden rounded-card border bg-card text-left shadow-sm ${selectedId === stop.id ? "border-teal" : "border-line"}`}
                        >
                          <button type="button" onClick={() => setSelectedId(stop.id)} className="block w-full text-left">
                            {stop.image ? (
                              <img src={stop.image} alt="" className="h-28 w-full object-cover" />
                            ) : (
                              <span className="grid h-28 w-full place-items-center bg-mint text-sm font-semibold text-teal-deep">No photo yet</span>
                            )}
                            <div className="p-3">
                              <p className="font-bold">{stop.name}</p>
                              <p className="mt-1 flex items-center gap-1 text-sm text-muted">
                                <Star className="size-3.5 fill-gold text-gold" />
                                {stop.reviews > 0 || visit ? (
                                  <span className="font-semibold text-ink">{(visit?.stars ?? stop.rating).toFixed(1)}</span>
                                ) : (
                                  <span>No rating yet</span>
                                )}
                              </p>
                              <p className="mt-1 text-xs text-muted">{visitText}</p>
                            </div>
                          </button>
                        </article>
                      );
                    })
                  )}
                </div>
              </aside>
            ) : null}
          <section className="relative h-[62vh] min-h-[22rem] w-full shrink-0 overflow-hidden bg-[#d5dde6]">
            <StopMap
              stops={visible}
              selectedId={selectedId}
              onSelect={setSelectedId}
              onBounds={(bounds) => boundsHandler.current(bounds)}
              center={route.length ? null : here}
              route={route}
            />
            <p className="pointer-events-none absolute left-3 top-3 z-[500] rounded-full bg-card px-3 py-1 text-xs font-bold text-navy shadow">
              {route.length > 1 ? "Driving route" : "Map"}
            </p>
          </section>
          </div>

          {note ? <p className="shrink-0 bg-mint px-4 py-2 text-sm text-teal-deep">{note}</p> : null}

          {showRail ? null : (

          <div className="grid lg:min-h-0 lg:flex-1">
            <aside className="order-2 border-line bg-paper lg:order-1 lg:min-h-0 lg:overflow-y-auto lg:border-r">
              <div className="flex items-center justify-between px-4 py-3">
                <h2 className="font-bold">{tripPlan?.path.length ? "Stops on this drive" : "Rest stops"}</h2>
                <span className="text-sm text-muted">{visible.length} results</span>
              </div>
              <p className="px-4 pb-2 text-xs text-muted">
                {liveInfo
                  ? `Live stops checked ${new Date(liveInfo.updatedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} from the public map${liveInfo.sources.includes("google") ? ", Google" : ""}${liveInfo.sources.includes("apple") ? ", Apple" : ""}.`
                  : "These first cards are examples. Live stops replace them as soon as the map answers."}
              </p>
              {placeChanges && placeChanges.added.length + placeChanges.changed.length + placeChanges.closed.length > 0 ? (
                <p className="mx-3 mb-2 rounded-xl bg-mint px-3 py-2 text-xs text-teal-deep">
                  Since you last looked here: {placeChanges.added.length} new, {placeChanges.changed.length} changed,{" "}
                  {placeChanges.closed.length} no longer listed.
                  {placeChanges.added.length ? ` New: ${placeChanges.added.slice(0, 3).join(", ")}.` : ""}
                </p>
              ) : null}
              <div className="flex flex-col gap-2 px-3 pb-4">
                {visible.length === 0 ? (
                  <p className="rounded-card border border-dashed border-line bg-card p-6 text-sm text-muted">
                    No stops match those filters. Clear a chip or try another highway.
                  </p>
                ) : (
                  visible.map((stop) => (
                    <article
                      key={stop.id}
                      className={`flex gap-3 rounded-card border bg-card p-2 text-left shadow-sm ${
                        selectedId === stop.id ? "border-teal" : "border-line"
                      }`}
                    >
                      <button type="button" onClick={() => setSelectedId(stop.id)} className="relative shrink-0">
                        {stop.image ? (
                          <img src={stop.image} alt="" className="h-16 w-24 rounded-lg object-cover" />
                        ) : (
                          <span className="grid h-16 w-24 place-items-center rounded-lg bg-mint text-xs font-bold text-teal-deep">
                            {stop.source === "google" ? "Google" : stop.source === "apple" ? "Apple" : "Live"}
                          </span>
                        )}
                        {stop.sponsored ? (
                          <span className="absolute left-1 top-1 rounded bg-warn px-1 py-0.5 text-xs font-bold text-navy">
                            SPONSORED
                          </span>
                        ) : null}
                      </button>
                      <button type="button" onClick={() => setSelectedId(stop.id)} className="min-w-0 flex-1 text-left">
                        <p className="truncate text-xs font-semibold uppercase tracking-wide text-muted">
                          {stop.highway}
                          {approach(stop) ? ` · ${approach(stop)}` : ""}
                        </p>
                        <p className="truncate font-bold">
                          {stop.name}
                          {stop.confidence ? (
                            <span className="ml-2 rounded bg-mint px-1.5 py-0.5 text-xs font-semibold capitalize text-teal-deep">
                              {stop.confidence}
                            </span>
                          ) : null}
                        </p>
                        <p className="mt-1 flex flex-wrap items-center gap-1 text-xs text-muted">
                          <Star className="size-3.5 fill-gold text-gold" />
                          {stop.reviews > 0 ? (
                            <>
                              <span className="font-semibold text-ink">{stop.rating.toFixed(1)}</span>
                              <span>({stop.reviews + ratings.filter((item) => item.id === stop.id).length} ratings)</span>
                              <span>{Math.round(stop.clean * 20)}% clean</span>
                            </>
                          ) : (
                            <span>No traveler rating yet</span>
                          )}
                          {stop.weather ? <span>· {stop.weather}</span> : null}
                          {stop.source === "google" ? <span>· Google Maps</span> : null}
                          {stop.source === "apple" ? <span>· Apple Maps</span> : null}
                          {stop.source === "osm" ? <span>· Public map</span> : null}
                          {isOpenNow(stop.hours) === true ? <span>· Open now</span> : null}
                          {isOpenNow(stop.hours) === false ? <span>· Closed now</span> : null}
                          {!stop.hours ? <span>· Hours not posted</span> : null}
                        </p>
                        {closures
                          .filter((item) => item.id === stop.id && freshClosure(item))
                          .slice(0, 1)
                          .map((item) => (
                            <p key={item.what} className="text-xs font-semibold text-warn">
                              {item.what} reported closed · {new Date(item.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                            </p>
                          ))}
                        {stop.recentPhoto ? <p className="text-xs text-muted">Recent photo: {stop.recentPhoto}</p> : null}
                        {stop.safetyNote || stop.tip ? (
                          <p className="truncate text-xs text-muted">{[stop.safetyNote, stop.tip].filter(Boolean).join(" · ")}</p>
                        ) : null}
                        <div className="mt-1 flex flex-wrap gap-1">
                          {stop.discount ? (
                            <span className="rounded-full bg-mint px-2 py-0.5 text-xs font-semibold text-green">{stop.discount}</span>
                          ) : null}
                          {stop.sponsored && stop.discount ? (
                            <button
                              type="button"
                              onClick={() => claimOffer(stop)}
                              disabled={claims.some((item) => item.id === stop.id)}
                              className="rounded-full bg-green px-2 py-0.5 text-xs font-semibold text-card disabled:bg-paper disabled:text-muted"
                            >
                              {claims.some((item) => item.id === stop.id) ? "Offer saved" : "Use offer"}
                            </button>
                          ) : null}
                          {stop.evNetwork ? (
                            <span className="rounded-full bg-paper px-2 py-0.5 text-xs font-semibold text-ink">EV · {stop.evNetwork}</span>
                          ) : null}
                          {stop.amenities.includes("truck") ? (
                            <span className="rounded-full bg-paper px-2 py-0.5 text-xs font-semibold text-ink">Truck</span>
                          ) : null}
                          {stop.amenities.includes("rv") ? (
                            <span className="rounded-full bg-paper px-2 py-0.5 text-xs font-semibold text-ink">RV</span>
                          ) : null}
                          {stop.sponsored ? <span className="text-xs text-muted">Sponsored · matched on this device</span> : null}
                        </div>
                      </button>
                      <div className="flex flex-col items-center justify-center gap-1 pr-1">
                        <button
                          type="button"
                          aria-label={favorites.includes(stop.id) ? "Remove saved stop" : "Save stop"}
                          onClick={() => toggleFavorite(stop.id)}
                          className="rounded-full p-2"
                        >
                          <Heart className={`size-4 ${favorites.includes(stop.id) ? "fill-teal text-teal" : "text-muted"}`} />
                        </button>
                        <button type="button" aria-label={`Rate ${stop.name}`} onClick={() => setRatingStop(stop)} className="rounded-full p-2">
                          <ChevronRight className="size-4 text-muted" />
                        </button>
                        <button type="button" onClick={() => setReportStop(stop)} className="px-1 text-[10px] font-semibold text-muted">
                          Report
                        </button>
                      </div>
                    </article>
                  ))
                )}
              </div>
              <p className="px-4 pb-4 text-xs text-muted">
                Ratings, photos, favorites, and your checklist stay on this device.{" "}
                <button type="button" className="underline" onClick={() => setShowPrivacy(true)}>
                  Privacy
                </button>
                {" · "}
                <button type="button" className="underline" onClick={() => setShowTerms(true)}>
                  Terms & waiver
                </button>
              </p>
            </aside>
          </div>
          )}
        </div>
      )}

      {ratingStop ? <RateDialog stop={ratingStop} onClose={() => setRatingStop(null)} onSave={saveRating} /> : null}
      {reportStop ? (
        <Panel title={`Report ${reportStop.name}`} onClose={() => setReportStop(null)} action="Cancel">
          <p className="mt-2 text-sm text-muted">This stays on your phone for 18 hours. It is not sent to other travelers.</p>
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
      {showAdd ? (
        <AddStopDialog
          onClose={() => setShowAdd(false)}
          onSave={(stop) => {
            const next = [stop, ...added];
            setAdded(next);
            localStorage.setItem(EXTRA_KEY, JSON.stringify(next));
            setSelectedId(stop.id);
            setShowAdd(false);
            setNote(`${stop.name} was added on this device.`);
          }}
        />
      ) : null}
      {accountNote ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy/50 p-4">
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
        <Panel title="Privacy policy" onClose={() => setShowPrivacy(false)}>
          <div className="mt-3 space-y-2 text-sm text-muted">
            <p>RestRoute does not require an account and does not collect names, email, or a location history.</p>
            <p>Ratings, comments, photos, favorites, the trip checklist, and terms acceptance stay in this browser. Clear site data to remove them.</p>
            <p>Map tiles come from OpenStreetMap. Sponsored cards are matched to your filters on this device. Nothing about your route is sent to an advertiser.</p>
          </div>
        </Panel>
      ) : null}
      {showTerms ? (
        <Panel
          title="Terms of use and liability waiver"
          onClose={() => {
            localStorage.setItem(TERMS_KEY, "true");
            setShowTerms(false);
          }}
          action="I understand and accept"
        >
          <div className="mt-3 space-y-2 text-sm text-muted">
            <p>RestRoute is general information, not a navigation, safety, or emergency service. Conditions change. You decide whether to stop.</p>
            <p>Information is provided as-is. To the extent the law allows, you assume the risks of travel and of relying on listings, ratings, and sponsored offers.</p>
            <p>Sponsored listings are paid placements and are labeled. They are not an endorsement.</p>
          </div>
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
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-navy/50 sm:items-center sm:p-6">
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

function AddStopDialog({ onClose, onSave }: { onClose: () => void; onSave: (stop: Stop) => void }) {
  const [name, setName] = useState("");
  const [highway, setHighway] = useState("");
  const [location, setLocation] = useState("");

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-navy/50 sm:items-center sm:p-6">
      <form
        className="w-full rounded-t-3xl bg-card p-5 sm:max-w-md sm:rounded-3xl"
        onSubmit={(event) => {
          event.preventDefault();
          onSave({
            id: `local-${Date.now()}`,
            name: name.trim(),
            highway: highway.trim() || "LOCAL STOP",
            corridor: "401",
            region: "Canada",
            location: location.trim() || "Added on this device",
            rating: 0,
            reviews: 0,
            tags: ["New"],
            amenities: ["open", "free"],
            image: "/stops/silver-creek.jpg",
            lat: 43.7,
            lon: -79.4,
            safety: 0,
            clean: 0,
          });
        }}
      >
        <h2 className="text-xl font-extrabold">Add a stop</h2>
        <p className="mt-1 text-sm text-muted">Saved only in this browser, so you can rate it later.</p>
        <input
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Stop name"
          className="mt-4 w-full rounded-xl border border-line px-3 py-2.5 text-sm outline-none"
        />
        <input
          value={highway}
          onChange={(event) => setHighway(event.target.value)}
          placeholder="Highway or exit"
          className="mt-2 w-full rounded-xl border border-line px-3 py-2.5 text-sm outline-none"
        />
        <input
          value={location}
          onChange={(event) => setLocation(event.target.value)}
          placeholder="City"
          className="mt-2 w-full rounded-xl border border-line px-3 py-2.5 text-sm outline-none"
        />
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-xl border border-line px-4 py-2.5 text-sm font-semibold">
            Cancel
          </button>
          <button type="submit" className="rounded-xl bg-green px-4 py-2.5 text-sm font-semibold text-card">
            Save stop
          </button>
        </div>
      </form>
    </div>
  );
}

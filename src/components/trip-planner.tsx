import { DIET_OPTIONS, type DietId, type TripConditions, type TripPlan } from "@/lib/trip-plan";

export function TripPlanner({
  startText,
  destText,
  diets,
  planning,
  plan,
  weather = null,
  showConditions = false,
  activeIdea,
  onStart,
  onDest,
  onToggleDiet,
  onLocate,
  onPlan,
  onPick,
}: {
  startText: string;
  destText: string;
  diets: DietId[];
  planning: boolean;
  plan: TripPlan | null;
  weather?: TripConditions | null;
  showConditions?: boolean;
  activeIdea: string | null;
  onStart: (value: string) => void;
  onDest: (value: string) => void;
  onToggleDiet: (id: DietId) => void;
  onLocate: () => void;
  onPlan: () => void;
  onPick: (id: string) => void;
}) {
  return (
    <div className="mt-3 max-w-3xl rounded-2xl border border-line bg-card p-3 text-ink">
      <p className="font-display text-lg font-semibold text-navy">Plan the drive</p>
      <p className="mt-1 text-xs text-muted">A city is enough. Share your location, or type a start and a destination. Leave either one blank.</p>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        <label className="block text-xs text-muted">
          Starting point
          <input
            value={startText}
            onChange={(event) => onStart(event.target.value)}
            placeholder="City, address, or leave blank"
            className="mt-1 h-11 w-full rounded-xl border border-line bg-paper px-3 text-sm text-ink outline-none placeholder:text-muted"
          />
        </label>
        <label className="block text-xs text-muted">
          Destination
          <input
            value={destText}
            onChange={(event) => onDest(event.target.value)}
            placeholder="City or address"
            className="mt-1 h-11 w-full rounded-xl border border-line bg-paper px-3 text-sm text-ink outline-none placeholder:text-muted"
          />
        </label>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" onClick={onLocate} className="rounded-full bg-navy px-3 py-1.5 text-xs font-semibold text-card">
          Use my location
        </button>
        {DIET_OPTIONS.map((diet) => (
          <button
            key={diet.id}
            type="button"
            onClick={() => onToggleDiet(diet.id)}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold ${diets.includes(diet.id) ? "bg-teal text-navy" : "border border-line bg-paper text-ink"}`}
          >
            {diet.label}
          </button>
        ))}
      </div>
      <button type="button" onClick={onPlan} disabled={planning} className="mt-3 h-11 rounded-xl bg-teal px-4 text-sm font-semibold text-navy disabled:opacity-60">
        {planning ? "Looking..." : "Suggest stops"}
      </button>
      {showConditions && weather && !plan?.conditions ? (
        <p className="mt-3 text-xs text-muted">{weather.summary}</p>
      ) : null}
      {plan ? <p className="mt-3 text-xs text-muted">{plan.assumptions.join(" ")}</p> : null}
      {showConditions && plan?.conditions ? (
        <div className="mt-2 rounded-xl bg-paper p-3 text-xs text-ink">
          <p className="font-semibold text-navy">Weather and roads</p>
          <p className="mt-1">{plan.conditions.summary}</p>
          {plan.conditions.places.map((place) => (
            <p key={place.name} className="mt-1">
              {place.name}: {place.detail}
            </p>
          ))}
          {plan.conditions.alerts.map((alert) => (
            <p key={alert} className="mt-1">
              {alert}
            </p>
          ))}
          {plan.conditions.traffic.map((item) => (
            <p key={item} className="mt-1">
              {item}
            </p>
          ))}
        </div>
      ) : null}
      {plan && plan.ideas.length ? (
        <div className="mt-2 grid gap-2 md:grid-cols-3">
          {plan.ideas.map((idea) => (
            <button
              key={idea.id}
              type="button"
              onClick={() => onPick(idea.id)}
              className={`rounded-xl p-3 text-left ${activeIdea === idea.id ? "bg-teal text-navy" : "bg-paper text-ink"}`}
            >
              <p className="text-sm font-bold">{idea.title}</p>
              <p className={`mt-1 text-xs ${activeIdea === idea.id ? "text-navy/80" : "text-muted"}`}>{idea.why}</p>
              <p className="mt-2 text-xs font-semibold">{idea.stops.map((stop) => stop.name).slice(0, 3).join(" · ")}</p>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
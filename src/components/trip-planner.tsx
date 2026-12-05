import { DIET_OPTIONS, type DietId, type TripPlan } from "@/lib/trip-plan";

export function TripPlanner({
  startText,
  destText,
  diets,
  planning,
  plan,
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
  activeIdea: string | null;
  onStart: (value: string) => void;
  onDest: (value: string) => void;
  onToggleDiet: (id: DietId) => void;
  onLocate: () => void;
  onPlan: () => void;
  onPick: (id: string) => void;
}) {
  return (
    <div className="mt-3 rounded-2xl bg-card/10 p-3 text-card">
      <p className="text-sm font-semibold">Plan the drive</p>
      <p className="mt-1 text-xs text-card/80">Type a start and a destination. A city is enough. The button draws the road and lists the rest stops on that drive.</p>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        <label className="block text-xs">
          Starting point
          <input
            value={startText}
            onChange={(event) => onStart(event.target.value)}
            placeholder="City, address, or leave blank"
            className="mt-1 h-11 w-full rounded-xl border border-card/20 bg-navy/40 px-3 text-sm text-card outline-none"
          />
        </label>
        <label className="block text-xs">
          Destination
          <input
            value={destText}
            onChange={(event) => onDest(event.target.value)}
            placeholder="City or address"
            className="mt-1 h-11 w-full rounded-xl border border-card/20 bg-navy/40 px-3 text-sm text-card outline-none"
          />
        </label>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" onClick={onLocate} className="rounded-full bg-card px-3 py-1.5 text-xs font-semibold text-navy">
          Use my location
        </button>
        {DIET_OPTIONS.map((diet) => (
          <button
            key={diet.id}
            type="button"
            onClick={() => onToggleDiet(diet.id)}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold ${diets.includes(diet.id) ? "bg-teal text-navy" : "bg-navy/40 text-card"}`}
          >
            {diet.label}
          </button>
        ))}
      </div>
      <button type="button" onClick={onPlan} disabled={planning} className="mt-3 h-11 rounded-xl bg-teal px-4 text-sm font-semibold text-navy disabled:opacity-60">
        {planning ? "Looking..." : "Show route and stops"}
      </button>
      {plan ? <p className="mt-3 text-xs text-card/90">{plan.assumptions.join(" ")}</p> : null}
      {plan?.conditions ? (
        <div className="mt-2 rounded-xl bg-navy/40 p-3 text-xs text-card/90">
          <p className="font-semibold text-card">Weather and roads</p>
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
              className={`rounded-xl p-3 text-left ${activeIdea === idea.id ? "bg-teal text-navy" : "bg-navy/50 text-card"}`}
            >
              <p className="text-sm font-bold">{idea.title}</p>
              <p className={`mt-1 text-xs ${activeIdea === idea.id ? "text-navy/80" : "text-card/80"}`}>{idea.why}</p>
              <p className="mt-2 text-xs font-semibold">{idea.stops.map((stop) => stop.name).slice(0, 3).join(" · ")}</p>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

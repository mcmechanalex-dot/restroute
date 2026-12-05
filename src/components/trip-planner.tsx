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
    <div className="mt-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="block text-sm font-semibold text-ink">
          From
          <input
            value={startText}
            onChange={(event) => onStart(event.target.value)}
            placeholder="City or current location"
            className="mt-1 h-12 w-full rounded-xl border border-line bg-card px-3 text-base font-normal text-ink outline-none"
          />
        </label>
        <label className="block text-sm font-semibold text-ink">
          To
          <input
            value={destText}
            onChange={(event) => onDest(event.target.value)}
            placeholder="City or address"
            className="mt-1 h-12 w-full rounded-xl border border-line bg-card px-3 text-base font-normal text-ink outline-none"
          />
        </label>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" onClick={onLocate} className="h-12 rounded-xl border border-line px-4 text-sm font-semibold text-ink">
          Use my location
        </button>
        <button type="button" onClick={onPlan} disabled={planning} className="h-12 flex-1 rounded-xl bg-teal px-4 text-base font-bold text-navy disabled:opacity-60">
          {planning ? "Finding the road..." : "Show the route"}
        </button>
      </div>
      <details className="mt-2 text-sm text-muted">
        <summary className="cursor-pointer font-semibold text-teal-deep">Food needs, optional</summary>
        <div className="mt-2 flex flex-wrap gap-2">
          {DIET_OPTIONS.map((diet) => (
            <button
              key={diet.id}
              type="button"
              onClick={() => onToggleDiet(diet.id)}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold ${diets.includes(diet.id) ? "bg-teal text-navy" : "border border-line text-ink"}`}
            >
              {diet.label}
            </button>
          ))}
        </div>
      </details>
      {plan?.assumptions?.length ? <p className="mt-3 text-sm text-ink">{plan.assumptions[plan.assumptions.length - 1]}</p> : null}
      {plan && plan.ideas.length ? (
        <div className="mt-2 grid gap-2 md:grid-cols-3">
          {plan.ideas.map((idea) => (
            <button
              key={idea.id}
              type="button"
              onClick={() => onPick(idea.id)}
              className={`rounded-xl border p-3 text-left ${activeIdea === idea.id ? "border-teal bg-mint" : "border-line bg-card"}`}
            >
              <p className="text-sm font-bold text-ink">{idea.title}</p>
              <p className="mt-1 text-xs text-muted">{idea.stops.map((stop) => stop.name).slice(0, 3).join(" · ")}</p>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

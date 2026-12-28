import { useEffect, useState } from "react";
import { Megaphone, X } from "lucide-react";
import { Logo } from "@/components/logo";
import { CORRIDORS, type Amenity } from "@/data/stops";

const AMENITY_CHOICES: { id: Amenity; label: string }[] = [
  { id: "fuel", label: "Fuel" },
  { id: "food", label: "Food" },
  { id: "changing", label: "Baby changing" },
  { id: "accessible", label: "Restrooms" },
  { id: "wifi", label: "EV charging" },
  { id: "open", label: "Parking" },
  { id: "free", label: "ATM" },
];

export function AdvertiseDialog({
  onClose,
  onSubmit,
}: {
  onClose: () => void;
  onSubmit: (draft: { name: string; corridor: string; discount: string; message: string; amenities: Amenity[] }) => void;
}) {
  const [name, setName] = useState("");
  const [corridor, setCorridor] = useState("401");
  const [discount, setDiscount] = useState("");
  const [message, setMessage] = useState("");
  const [amenities, setAmenities] = useState<Amenity[]>([]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  function toggle(id: Amenity) {
    setAmenities((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-navy/50 sm:items-center sm:p-6">
      <form
        role="dialog"
        aria-labelledby="ad-title"
        className="max-h-[94dvh] w-full overflow-y-auto rounded-t-3xl bg-card p-5 shadow-2xl sm:max-w-2xl sm:rounded-3xl"
        onSubmit={(event) => {
          event.preventDefault();
          if (!name.trim()) return;
          onSubmit({ name: name.trim(), corridor, discount: discount.trim(), message: message.trim(), amenities });
        }}
      >
        <div className="flex items-center justify-between">
          <p className="flex items-center gap-2 font-bold text-teal-deep">
            <Logo />
            RestRoute
          </p>
          <button type="button" aria-label="Close" onClick={onClose} className="rounded-full bg-paper p-2 text-muted">
            <X className="size-4" />
          </button>
        </div>
        <h2 id="ad-title" className="mt-3 text-2xl font-extrabold tracking-tight">
          Advertise on RestRoute
        </h2>
        <p className="mt-1 text-sm text-muted">
          Reach travelers on the highway. Your listing appears with the stops that match, and it stays labeled as sponsored.
        </p>
        <label className="mt-5 block text-sm font-semibold">
          Business name
          <input
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Enter your business name"
            className="mt-1 w-full rounded-xl border border-line px-3 py-2.5 text-sm font-normal outline-none focus:border-teal"
          />
        </label>
        <label className="mt-4 block text-sm font-semibold">
          Highway
          <select
            value={corridor}
            onChange={(event) => setCorridor(event.target.value)}
            className="mt-1 w-full rounded-xl border border-line bg-card px-3 py-2.5 text-sm font-normal outline-none"
          >
            {CORRIDORS.filter((item) => item !== "All highways").map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </label>
        <fieldset className="mt-4">
          <legend className="text-sm font-semibold">Target amenities</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {AMENITY_CHOICES.map((choice) => {
              const on = amenities.includes(choice.id);
              return (
                <button
                  key={choice.id}
                  type="button"
                  onClick={() => toggle(choice.id)}
                  className={`rounded-full border px-3 py-1.5 text-sm ${on ? "border-teal bg-mint text-teal-deep" : "border-line"}`}
                >
                  {choice.label}
                </button>
              );
            })}
          </div>
        </fieldset>
        <label className="mt-4 block text-sm font-semibold">
          Discount offer
          <input
            value={discount}
            onChange={(event) => setDiscount(event.target.value)}
            placeholder="e.g., 10% off coffee"
            className="mt-1 w-full rounded-xl border border-line px-3 py-2.5 text-sm font-normal outline-none focus:border-teal"
          />
        </label>
        <label className="mt-4 block text-sm font-semibold">
          Message to travelers
          <textarea
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            placeholder="What makes this a good stop?"
            className="mt-1 h-20 w-full resize-none rounded-xl border border-line px-3 py-2.5 text-sm font-normal outline-none focus:border-teal"
          />
        </label>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-xl border border-line px-4 py-2.5 text-sm font-semibold">
            Cancel
          </button>
          <button type="submit" className="inline-flex items-center gap-2 rounded-xl bg-green px-4 py-2.5 text-sm font-semibold text-card">
            <Megaphone className="size-4" /> Submit sponsored listing
          </button>
        </div>
      </form>
    </div>
  );
}

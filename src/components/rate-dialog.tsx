import { useEffect, useState } from "react";
import { Camera, Check, Lock, MapPin, Star, X } from "lucide-react";
import type { Stop } from "@/data/stops";
import { REST_WORDS, SAFETY_WORDS } from "@/lib/rest-words";
import { reviewPhoto } from "@/lib/photo-guard";

function StarRow({
  label,
  value,
  words,
  onChange,
}: {
  label: string;
  value: number;
  words: readonly { stars: number; phrase: string }[];
  onChange: (n: number) => void;
}) {
  const phrase = words.find((item) => item.stars === value)?.phrase;
  return (
    <div className="border-b border-line py-4">
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm font-semibold text-ink">{label}</p>
        <span className="text-sm font-semibold text-teal-deep">{phrase || "Tap a star"}</span>
      </div>
      <div className="mt-2 flex gap-1" role="radiogroup" aria-label={label}>
        {words.map((item) => (
          <button
            key={item.stars}
            type="button"
            aria-label={`${item.stars} stars, ${item.phrase}`}
            onClick={() => onChange(item.stars)}
            className="rounded p-1"
          >
            <Star className={`size-6 ${item.stars <= value ? "fill-gold text-gold" : "text-line"}`} />
          </button>
        ))}
      </div>
    </div>
  );
}

export function RateDialog({
  stop,
  onClose,
  onSave,
}: {
  stop: Stop;
  onClose: () => void;
  onSave: (overall: number, safety: number, comment: string, photo: string | null) => void;
}) {
  const [overall, setOverall] = useState(0);
  const [safety, setSafety] = useState(0);
  const [comment, setComment] = useState("");
  const [photoName, setPhotoName] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const [photoNote, setPhotoNote] = useState("");
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-navy/50 sm:items-center sm:p-6">
      <div
        role="dialog"
        aria-labelledby="rate-title"
        className="max-h-[94dvh] w-full overflow-y-auto rounded-t-3xl bg-card shadow-2xl sm:max-w-2xl sm:rounded-3xl"
      >
        <div className="flex items-center justify-between px-5 pt-5">
          <div className="flex items-center gap-2 font-bold text-teal-deep">
            <span className="grid size-7 place-items-center rounded-full bg-teal text-navy">
              <MapPin className="size-4" />
            </span>
            RestRoute
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="rounded-full bg-paper p-2 text-muted">
            <X className="size-4" />
          </button>
        </div>
        <div className="px-5 pb-5">
          <h2 id="rate-title" className="mt-3 text-2xl font-extrabold tracking-tight text-ink">
            How was the rest?
          </h2>
          <p className="mt-1 text-sm text-muted">Five stars means you would be returning to rest.</p>
          <div className="mt-4 flex items-center gap-3 border-y border-line py-4">
            <img src={photo || stop.image || "/stops/port-hope.jpg"} alt="" className="size-12 rounded-full object-cover" />
            <div>
              <p className="font-bold">{stop.name}</p>
              <p className="text-sm text-muted">{stop.highway}</p>
            </div>
          </div>
          <StarRow label="The stop" value={overall} words={REST_WORDS} onChange={setOverall} />
          <StarRow label="Lighting and ease" value={safety} words={SAFETY_WORDS} onChange={setSafety} />
          <label className="mt-4 block text-sm font-semibold" htmlFor="comment">
            How was the cleanliness and facilities?
            <span className="float-right font-normal text-muted">{comment.length} / 500</span>
          </label>
          <textarea
            id="comment"
            maxLength={500}
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            placeholder="Share details about restrooms, seating, food, lighting, and accessibility."
            className="mt-2 h-24 w-full resize-none rounded-xl border border-line px-3 py-2 text-sm outline-none focus:border-teal"
          />
          <label className="mt-3 flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-dashed border-line p-4">
            <span className="flex items-center gap-3 text-sm">
              <Camera className="size-5 text-teal-deep" />
              <span>
                <span className="block font-semibold">{checking ? "Checking the photo…" : photoName || "Add a photo of the stop"}</span>
                <span className="text-muted">Checked on this device. Pictures of people in private are refused.</span>
              </span>
            </span>
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (!file) return;
                setChecking(true);
                setPhotoNote("");
                reviewPhoto(file).then((result) => {
                  setChecking(false);
                  if (!result.ok) {
                    setPhoto(null);
                    setPhotoName("");
                    setPhotoNote(result.reason);
                    return;
                  }
                  setPhoto(result.dataUrl);
                  setPhotoName(file.name);
                });
              }}
            />
          </label>
          {photoNote ? <p className="mt-2 text-sm font-semibold text-warn">{photoNote}</p> : null}
          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="flex items-center gap-1 text-xs text-muted">
              <Lock className="size-3.5" /> Stored only on your device
            </p>
            <div className="flex gap-2">
              <button type="button" onClick={onClose} className="rounded-xl border border-line px-4 py-2.5 text-sm font-semibold">
                Cancel
              </button>
              <button
                type="button"
                disabled={!overall || checking}
                onClick={() => onSave(overall, safety || overall, comment, photo)}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-green px-4 py-2.5 text-sm font-semibold text-card disabled:opacity-40"
              >
                <Check className="size-4" /> Save Rating
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

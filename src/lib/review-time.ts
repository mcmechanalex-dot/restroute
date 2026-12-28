export function reviewClock(at: string) {
  const then = new Date(at);
  if (Number.isNaN(then.getTime())) return null;
  const hours = (Date.now() - then.getTime()) / 3_600_000;
  const clock = then.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  if (hours < 0) {
    return { clock, ago: "Just now", expect: "Within a day — expect a similar stop.", fresh: true };
  }
  const ago =
    hours < 1 ? `${Math.max(1, Math.round(hours * 60))} min ago` : hours < 48 ? `${Math.max(1, Math.round(hours))} hr ago` : `${Math.round(hours / 24)} days ago`;
  const expect =
    hours <= 24
      ? "Within a day — expect a similar stop."
      : hours <= 72
        ? "Within 3 days — likely still similar."
        : hours <= 24 * 7
          ? "This week — look again when you arrive."
          : "Older than a week — it may not be the same.";
  return { clock, ago, expect, fresh: hours <= 72 };
}

export function recentCheckAt(recentPhoto?: string) {
  const match = recentPhoto?.match(/(\d+)\s*hour/);
  if (!match) return null;
  return new Date(Date.now() - Number(match[1]) * 3_600_000).toISOString();
}

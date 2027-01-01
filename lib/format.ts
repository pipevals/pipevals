import { DateTime, Duration } from "luxon";

const SHORT_ID_LENGTH = 8;

export function shortId(id: string): string {
  return id.slice(0, SHORT_ID_LENGTH);
}

export function formatDuration(ms: number): string {
  const dur = Duration.fromMillis(ms);
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60_000) return dur.toFormat("s.SSS's'");
  return dur.toFormat("m'm' s's'");
}

export function formatTimestamp(ts: string | null): string {
  if (!ts) return "—";
  const dt = DateTime.fromISO(ts);
  if (!dt.isValid) return "—";
  return dt.toFormat("HH:mm:ss.SSS");
}

export function formatShortDate(ts: string | null): string {
  if (!ts) return "—";
  const dt = DateTime.fromISO(ts);
  if (!dt.isValid) return "—";
  return dt.toFormat("MM/dd");
}

export function formatDateTime(ts: string | null): string {
  if (!ts) return "—";
  const dt = DateTime.fromISO(ts);
  if (!dt.isValid) return "—";
  return dt.toFormat("MMM d, HH:mm");
}

/** For a date that can lie in another year, such as the day a key ends. */
export function formatDate(ts: string | null): string {
  if (!ts) return "—";
  const dt = DateTime.fromISO(ts);
  if (!dt.isValid) return "—";
  return dt.toFormat("MMM d, yyyy");
}

export function computeDuration(
  startedAt: string | null,
  completedAt: string | null,
  isLive: boolean,
): string {
  if (!startedAt) return "—";
  const start = DateTime.fromISO(startedAt);
  if (!start.isValid) return "—";
  const end = completedAt ? DateTime.fromISO(completedAt) : isLive ? DateTime.now() : start;
  return formatDuration(end.diff(start).toMillis());
}

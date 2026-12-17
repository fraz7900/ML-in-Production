import { QuietHours } from "@yaarian/shared";

const MINUTES_PER_DAY = 1440;
const MINUTES_PER_HOUR = 60;

/** A local-time window, as the user sets it (minutes after local midnight). */
export interface LocalQuietWindow {
  startLocalMinute: number;
  endLocalMinute: number;
}

function wrapDay(minutes: number): number {
  return ((minutes % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
}

/**
 * `offsetMinutes` is `new Date().getTimezoneOffset()`: minutes to ADD to local time to get UTC
 * (UTC-5 gives +300). The offset is used for this conversion only; it is never sent or stored.
 */
export function localMinuteToUtc(localMinute: number, offsetMinutes: number): number {
  return wrapDay(localMinute + offsetMinutes);
}

export function utcMinuteToLocal(utcMinute: number, offsetMinutes: number): number {
  return wrapDay(utcMinute - offsetMinutes);
}

/** Null when start and end are the same minute (the contract rejects that as ambiguous). */
export function toUtcQuietHours(window: LocalQuietWindow, offsetMinutes: number): QuietHours | null {
  const parsed = QuietHours.safeParse({
    startUtcMinute: localMinuteToUtc(window.startLocalMinute, offsetMinutes),
    endUtcMinute: localMinuteToUtc(window.endLocalMinute, offsetMinutes),
  });
  return parsed.success ? parsed.data : null;
}

export function toLocalWindow(quietHours: QuietHours, offsetMinutes: number): LocalQuietWindow {
  return {
    startLocalMinute: utcMinuteToLocal(quietHours.startUtcMinute, offsetMinutes),
    endLocalMinute: utcMinuteToLocal(quietHours.endUtcMinute, offsetMinutes),
  };
}

/** The window the user chose, bound to the account and to the UTC value the server last confirmed. */
export interface RememberedQuietWindow extends LocalQuietWindow {
  accountId: string;
  /** What the server answered when it accepted this window; the only state we may later "repair". */
  confirmedUtc: QuietHours;
}

export type QuietResyncPlan =
  | { action: "none" }
  /** The remembered window is stale (other account, disabled or changed on the server): drop it. */
  | { action: "forget" }
  | { action: "upload"; quietHours: QuietHours };

const sameUtc = (a: QuietHours, b: QuietHours) => a.startUtcMinute === b.startUtcMinute && a.endUtcMinute === b.endUtcMinute;

/**
 * Time zone or DST changes move the UTC window. A remembered window is only repaired while the server still
 * holds exactly the value it confirmed for THIS account: if the server has quiet hours off, or a different
 * window (set from elsewhere), or the account changed, the memory is stale and is dropped; it never
 * re-enables a window the server has disabled.
 */
export function planQuietResync(
  remembered: RememberedQuietWindow | null,
  accountId: string,
  serverQuietHours: QuietHours | null,
  offsetMinutes: number,
): QuietResyncPlan {
  if (remembered === null) return { action: "none" };
  if (remembered.accountId !== accountId || serverQuietHours === null || !sameUtc(remembered.confirmedUtc, serverQuietHours)) {
    return { action: "forget" };
  }
  const wanted = toUtcQuietHours(remembered, offsetMinutes);
  if (wanted === null) return { action: "forget" };
  return sameUtc(wanted, serverQuietHours) ? { action: "none" } : { action: "upload", quietHours: wanted };
}

export function formatClock(minuteOfDay: number): string {
  const hours = Math.floor(minuteOfDay / MINUTES_PER_HOUR);
  const minutes = minuteOfDay % MINUTES_PER_HOUR;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

/** Parses `HH:MM` (24 h) to minutes after midnight, or null when malformed. */
export function parseClock(text: string): number | null {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(text.trim());
  if (match === null) return null;
  return Number(match[1]) * MINUTES_PER_HOUR + Number(match[2]);
}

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

/**
 * Time zone or DST changes move the UTC window. Returns the quiet hours to upload when the server's copy
 * no longer matches the user's local window under the current offset, else null (nothing to do).
 */
export function resyncQuietHours(
  window: LocalQuietWindow | null,
  serverQuietHours: QuietHours | null,
  offsetMinutes: number,
): QuietHours | null {
  if (window === null) return null;
  const wanted = toUtcQuietHours(window, offsetMinutes);
  if (wanted === null || serverQuietHours === null) return wanted;
  const same =
    wanted.startUtcMinute === serverQuietHours.startUtcMinute && wanted.endUtcMinute === serverQuietHours.endUtcMinute;
  return same ? null : wanted;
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

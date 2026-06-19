// quiet-hours.js, respect the customer's evening.
//
// We never want a follow-up to land at 11pm. This computes whether "now" (in the
// business's configured timezone) falls inside the quiet-hours window. The kit
// uses it to HOLD a send until morning. It never blocks drafting, you can draft
// and queue any time; it only gates the actual send.
import { config } from "./config.js";

/** Minutes-since-midnight for an "HH:MM" string. */
function toMinutes(hhmm) {
  const [h, m] = String(hhmm || "0:0").split(":").map((x) => parseInt(x, 10) || 0);
  return h * 60 + m;
}

/** Current wall-clock minutes-since-midnight in the configured timezone. */
function nowMinutesInTz(timezone, now = new Date()) {
  try {
    const fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
    const parts = fmt.formatToParts(now);
    const h = parseInt(parts.find((p) => p.type === "hour")?.value || "0", 10) % 24;
    const m = parseInt(parts.find((p) => p.type === "minute")?.value || "0", 10);
    return h * 60 + m;
  } catch {
    // Bad/unknown timezone, fall back to local time rather than crash.
    return now.getHours() * 60 + now.getMinutes();
  }
}

/**
 * Is it currently quiet hours? Handles windows that cross midnight
 * (e.g. 21:00 → 08:00). Returns { quiet, window, timezone }.
 */
export function inQuietHours(now = new Date()) {
  const { start, end, timezone } = config.quietHours;
  const startM = toMinutes(start);
  const endM = toMinutes(end);
  const nowM = nowMinutesInTz(timezone, now);
  const quiet =
    startM <= endM
      ? nowM >= startM && nowM < endM // same-day window
      : nowM >= startM || nowM < endM; // window crosses midnight
  return { quiet, window: `${start}–${end}`, timezone };
}

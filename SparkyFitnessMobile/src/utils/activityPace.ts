import { parseDecimalInput } from './numericInput';

/**
 * Pace for a manually logged activity, in seconds per distance unit (km or
 * mile, whichever the distance was typed in), from the typed duration in
 * minutes and distance. Null until both are positive, or when the result is
 * slower than an hour per unit, which is a typo rather than a pace.
 */
export function manualActivityPaceSeconds(
  durationMinutesText: string,
  distanceText: string
): number | null {
  const minutes = parseDecimalInput(durationMinutesText);
  const distance = parseDecimalInput(distanceText);
  // NaN (empty or unreadable input) fails both comparisons.
  if (!(minutes > 0) || !(distance > 0)) return null;
  const seconds = (minutes * 60) / distance;
  if (!Number.isFinite(seconds) || seconds > 3600) return null;
  return seconds;
}

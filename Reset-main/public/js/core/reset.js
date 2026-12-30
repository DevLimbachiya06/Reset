import { formatTime } from './time.js';

/** Which facility types suit each kind of gap. Short gaps get rest spaces, not food. */
const SUITED = {
  reset: ['rest', 'activity', 'library'],
  meal: ['food', 'rest', 'library', 'activity'],
};

/**
 * For each reset or meal gap, recommends the suited facility that is least full
 * around the middle of the gap. `pctAt(facilityId, minutes)` supplies fill percentage.
 */
export function recommendResets(gaps, facilities, pctAt, { leadMinutes = 5 } = {}) {
  return gaps
    .filter((g) => SUITED[g.kind])
    .map((g) => {
      const at = Math.round(g.start + g.minutes / 2);
      const ranked = facilities
        .filter((f) => SUITED[g.kind].includes(f.type))
        .map((f) => ({ facility: f, pct: pctAt(f.id, at) }))
        .sort((a, b) => a.pct - b.pct || a.facility.name.localeCompare(b.facility.name));
      const [best, ...rest] = ranked;
      return {
        gap: g,
        at,
        notifyAt: g.start - leadMinutes,
        facility: best?.facility ?? null,
        pct: best?.pct ?? null,
        alternatives: rest.slice(0, 2),
        message: best
          ? `${g.minutes}-minute break from ${formatTime(g.start)}: ${best.facility.name} is about ${best.pct}% full around ${formatTime(at)}.`
          : `${g.minutes}-minute break from ${formatTime(g.start)}: no suitable spot is open.`,
      };
    });
}

/** Adds how long until each reminder is due. Negative means it is already past. */
export function reminderPlan(recs, nowMinutes) {
  return recs
    .filter((r) => r.facility)
    .map((r) => ({ ...r, delayMinutes: r.notifyAt - nowMinutes }));
}

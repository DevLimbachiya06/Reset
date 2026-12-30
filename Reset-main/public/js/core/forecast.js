import { DAY_MINUTES } from './time.js';

/**
 * Typical occupancy shape per facility type, as a base level plus Gaussian peaks
 * [hour, spread in hours, height as a share of capacity].
 */
const SHAPES = {
  food: { base: 0.05, peaks: [[12.5, 1.1, 0.72], [18.5, 1.0, 0.55]] },
  library: { base: 0.12, peaks: [[11, 2.8, 0.38], [15, 2.2, 0.45]] },
  rest: { base: 0.04, peaks: [[13.5, 1.4, 0.62], [16, 1.2, 0.3]] },
  activity: { base: 0.03, peaks: [[17, 1.5, 0.6]] },
  parking: { base: 0.1, peaks: [[8.5, 0.9, 0.75], [17, 1.1, 0.62]] },
};

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Expected share of capacity in use at a time of day, from 0 to 1. */
export function expectedFraction(type, minutes) {
  const shape = SHAPES[type] ?? SHAPES.library;
  const hour = (((minutes % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES) / 60;
  let value = shape.base;
  for (const [mu, spread, height] of shape.peaks) {
    value += height * Math.exp(-((hour - mu) ** 2) / (2 * spread * spread));
  }
  return clamp(value, 0.02, 0.95);
}

/** Deterministic hash to [0, 1). The same seed and input always give the same value. */
function hash01(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) / 4294967296;
}

/**
 * Simulated campus feed. It exposes the same read(facilityId, minutes) method a
 * real sensor adapter would, so the app does not depend on the simulation.
 * Each 15-minute bucket gets its own repeatable jitter.
 */
export function createSimulatedFeed({ facilities, seed = 'campus', noise = 0.05 }) {
  const known = new Map(facilities.map((f) => [f.id, f]));
  return {
    source: 'simulated',
    read(facilityId, minutes) {
      const f = known.get(facilityId);
      if (!f) throw new Error(`Unknown facility: ${facilityId}`);
      const bucket = Math.floor(minutes / 15);
      const jitter = (hash01(`${seed}|${facilityId}|${bucket}`) * 2 - 1) * noise;
      const fraction = clamp(expectedFraction(f.type, minutes) + jitter, 0, 1);
      return {
        facilityId,
        occupied: Math.round(f.capacity * fraction),
        capacity: f.capacity,
        at: minutes,
        source: 'simulated',
      };
    },
  };
}

export function levelFor(pct) {
  if (pct >= 80) return 'busy';
  if (pct >= 50) return 'moderate';
  return 'available';
}

/** Current occupancy: the feed reading plus people who checked in and have not left. */
export function liveOccupancy(facility, minutes, feed, activeCheckins = 0) {
  const reading = feed.read(facility.id, minutes);
  const occupied = clamp(reading.occupied + activeCheckins, 0, facility.capacity);
  const pct = Math.round((occupied / facility.capacity) * 100);
  return {
    facilityId: facility.id,
    occupied,
    capacity: facility.capacity,
    pct,
    level: levelFor(pct),
    checkins: activeCheckins,
  };
}

/**
 * Forecast for the next `horizon` minutes. The current deviation from the expected
 * curve is carried forward and fades with time constant `tau`, so the forecast starts
 * at what is observed now and drifts back to typical behaviour.
 */
export function forecast(facility, now, feed, activeCheckins = 0, { horizon = 120, step = 15, tau = 45 } = {}) {
  const observed = feed.read(facility.id, now).occupied + activeCheckins;
  const expectedNow = expectedFraction(facility.type, now) * facility.capacity;
  const deviation = observed - expectedNow;
  const points = [];
  for (let t = 0; t <= horizon; t += step) {
    const at = now + t;
    const expected = expectedFraction(facility.type, at) * facility.capacity;
    const predicted = clamp(expected + deviation * Math.exp(-t / tau), 0, facility.capacity);
    points.push({
      minutes: at,
      occupied: Math.round(predicted),
      pct: Math.round((predicted / facility.capacity) * 100),
    });
  }
  return points;
}

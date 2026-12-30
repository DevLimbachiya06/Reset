import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FACILITIES, FEED_SEED } from '../public/js/core/data.js';
import { createSimulatedFeed, expectedFraction, liveOccupancy, forecast, levelFor } from '../public/js/core/forecast.js';

const feed = createSimulatedFeed({ facilities: FACILITIES, seed: FEED_SEED });
const food = FACILITIES.find((f) => f.id === 'food');

test('the simulated feed is deterministic and stays within capacity', () => {
  for (let t = 480; t <= 1200; t += 15) {
    const a = feed.read('food', t);
    const b = feed.read('food', t);
    assert.deepEqual(a, b);
    assert.ok(a.occupied >= 0 && a.occupied <= food.capacity);
  }
});

test('food demand peaks at lunch and is low at night', () => {
  assert.ok(expectedFraction('food', 12.5 * 60) > expectedFraction('food', 3 * 60) * 3);
});

test('a forecast starts at what is observed now', () => {
  const now = 12 * 60;
  const observed = feed.read('food', now).occupied + 5;
  const points = forecast(food, now, feed, 5);
  assert.equal(points[0].occupied, Math.min(food.capacity, observed));
});

test('the forecast drifts back toward typical behaviour over two hours', () => {
  const now = 12 * 60;
  const points = forecast(food, now, feed, 0);
  const expected = Math.round(expectedFraction('food', now + 120) * food.capacity);
  assert.ok(Math.abs(points[points.length - 1].occupied - expected) <= 3);
  assert.equal(points.length, 9);
});

test('check-ins raise live occupancy and never exceed capacity', () => {
  const base = liveOccupancy(food, 12 * 60, feed, 0);
  const more = liveOccupancy(food, 12 * 60, feed, 10);
  assert.equal(more.occupied, Math.min(food.capacity, base.occupied + 10));
  const full = liveOccupancy(food, 12 * 60, feed, 10000);
  assert.equal(full.occupied, food.capacity);
  assert.equal(full.level, 'busy');
});

test('fill levels use the 50 and 80 percent thresholds', () => {
  assert.equal(levelFor(49), 'available');
  assert.equal(levelFor(50), 'moderate');
  assert.equal(levelFor(80), 'busy');
});

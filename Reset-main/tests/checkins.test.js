import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCheckinLog } from '../public/js/core/checkins.js';

const memoryStorage = () => {
  const data = {};
  return {
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => {
      data[k] = String(v);
    },
  };
};

test('check-ins count while present and check-outs remove them', () => {
  const log = createCheckinLog({ storage: memoryStorage() });
  log.checkIn('lib', '2026-03-02', 9 * 60);
  log.checkIn('lib', '2026-03-02', 9 * 60 + 5);
  assert.equal(log.activeCount('lib', '2026-03-02', 9 * 60 + 30), 2);
  assert.equal(log.checkOut('lib', '2026-03-02', 9 * 60 + 40), true);
  assert.equal(log.activeCount('lib', '2026-03-02', 9 * 60 + 45), 1);
});

test('check-outs are refused when nobody is checked in', () => {
  const log = createCheckinLog({ storage: memoryStorage() });
  assert.equal(log.checkOut('nap', '2026-03-02', 600), false);
});

test('a forgotten check-in expires after the time-to-live', () => {
  const log = createCheckinLog({ storage: memoryStorage(), ttlMinutes: 90 });
  log.checkIn('food', '2026-03-02', 9 * 60);
  assert.equal(log.activeCount('food', '2026-03-02', 10 * 60 + 29), 1);
  assert.equal(log.activeCount('food', '2026-03-02', 10 * 60 + 45), 0);
});

test('check-ins from another day do not count', () => {
  const log = createCheckinLog({ storage: memoryStorage() });
  log.checkIn('act', '2026-03-01', 9 * 60);
  assert.equal(log.activeCount('act', '2026-03-02', 9 * 60 + 10), 0);
});

test('the log survives a reload through the same storage', () => {
  const storage = memoryStorage();
  createCheckinLog({ storage }).checkIn('park', '2026-03-02', 8 * 60);
  const reloaded = createCheckinLog({ storage });
  assert.equal(reloaded.activeCount('park', '2026-03-02', 8 * 60 + 5), 1);
});

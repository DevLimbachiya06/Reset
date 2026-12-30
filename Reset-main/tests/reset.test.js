import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FACILITIES } from '../public/js/core/data.js';
import { recommendResets, reminderPlan } from '../public/js/core/reset.js';

// Fill levels by facility id. Food is the emptiest, so it would win if allowed.
const fill = { food: 10, lib: 30, nap: 20, act: 50, park: 5 };
const pctAt = (id) => fill[id];

test('a 25-minute reset never recommends food, even when food is emptiest', () => {
  const recs = recommendResets([{ kind: 'reset', start: 600, minutes: 25 }], FACILITIES, pctAt);
  assert.equal(recs.length, 1);
  assert.equal(recs[0].facility.id, 'nap');
  assert.equal(recs[0].pct, 20);
});

test('a 60-minute meal window may recommend food when it is the least busy', () => {
  const recs = recommendResets([{ kind: 'meal', start: 720, minutes: 60 }], FACILITIES, pctAt);
  assert.equal(recs[0].facility.id, 'food');
});

test('back-to-back and clash gaps get no recommendation', () => {
  const recs = recommendResets(
    [
      { kind: 'back-to-back', start: 600, minutes: 0 },
      { kind: 'clash', start: 700, minutes: -10 },
    ],
    FACILITIES,
    pctAt,
  );
  assert.equal(recs.length, 0);
});

test('reminders fire five minutes before the break and report past ones as negative', () => {
  const recs = recommendResets([{ kind: 'reset', start: 600, minutes: 25 }], FACILITIES, pctAt);
  const upcoming = reminderPlan(recs, 580);
  assert.equal(upcoming[0].notifyAt, 595);
  assert.equal(upcoming[0].delayMinutes, 15);
  const past = reminderPlan(recs, 700);
  assert.ok(past[0].delayMinutes < 0);
});

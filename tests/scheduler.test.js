import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROOMS, SESSIONS, DEFAULT_ENROLLMENT, DAY_END } from '../public/js/core/data.js';
import { analyzeCampus, analyzeDay, assignRooms, optimizeDay, classifyGap } from '../public/js/core/scheduler.js';

const mine = () => SESSIONS.filter((s) => DEFAULT_ENROLLMENT.includes(s.id));

test('campus analysis finds the seeded clash and the over-capacity class', () => {
  const a = analyzeCampus(SESSIONS, ROOMS);
  assert.equal(a.conflicts.length, 1);
  assert.deepEqual(new Set([a.conflicts[0].aId, a.conflicts[0].bId]), new Set(['s6', 's7']));
  assert.deepEqual(a.overCapacity, ['s2']);
  assert.deepEqual(a.typeMismatch, ['s5']);
});

test('unknown enrollment counts do not look under-used or affect average room fill', () => {
  const sessions = [{ ...SESSIONS[0], headcount: null }];
  const result = analyzeCampus(sessions, ROOMS);

  assert.deepEqual(result.underUsed, []);
  assert.deepEqual(result.overCapacity, []);
  assert.equal(result.averageFill, 0);
});

test('room assignment does not guess capacity when enrollment is unknown', () => {
  const knownRoom = { ...SESSIONS[0], headcount: null };
  const unassigned = { ...knownRoom, id: 'unknown-room', roomId: null };
  const kept = assignRooms([knownRoom], ROOMS);
  const skipped = assignRooms([unassigned], ROOMS);

  assert.equal(kept.sessions[0].roomId, knownRoom.roomId);
  assert.deepEqual(kept.unknownEnrollment, []);
  assert.equal(skipped.sessions[0].roomId, null);
  assert.deepEqual(skipped.unplaced, [unassigned.id]);
  assert.deepEqual(skipped.unknownEnrollment, [unassigned.id]);
});

test('assignRooms removes every clash, capacity problem and type mismatch', () => {
  const r = assignRooms(SESSIONS, ROOMS);
  const a = analyzeCampus(r.sessions, ROOMS);
  assert.equal(r.sessions.length, SESSIONS.length);
  assert.deepEqual(r.unplaced, []);
  assert.equal(a.conflicts.length, 0);
  assert.equal(a.overCapacity.length, 0);
  assert.equal(a.typeMismatch.length, 0);
  assert.deepEqual(
    r.changes.map((c) => c.id).sort(),
    ['s2', 's5', 's7'],
  );
});

test('gap classification uses the 15 and 45 minute thresholds', () => {
  assert.equal(classifyGap(-10), 'clash');
  assert.equal(classifyGap(0), 'back-to-back');
  assert.equal(classifyGap(14), 'back-to-back');
  assert.equal(classifyGap(15), 'reset');
  assert.equal(classifyGap(44), 'reset');
  assert.equal(classifyGap(45), 'meal');
});

test('the sample day is flagged for fatigue before optimisation', () => {
  const before = analyzeDay(mine());
  assert.equal(before.backToBackCount, 3);
  assert.equal(before.longestStreak, 3);
  assert.equal(before.fatigueRisk, true);
});

test('optimizeDay creates breaks, leaves fixed and unfixable classes alone, and reports why', () => {
  const plan = optimizeDay(mine(), SESSIONS, ROOMS, { minBreak: 15, maxShift: 15, dayEnd: DAY_END });

  const byId = Object.fromEntries(plan.sessions.map((s) => [s.id, s]));

  // s3 moves 15 minutes later to make room after s2.
  assert.equal(byId.s3.start, 675);
  // s5 moves 15 minutes later and into a lab room that is free at that time.
  assert.equal(byId.s5.start, 855);
  assert.equal(byId.s5.roomId, 'lab-c14');

  // s2 is not moved: doing so would push s3 past its 15 minute limit.
  const s2 = plan.unresolved.find((u) => u.id === 's2');
  assert.ok(s2, 's2 should be reported as unresolved');
  assert.match(s2.reason, /MAT 3102/);

  assert.equal(plan.after.clashes.length, 0);
  assert.equal(plan.after.backToBackCount, 1);
  assert.ok(plan.before.backToBackCount > plan.after.backToBackCount);
});

test('optimizeDay never moves a class with flexible set to false', () => {
  const sessions = mine().map((s) => (s.id === 's2' ? { ...s, flexible: false } : s));
  const plan = optimizeDay(sessions, SESSIONS, ROOMS, { minBreak: 15, maxShift: 15, dayEnd: DAY_END });
  assert.equal(plan.sessions.find((s) => s.id === 's2').start, 600);
});

test('optimizeDay does not move a class when unknown enrollment prevents a safe room check', () => {
  const first = { ...SESSIONS[0], start: 540, end: 600, roomId: 'aud-a' };
  const second = { ...SESSIONS[1], start: 600, end: 660, headcount: null, roomId: 'lh-110' };
  const plan = optimizeDay([first, second], [first, second], ROOMS);
  const suggestion = plan.unresolved.find((item) => item.id === second.id);

  assert.equal(plan.sessions.find((session) => session.id === second.id).start, second.start);
  assert.match(suggestion.reason, /enrollment is unknown/);
});

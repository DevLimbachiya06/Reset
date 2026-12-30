import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTime, format24, formatTime, formatDuration, overlaps } from '../public/js/core/time.js';

test('parses 24-hour and 12-hour times', () => {
  assert.equal(parseTime('09:30'), 570);
  assert.equal(parseTime('9:30 AM'), 570);
  assert.equal(parseTime('1:05 pm'), 785);
  assert.equal(parseTime('12:00 AM'), 0);
  assert.equal(parseTime('12:00 PM'), 720);
  assert.equal(parseTime('23:59'), 1439);
});

test('rejects malformed and out-of-range times', () => {
  assert.throws(() => parseTime('24:00'));
  assert.throws(() => parseTime('9:60'));
  assert.throws(() => parseTime('noon'));
  assert.throws(() => parseTime(1440));
});

test('formats times for display and for CSV', () => {
  assert.equal(format24(570), '09:30');
  assert.equal(formatTime(785), '1:05 PM');
  assert.equal(formatTime(0), '12:00 AM');
  assert.equal(formatDuration(90), '1 h 30 min');
  assert.equal(formatDuration(25), '25 min');
});

test('back-to-back intervals do not overlap', () => {
  assert.equal(overlaps(540, 600, 600, 660), false);
  assert.equal(overlaps(540, 615, 600, 660), true);
});

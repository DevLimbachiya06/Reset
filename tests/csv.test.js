import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, toCsv, sessionsFromCsv } from '../public/js/core/csv.js';
import { ROOMS } from '../public/js/core/data.js';

test('parses quoted fields, escaped quotes and CRLF line endings', () => {
  const rows = parseCsv('a,b\r\n"x, y","say ""hi"""\n');
  assert.deepEqual(rows, [
    ['a', 'b'],
    ['x, y', 'say "hi"'],
  ]);
});

test('export neutralises spreadsheet formulas and quotes commas', () => {
  assert.equal(toCsv([['=cmd', 'a,b']]), `'=cmd,"a,b"\n`);
});

test('import keeps valid rows and reports each bad row with its line number', () => {
  const text = [
    'code,title,start,end,headcount,room,type',
    'CSE 1,Intro,09:00,10:00,30,LH-204,lecture',
    'CSE 2,Backwards,10:00,09:00,20,LH-204,lecture',
    'CSE 3,Lab,11:00,12:00,20,Nowhere,lab',
  ].join('\n');
  const result = sessionsFromCsv(text, ROOMS);
  assert.equal(result.sessions.length, 2);
  assert.equal(result.sessions[1].roomId, null);
  assert.ok(result.errors.some((e) => e.startsWith('Line 3:')));
  assert.ok(result.warnings.some((w) => w.includes('Nowhere')));
});

test('import rejects a file missing required columns', () => {
  const result = sessionsFromCsv('code,title\nCSE 1,Intro', ROOMS);
  assert.equal(result.sessions.length, 0);
  assert.match(result.errors[0], /Missing column/);
});

test('import preserves blank enrollment counts as unknown for round-tripping document schedules', () => {
  const result = sessionsFromCsv(
    'code,title,start,end,headcount,room,type\nCSE 3101,Operating Systems,09:00,10:00,,Auditorium A,lecture',
    ROOMS,
  );

  assert.equal(result.sessions[0].headcount, null);
  assert.equal(result.sessions[0].roomName, 'Auditorium A');
  assert.ok(result.warnings.some((warning) => warning.includes('capacity checks are unavailable')));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { ROOMS } from '../public/js/core/data.js';
import { extractMsDocText, sessionsFromText, textFromMammothHtml } from '../public/js/core/document-text.js';

test('extracts timed classes from text rows and matches known rooms', () => {
  const result = sessionsFromText(
    '09:00 AM - 10:00 AM | CSE 3101 | Operating Systems | Auditorium A',
    ROOMS,
  );

  assert.equal(result.sessions.length, 1);
  assert.equal(result.sessions[0].code, 'CSE 3101');
  assert.equal(result.sessions[0].title, 'Operating Systems');
  assert.equal(result.sessions[0].start, 540);
  assert.equal(result.sessions[0].end, 600);
  assert.equal(result.sessions[0].roomId, 'aud-a');
  assert.equal(result.sessions[0].headcount, null);
});

test('keeps unknown room names and does not invent a room assignment', () => {
  const result = sessionsFromText('CSE 3210 Advanced Data Structures 2:00 PM to 3:30 PM Lab B-15', ROOMS);

  assert.equal(result.sessions[0].roomId, null);
  assert.equal(result.sessions[0].roomName, 'Lab B-15');
  assert.ok(result.warnings.some((warning) => warning.includes('not reliably found')));
});

test('reports timed lines without a course code and does not import them', () => {
  const result = sessionsFromText('Office hours 09:00 to 10:00');

  assert.equal(result.sessions.length, 0);
  assert.ok(result.warnings.some((warning) => warning.includes('no recognizable course code')));
  assert.match(result.errors[0], /No class rows were detected/);
});

test('rejects invalid intervals and reports when no class rows can be detected', () => {
  const invalidInterval = sessionsFromText('CSE 3101 Operating Systems 10:00 to 09:00');
  const noRows = sessionsFromText('Spring semester timetable');

  assert.equal(invalidInterval.sessions.length, 0);
  assert.equal(invalidInterval.errors.length, 1);
  assert.match(noRows.errors[0], /No class rows were detected/);
});

test('keeps DOC table cell boundaries and decodes Mammoth table markup', () => {
  const blocks = [
    { type: 'paragraph', text: 'Schedule' },
    {
      type: 'table',
      rows: [{ cells: [{ paragraphs: [{ text: 'CSE 3101' }] }, { paragraphs: [{ text: 'Operating Systems' }] }] }],
    },
  ];

  assert.equal(extractMsDocText(blocks), 'Schedule\nCSE 3101\tOperating Systems');
  assert.equal(
    textFromMammothHtml('<table><tr><td><p>CSE 3101</p></td><td><p>Operating Systems</p></td></tr></table>'),
    'CSE 3101\tOperating Systems',
  );
});

test('keeps document paragraphs separate so each class can be reviewed', () => {
  const text = textFromMammothHtml(
    '<p>CSE 3101 Operating Systems 09:00 to 10:00</p><p>CSE 3104 Computer Networks 10:15 to 11:15</p>',
  );
  const result = sessionsFromText(text, ROOMS);

  assert.equal(result.sessions.length, 2);
  assert.deepEqual(result.sessions.map((session) => session.code), ['CSE 3101', 'CSE 3104']);
});

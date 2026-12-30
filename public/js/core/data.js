import { parseTime } from './time.js';

export const FEED_SEED = 'campus-2026';

/** Day end for shifting classes. Nothing is moved past this time. */
export const DAY_END = parseTime('18:00');

export const ROOMS = [
  { id: 'aud-a', name: 'Auditorium A', capacity: 150, type: 'lecture' },
  { id: 'lh-110', name: 'LH-110', capacity: 120, type: 'lecture' },
  { id: 'lh-204', name: 'LH-204', capacity: 80, type: 'lecture' },
  { id: 'r-302', name: 'Room 302', capacity: 60, type: 'lecture' },
  { id: 'sem-105', name: 'Seminar 105', capacity: 40, type: 'lecture' },
  { id: 'lab-c12', name: 'Lab C-12', capacity: 35, type: 'lab' },
  { id: 'lab-c14', name: 'Lab C-14', capacity: 30, type: 'lab' },
];

export const FACILITIES = [
  { id: 'food', name: 'Food court and cafeteria', type: 'food', capacity: 200, note: 'Hot meals, grab-and-go, water' },
  { id: 'lib', name: 'Library study floor', type: 'library', capacity: 120, note: 'Silent desks and charging bays' },
  { id: 'nap', name: 'Nap pods and rest lounge', type: 'rest', capacity: 16, note: '15 to 20 minute power naps' },
  { id: 'act', name: 'Breakout and activity rooms', type: 'activity', capacity: 60, note: 'Group resets, stretching' },
  { id: 'park', name: 'Campus parking deck', type: 'parking', capacity: 300, note: 'Gate sensor counts' },
];

// id, code, title, start, end, headcount, room, type, flexible
// Seeded problems: s6 and s7 clash in Seminar 105, s2 is over capacity,
// s5 is a lab booked into a lecture room, and s10 is fixed in time.
const ROWS = [
  ['s1', 'CSE 3101', 'Operating Systems', '09:00', '10:00', 32, 'aud-a', 'lecture', true],
  ['s2', 'CSE 3104', 'Computer Networks', '10:00', '11:00', 72, 'r-302', 'lecture', true],
  ['s3', 'MAT 3102', 'Probability and Statistics', '11:00', '12:00', 28, 'lh-204', 'lecture', true],
  ['s4', 'CSE 3110', 'Database Systems', '13:00', '14:00', 54, 'aud-a', 'lecture', true],
  ['s5', 'CSE 3112', 'Embedded Systems Lab', '14:00', '15:00', 30, 'lh-204', 'lab', true],
  ['s6', 'CSE 3107', 'Algorithms', '09:30', '10:30', 40, 'sem-105', 'lecture', true],
  ['s7', 'ENG 2101', 'Academic Writing', '10:15', '11:15', 25, 'sem-105', 'lecture', true],
  ['s8', 'CSE 3115', 'Security Lab', '12:00', '13:00', 25, 'lab-c12', 'lab', true],
  ['s9', 'CSE 3120', 'Cloud Computing', '13:00', '14:30', 90, 'lh-110', 'lecture', true],
  ['s10', 'MAT 3110', 'Linear Algebra', '15:00', '16:00', 60, 'r-302', 'lecture', false],
];

export const SESSIONS = ROWS.map(([id, code, title, start, end, headcount, roomId, type, flexible]) => ({
  id,
  code,
  title,
  start: parseTime(start),
  end: parseTime(end),
  headcount,
  roomId,
  type,
  flexible,
}));

/** The sample student takes these classes until they choose their own. */
export const DEFAULT_ENROLLMENT = ['s1', 's2', 's3', 's4', 's5'];

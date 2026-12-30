import { parseTime } from './time.js';

/** RFC 4180 style parser: quoted fields, escaped quotes, CRLF or LF line endings. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else quoted = false;
      } else {
        field += c;
      }
    } else if (c === '"') {
      quoted = true;
    } else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += c;
    }
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((v) => v.trim() !== ''));
}

/**
 * Writes CSV. Cells that a spreadsheet would read as a formula get a leading
 * apostrophe, so an exported file cannot run code when opened in Excel or Sheets.
 */
export function toCsv(rows) {
  const cell = (value) => {
    let s = value === null || value === undefined ? '' : String(value);
    if (typeof value === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(cell).join(',')).join('\n') + '\n';
}

const REQUIRED = ['code', 'title', 'start', 'end', 'headcount', 'room', 'type'];
const TYPES = ['lecture', 'lab'];

/**
 * Turns a timetable CSV into class sessions. Returns the valid sessions plus
 * errors (rows skipped) and warnings (rows kept, but with no known room).
 */
export function sessionsFromCsv(text, rooms) {
  const sessions = [];
  const errors = [];
  const warnings = [];
  const rows = parseCsv(text);
  if (!rows.length) return { sessions, errors: ['The file is empty.'], warnings };

  const header = rows[0].map((h) => h.trim().toLowerCase());
  const missing = REQUIRED.filter((c) => !header.includes(c));
  if (missing.length) {
    return { sessions, errors: [`Missing column(s): ${missing.join(', ')}.`], warnings };
  }
  const col = Object.fromEntries(header.map((h, i) => [h, i]));

  rows.slice(1).forEach((r, index) => {
    const line = index + 2;
    const get = (name) => (col[name] === undefined ? '' : (r[col[name]] ?? '').trim());
    try {
      const start = parseTime(get('start'));
      const end = parseTime(get('end'));
      if (end <= start) throw new Error('the end time must be after the start time');

      const headcountValue = get('headcount');
      const headcount = headcountValue === '' ? null : Number(headcountValue);
      if (headcount !== null && (!Number.isInteger(headcount) || headcount < 0)) {
        throw new Error('headcount must be a whole number');
      }

      const type = (get('type') || 'lecture').toLowerCase();
      if (!TYPES.includes(type)) throw new Error(`type must be lecture or lab, not "${type}"`);

      const roomName = get('room');
      const room = rooms.find((x) => x.name.toLowerCase() === roomName.toLowerCase());
      if (!room) warnings.push(`Line ${line}: room "${roomName}" is not in the room list, so the class is unassigned.`);
      if (headcount === null) warnings.push(`Line ${line}: enrollment count is blank, so capacity checks are unavailable.`);

      const flexible = !['no', 'false', 'fixed'].includes(get('flexible').toLowerCase());
      sessions.push({
        id: `csv-${line}`,
        code: get('code') || 'UNCODED',
        title: get('title') || 'Untitled',
        start,
        end,
        headcount,
        roomId: room?.id ?? null,
        roomName,
        type,
        flexible,
      });
    } catch (err) {
      errors.push(`Line ${line}: ${err.message}.`);
    }
  });

  return { sessions, errors, warnings };
}

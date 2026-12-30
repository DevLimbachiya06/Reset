import { parseTime } from './time.js';

const TIME_PATTERN = String.raw`(?:[01]?\d|2[0-3]):[0-5]\d(?:\s*[ap]m)?`;
const TIME_TOKEN = new RegExp(String.raw`\b${TIME_PATTERN}\b`, 'gi');
const COURSE_CODE = /\b[A-Z]{2,6}\s*[- ]?\s*\d{2,5}[A-Z]?\b/i;
const ROOM_PATTERN = /\b(?:room|auditorium|seminar|lecture\s+hall|lh|lab)\s*(?:#|[-:])?\s*[A-Z0-9]+(?:[-/][A-Z0-9]+)?\b/i;

function findRoom(text, rooms) {
  const knownRooms = [...rooms].sort((a, b) => b.name.length - a.name.length);
  for (const room of knownRooms) {
    const index = text.toLowerCase().lastIndexOf(room.name.toLowerCase());
    if (index >= 0) {
      return {
        name: room.name,
        id: room.id,
        text: `${text.slice(0, index)} ${text.slice(index + room.name.length)}`,
      };
    }
  }

  const match = ROOM_PATTERN.exec(text);
  if (!match) return { name: '', id: null, text };

  return {
    name: match[0].replace(/\s+/g, ' ').trim(),
    id: null,
    text: `${text.slice(0, match.index)} ${text.slice(match.index + match[0].length)}`,
  };
}

function cleanText(value) {
  return value
    .replace(/[|,;]+/g, ' ')
    .replace(/^[\s:–—-]+|[\s:–—-]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sessionsFromText(text, rooms = []) {
  const sessions = [];
  const errors = [];
  const warnings = [];
  const seen = new Set();
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');

  for (const [index, rawLine] of lines.entries()) {
    const line = rawLine.trim();
    if (!line) continue;

    const timeTokens = line.match(TIME_TOKEN) ?? [];
    if (timeTokens.length < 2) continue;

    const withoutTimes = line.replace(TIME_TOKEN, ' ');
    const codeMatch = COURSE_CODE.exec(withoutTimes);
    if (!codeMatch) {
      warnings.push(`Line ${index + 1}: found times but no recognizable course code.`);
      continue;
    }

    let start;
    let end;
    try {
      start = parseTime(timeTokens[0]);
      end = parseTime(timeTokens[1]);
      if (end <= start) throw new Error('the end time must be after the start time');
    } catch (error) {
      errors.push(`Line ${index + 1}: ${error.message}.`);
      continue;
    }

    const code = codeMatch[0].replace(/\s+/g, ' ').trim().toUpperCase();
    const uniqueKey = `${code}|${start}|${end}`;
    if (seen.has(uniqueKey)) {
      warnings.push(`Line ${index + 1}: duplicate class ${code} was skipped.`);
      continue;
    }
    seen.add(uniqueKey);

    const withoutTimesAndJoiner = withoutTimes.replace(/\bto\b/gi, ' ');
    const withoutCode = withoutTimesAndJoiner.replace(codeMatch[0], ' ');
    const room = findRoom(withoutCode, rooms);
    const title = cleanText(room.text);
    if (!title) warnings.push(`Line ${index + 1}: add a class title before saving.`);
    if (!room.name) warnings.push(`Line ${index + 1}: no room was detected; add one if available.`);
    else if (!room.id) {
      warnings.push(
        `Line ${index + 1}: room "${room.name}" is not in the campus list; capacity and room conflicts cannot be checked.`,
      );
    }

    sessions.push({
      id: `document-${sessions.length + 1}`,
      code,
      title,
      start,
      end,
      headcount: null,
      roomId: room.id,
      roomName: room.name,
      type: /\b(lab|laboratory|practical)\b/i.test(title) ? 'lab' : 'lecture',
      flexible: true,
    });
  }

  if (!sessions.length && !errors.length) {
    errors.push('No class rows were detected. Review the extracted text or try a CSV timetable.');
  } else if (sessions.length) {
    warnings.push('Enrollment counts and fixed-class status are not reliably found in documents. Review each row.');
  }

  return { sessions, errors, warnings };
}

export function extractMsDocText(blocks) {
  const lines = [];
  for (const block of blocks ?? []) {
    if (block.type === 'paragraph') {
      lines.push(block.text);
    } else if (block.type === 'table') {
      for (const row of block.rows) {
        lines.push(
          row.cells
            .map((cell) => cell.paragraphs.map((paragraph) => paragraph.text).join(' '))
            .join('\t'),
        );
      }
    }
  }
  return lines.filter(Boolean).join('\n');
}

export function textFromMammothHtml(html) {
  const stripMarkup = (value) =>
    value
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<[^>]*>/g, ' ')
      .replace(/&nbsp;|&#160;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/[ \t]+/g, ' ')
      .trim();

  return String(html ?? '')
    .replace(/<table\b[^>]*>([\s\S]*?)<\/table>/gi, (table) => {
      const rows = [...table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)];
      return rows
        .map((row) =>
          [...row[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)]
            .map((cell) => stripMarkup(cell[1]))
            .join('\t'),
        )
        .join('\n');
    })
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|h[1-6]|li|div)>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/ {2,}/g, ' ')
    .replace(/ *\t */g, '\t')
    .trim();
}

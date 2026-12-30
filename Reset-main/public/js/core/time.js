// Times are integers: minutes since midnight. Keeping them numeric makes
// overlap, gap and shift arithmetic exact and avoids time-string parsing in the logic.

export const DAY_MINUTES = 24 * 60;

const wrap = (minutes) => ((Math.round(minutes) % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
const pad = (n) => String(n).padStart(2, '0');

/** Accepts "09:30", "9:30 AM", "1:05 pm", or a number of minutes. Throws on bad input. */
export function parseTime(value) {
  if (typeof value === 'number') {
    if (!Number.isInteger(value) || value < 0 || value >= DAY_MINUTES) {
      throw new RangeError(`Minutes out of range: ${value}`);
    }
    return value;
  }
  const match = /^(\d{1,2}):(\d{2})\s*([ap]m)?$/i.exec(String(value).trim());
  if (!match) throw new Error(`"${value}" is not a time. Use HH:MM or h:MM AM/PM.`);
  let hours = Number(match[1]);
  const minutes = Number(match[2]);
  const meridiem = match[3]?.toLowerCase();
  if (meridiem) {
    if (hours < 1 || hours > 12) throw new Error(`"${value}" is not a valid 12-hour time.`);
    if (meridiem === 'pm' && hours !== 12) hours += 12;
    if (meridiem === 'am' && hours === 12) hours = 0;
  }
  if (hours > 23 || minutes > 59) throw new Error(`"${value}" is out of range.`);
  return hours * 60 + minutes;
}

/** 24-hour "HH:MM", used for CSV files. */
export function format24(minutes) {
  const m = wrap(minutes);
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}

/** 12-hour "h:MM AM/PM", used for display. */
export function formatTime(minutes) {
  const m = wrap(minutes);
  const h24 = Math.floor(m / 60);
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${pad(m % 60)} ${h24 < 12 ? 'AM' : 'PM'}`;
}

export function formatRange(start, end) {
  return `${formatTime(start)} to ${formatTime(end)}`;
}

export function formatDuration(minutes) {
  const abs = Math.abs(Math.round(minutes));
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** Half-open intervals: back-to-back classes (end == start) do not overlap. */
export function overlaps(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && bStart < aEnd;
}

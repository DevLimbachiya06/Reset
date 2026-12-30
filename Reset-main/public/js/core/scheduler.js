import { overlaps } from './time.js';

/** A room is "under-used" when the class fills less than this share of it. */
export const UNDER_USED_BELOW = 0.45;

export const sortByStart = (list) =>
  [...list].sort(
    (a, b) => a.start - b.start || a.end - b.end || String(a.id).localeCompare(String(b.id)),
  );

const typeOf = (s) => s.type ?? 'lecture';
const isFlexible = (s) => s.flexible !== false;

/** Classifies the gap between two classes. Negative means they overlap. */
export function classifyGap(minutes, minBreak = 15) {
  if (minutes < 0) return 'clash';
  if (minutes < minBreak) return 'back-to-back';
  if (minutes < 45) return 'reset';
  return 'meal';
}

/**
 * Analyses one student's day: clashes, gaps between classes, and runs of
 * back-to-back classes. Three or more classes in a row flags fatigue risk.
 */
export function analyzeDay(sessions, { minBreak = 15 } = {}) {
  const list = sortByStart(sessions);

  const clashes = [];
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      if (overlaps(list[i].start, list[i].end, list[j].start, list[j].end)) {
        clashes.push({ aId: list[i].id, bId: list[j].id });
      }
    }
  }

  const gaps = [];
  for (let i = 1; i < list.length; i++) {
    const prev = list[i - 1];
    const cur = list[i];
    const minutes = cur.start - prev.end;
    gaps.push({
      fromId: prev.id,
      toId: cur.id,
      start: prev.end,
      minutes,
      kind: classifyGap(minutes, minBreak),
    });
  }

  let longestStreak = list.length ? 1 : 0;
  let run = 1;
  let backToBackCount = 0;
  let resetMinutes = 0;
  for (const g of gaps) {
    if (g.kind === 'back-to-back' || g.kind === 'clash') {
      run++;
      if (g.kind === 'back-to-back') backToBackCount++;
    } else {
      run = 1;
    }
    if (g.kind === 'reset' || g.kind === 'meal') resetMinutes += g.minutes;
    longestStreak = Math.max(longestStreak, run);
  }

  return {
    sessions: list,
    gaps,
    clashes,
    backToBackCount,
    longestStreak,
    resetMinutes,
    fatigueRisk: longestStreak >= 3,
  };
}

/** Analyses the campus timetable: room clashes, capacity and type problems. */
export function analyzeCampus(sessions, rooms) {
  const roomsById = new Map(rooms.map((r) => [r.id, r]));
  const list = sortByStart(sessions);

  const conflicts = [];
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i];
      const b = list[j];
      if (a.roomId && a.roomId === b.roomId && overlaps(a.start, a.end, b.start, b.end)) {
        conflicts.push({ roomId: a.roomId, aId: a.id, bId: b.id });
      }
    }
  }

  const overCapacity = [];
  const underUsed = [];
  const unassigned = [];
  const typeMismatch = [];
  let fillSum = 0;
  let fillCount = 0;

  for (const s of list) {
    const room = roomsById.get(s.roomId);
    if (!room) {
      unassigned.push(s.id);
      continue;
    }
    if (room.type !== typeOf(s)) typeMismatch.push(s.id);
    if (Number.isFinite(s.headcount)) {
      const ratio = s.headcount / room.capacity;
      fillSum += ratio;
      fillCount++;
      if (s.headcount > room.capacity) overCapacity.push(s.id);
      else if (ratio < UNDER_USED_BELOW) underUsed.push(s.id);
    }
  }

  return {
    conflicts,
    overCapacity,
    underUsed,
    unassigned,
    typeMismatch,
    averageFill: fillCount ? Math.round((fillSum / fillCount) * 100) : 0,
  };
}

/**
 * Assigns rooms to classes without clashes. Each class takes the smallest free
 * room of the right type that fits, and keeps its current room when that room
 * still fits, so the timetable changes as little as possible.
 *
 * This is a greedy heuristic over start times. It is not guaranteed optimal
 * for every timetable, but it is fast and explainable, and any class it cannot
 * place is reported rather than hidden.
 */
export function assignRooms(sessions, rooms) {
  const placed = [];
  const result = new Map();
  const undersized = [];
  const unplaced = [];
  const unknownEnrollment = [];

  const busy = (roomId, start, end) =>
    placed.some((p) => p.roomId === roomId && overlaps(p.start, p.end, start, end));

  for (const s of sortByStart(sessions)) {
    const free = rooms.filter((r) => r.type === typeOf(s) && !busy(r.id, s.start, s.end));
    let chosen;
    if (!Number.isFinite(s.headcount)) {
      chosen = free.find((r) => r.id === s.roomId);
      if (!chosen) unknownEnrollment.push(s.id);
    } else {
      const fitting = free
        .filter((r) => r.capacity >= s.headcount)
        .sort((a, b) => a.capacity - b.capacity || a.id.localeCompare(b.id));

      chosen = fitting.find((r) => r.id === s.roomId) ?? fitting[0];
      if (!chosen && free.length) {
        chosen = [...free].sort((a, b) => b.capacity - a.capacity || a.id.localeCompare(b.id))[0];
        undersized.push(s.id);
      }
    }
    if (!chosen) {
      unplaced.push(s.id);
      result.set(s.id, { ...s, roomId: null });
      continue;
    }
    placed.push({ roomId: chosen.id, start: s.start, end: s.end });
    result.set(s.id, { ...s, roomId: chosen.id });
  }

  const changes = sessions
    .filter((s) => result.get(s.id).roomId !== s.roomId)
    .map((s) => ({ id: s.id, from: s.roomId, to: result.get(s.id).roomId }));

  return {
    sessions: sessions.map((s) => result.get(s.id)),
    changes,
    undersized,
    unplaced,
    unknownEnrollment,
  };
}

/**
 * Finds a room for a moved class: its own room if it still works, otherwise the
 * smallest free room of the right type that fits. Returns null if none exists.
 */
function findRoom(session, start, end, current, rooms) {
  const type = typeOf(session);
  const others = [...current.values()].filter((o) => o.id !== session.id && o.roomId);
  const ok = (r) =>
    r.type === type &&
    Number.isFinite(session.headcount) &&
    r.capacity >= session.headcount &&
    !others.some((o) => o.roomId === r.id && overlaps(o.start, o.end, start, end));

  const preferred = rooms.find((r) => r.id === session.roomId);
  if (preferred && ok(preferred)) return preferred;
  return (
    rooms
      .filter(ok)
      .sort((a, b) => a.capacity - b.capacity || a.id.localeCompare(b.id))[0] ?? null
  );
}

/**
 * Checks whether every later class can still be placed after a change.
 * Mirrors the main loop, so a shift is only accepted when the rest of the day
 * still works out within the limits.
 */
function planRest(list, from, prevEnd, o) {
  let end = prevEnd;
  for (let j = from; j < list.length; j++) {
    const s = list[j];
    const dur = s.end - s.start;
    const need = end + o.minBreak;
    if (s.start >= need) {
      end = s.end;
      continue;
    }
    if (!isFlexible(s)) {
      // A fixed class that already conflicts cannot be fixed by this change.
      end = Math.max(end, s.end);
      continue;
    }
    if (need - s.start > o.maxShift || need + dur > o.dayEnd) {
      return { ok: false, blockedBy: s.id };
    }
    end = need + dur;
  }
  return { ok: true };
}

/**
 * Creates a 15-minute break between a student's classes by moving flexible
 * classes later, within a shift limit, without breaking the rest of the day or
 * any room. Anything it cannot fix is returned with the reason.
 *
 * @param mySessions     the student's classes
 * @param campusSessions the full timetable, used to check room availability
 */
export function optimizeDay(mySessions, campusSessions, rooms, options = {}) {
  const o = {
    minBreak: options.minBreak ?? 15,
    maxShift: options.maxShift ?? 15,
    dayEnd: options.dayEnd ?? 18 * 60,
  };
  const list = sortByStart(mySessions);
  const current = new Map(campusSessions.map((s) => [s.id, { ...s }]));
  const placed = [];
  const changes = [];
  const unresolved = [];
  let prevEnd = null;

  list.forEach((s, i) => {
    const dur = s.end - s.start;
    let next = { ...s };
    const need = prevEnd === null ? s.start : prevEnd + o.minBreak;

    if (s.start < need) {
      const shift = need - s.start;
      if (!isFlexible(s)) {
        unresolved.push({ id: s.id, reason: 'fixed time, cannot be moved' });
      } else if (shift > o.maxShift) {
        unresolved.push({ id: s.id, reason: `needs ${shift} min of movement, limit is ${o.maxShift}` });
      } else if (need + dur > o.dayEnd) {
        unresolved.push({ id: s.id, reason: 'would run past the end of the day' });
      } else {
        const trial = { ...s, start: need, end: need + dur };
        const rest = planRest(list, i + 1, trial.end, o);
        if (!rest.ok) {
          unresolved.push({ id: s.id, reason: `moving it would push ${codeFor(rest.blockedBy, list)} past its limit` });
        } else {
          if (!Number.isFinite(trial.headcount)) {
            unresolved.push({ id: s.id, reason: 'enrollment is unknown, so a safe room fit cannot be checked' });
          } else {
            const room = findRoom(trial, trial.start, trial.end, current, rooms);
            if (!room) unresolved.push({ id: s.id, reason: 'no free room of the right type at the new time' });
            else next = { ...trial, roomId: room.id };
          }
        }
      }
    }

    if (next.start !== s.start || next.roomId !== s.roomId) {
      changes.push({
        id: s.id,
        fromStart: s.start,
        toStart: next.start,
        fromRoom: s.roomId,
        toRoom: next.roomId,
      });
    }
    placed.push(next);
    current.set(next.id, next);
    prevEnd = prevEnd === null ? next.end : Math.max(prevEnd, next.end);
  });

  return {
    sessions: placed,
    changes,
    unresolved,
    before: analyzeDay(list, { minBreak: o.minBreak }),
    after: analyzeDay(placed, { minBreak: o.minBreak }),
  };
}

const codeFor = (id, list) => list.find((s) => s.id === id)?.code ?? id;

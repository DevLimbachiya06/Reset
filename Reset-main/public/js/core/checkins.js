/**
 * Check-ins are people who say they are in a facility. A check-in counts as
 * present until the person checks out, or until it expires after `ttlMinutes`
 * with no check-out, so a forgotten check-in cannot inflate occupancy forever.
 *
 * `storage` is anything with getItem and setItem (localStorage, or a Map-backed
 * stand-in in tests). Pass null to keep the log in memory only.
 */
export function createCheckinLog({ storage = null, key = 'crp.checkins', ttlMinutes = 90 } = {}) {
  let entries = read();

  function read() {
    try {
      const raw = storage?.getItem(key);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function write() {
    try {
      storage?.setItem(key, JSON.stringify(entries));
    } catch {
      // Storage full or blocked: the log still works for this session.
    }
  }

  const isActive = (e, day, minutes) =>
    e.day === day && e.out === null && minutes >= e.at && minutes - e.at < ttlMinutes;

  return {
    checkIn(facilityId, day, minutes) {
      entries.push({
        id: `${day}-${minutes}-${entries.length}-${Math.random().toString(36).slice(2, 7)}`,
        facilityId,
        day,
        at: minutes,
        out: null,
      });
      write();
    },

    /** Closes the most recent open check-in for the facility. Returns false if none. */
    checkOut(facilityId, day, minutes) {
      const open = entries
        .filter((e) => e.facilityId === facilityId && isActive(e, day, minutes))
        .sort((a, b) => b.at - a.at)[0];
      if (!open) return false;
      open.out = minutes;
      write();
      return true;
    },

    activeCount(facilityId, day, minutes) {
      return entries.filter((e) => e.facilityId === facilityId && isActive(e, day, minutes)).length;
    },

    entries() {
      return entries.map((e) => ({ ...e }));
    },
  };
}

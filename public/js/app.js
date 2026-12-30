import { ROOMS, FACILITIES, SESSIONS, DEFAULT_ENROLLMENT, DAY_END, FEED_SEED } from './core/data.js';
import { formatTime, formatRange, formatDuration, format24 } from './core/time.js';
import { analyzeCampus, analyzeDay, assignRooms, optimizeDay, sortByStart } from './core/scheduler.js';
import { createSimulatedFeed, liveOccupancy, forecast } from './core/forecast.js';
import { createCheckinLog } from './core/checkins.js';
import { recommendResets, reminderPlan } from './core/reset.js';
import { toCsv, sessionsFromCsv } from './core/csv.js';

const KEYS = { enrollment: 'crp.enrollment', theme: 'crp.theme' };
const TABS = [
  ['campus', 'Campus timetable'],
  ['myday', 'My day'],
  ['live', 'Live campus'],
];
const LEVEL = {
  available: ['Available', 'ok'],
  moderate: ['Moderate', 'warning'],
  busy: ['Busy', 'danger'],
};
const KIND_TEXT = { 'back-to-back': 'Back to back', reset: 'Reset window', meal: 'Meal window', clash: 'Clash' };
const FEED_NOTE =
  `Simulated feed, seed "${FEED_SEED}". To connect physical sensors, implement read(facilityId, minutes) ` +
  'returning { occupied, capacity } and pass that object in place of the simulated feed.';

const $ = (selector) => document.querySelector(selector);
const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const storage = (() => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
})();

const feed = createSimulatedFeed({ facilities: FACILITIES, seed: FEED_SEED });
const checkins = createCheckinLog({ storage });

function loadEnrollment() {
  try {
    const raw = storage?.getItem(KEYS.enrollment);
    if (raw) return JSON.parse(raw);
  } catch {
    // Fall through to the default.
  }
  return DEFAULT_ENROLLMENT;
}

const state = {
  tab: 'campus',
  campus: { sessions: structuredClone(SESSIONS), changes: [], notes: [] },
  enrolled: new Set(loadEnrollment()),
  plan: null,
  planApplied: false,
  reminders: [],
  timers: [],
  clock: { mode: 'live', simMinutes: 12 * 60 },
};

// ---------- helpers ----------

const roomOf = (id) => ROOMS.find((r) => r.id === id);
const roomName = (id) => roomOf(id)?.name ?? 'Unassigned';
const facilityOf = (id) => FACILITIES.find((f) => f.id === id);
const codeOf = (id) => state.campus.sessions.find((s) => s.id === id)?.code ?? id;
const mySessions = () => state.campus.sessions.filter((s) => state.enrolled.has(s.id));

function nowMinutes() {
  if (state.clock.mode === 'sim') return state.clock.simMinutes;
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
}

function dayKey() {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
}

const pctAt = (facilityId, minutes) => {
  const f = facilityOf(facilityId);
  return Math.round((feed.read(facilityId, minutes).occupied / f.capacity) * 100);
};

function currentPlan() {
  if (!state.plan) {
    state.plan = optimizeDay(mySessions(), state.campus.sessions, ROOMS, {
      minBreak: 15,
      maxShift: 15,
      dayEnd: DAY_END,
    });
  }
  return state.plan;
}

const myView = () => (state.planApplied ? currentPlan().sessions : mySessions());

function clearTimers() {
  state.timers.forEach(clearTimeout);
  state.timers = [];
}

/** Anything that changes the timetable or enrolment makes the plan and reminders stale. */
function invalidate() {
  state.plan = null;
  state.planApplied = false;
  state.reminders = [];
  clearTimers();
}

function describeChange(c) {
  const parts = [];
  if (c.fromStart !== c.toStart) parts.push(`moved from ${formatTime(c.fromStart)} to ${formatTime(c.toStart)}`);
  if (c.fromRoom !== c.toRoom) parts.push(`room ${roomName(c.fromRoom)} to ${roomName(c.toRoom)}`);
  return `${codeOf(c.id)}: ${parts.join(', ')}`;
}

function toast(message) {
  const t = $('#toast');
  t.textContent = message;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), 3600);
}

// ---------- campus timetable ----------

const metric = (label, value) => `<div><dt>${label}</dt><dd>${value}</dd></div>`;

function viewCampus() {
  const { sessions, changes, notes } = state.campus;
  const a = analyzeCampus(sessions, ROOMS);

  const rows = sortByStart(sessions)
    .map((s) => {
      const room = roomOf(s.roomId);
      const flags = [];
      if (!room) flags.push(['danger', 'Unassigned']);
      if (room && s.headcount > room.capacity) flags.push(['danger', 'Over capacity']);
      if (room && room.type !== (s.type ?? 'lecture')) flags.push(['warning', 'Wrong room type']);
      if (a.conflicts.some((c) => c.aId === s.id || c.bId === s.id)) flags.push(['danger', 'Room clash']);
      if (room && s.headcount / room.capacity < 0.45) flags.push(['warning', 'Under-used']);
      const status = flags.length
        ? flags.map(([tone, label]) => `<span class="tag tag-${tone}">${label}</span>`).join(' ')
        : '<span class="tag tag-ok">Good fit</span>';
      const fill = room ? `${Math.round((s.headcount / room.capacity) * 100)}%` : '-';
      return `<tr>
        <td>${formatRange(s.start, s.end)}</td>
        <td><strong>${esc(s.code)}</strong><br><span class="muted">${esc(s.title)}</span></td>
        <td>${s.headcount}</td>
        <td>${esc(roomName(s.roomId))}${room ? ` (${room.capacity})` : ''}</td>
        <td>${fill}</td>
        <td>${status}</td>
      </tr>`;
    })
    .join('');

  return `
  <section class="panel">
    <div class="row between">
      <div>
        <h2>Campus timetable</h2>
        <p class="muted">Room clashes, capacity and room type across every class. Edits stay in this browser until you export.</p>
      </div>
      <div class="row">
        <button class="btn" type="button" data-action="import">Import CSV</button>
        <button class="btn" type="button" data-action="export">Export CSV</button>
        <button class="btn btn-primary" type="button" data-action="assign-rooms">Assign rooms</button>
        <button class="btn" type="button" data-action="restore">Restore sample</button>
      </div>
    </div>
    <dl class="metrics">
      ${metric('Room clashes', a.conflicts.length)}
      ${metric('Over capacity', a.overCapacity.length)}
      ${metric('Unassigned', a.unassigned.length)}
      ${metric('Average fill', `${a.averageFill}%`)}
    </dl>
    ${notes.length ? `<ul class="notes" role="status">${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
    ${changes.length
      ? `<h3>Last room assignment</h3><ul>${changes.map((c) => `<li>${esc(c.title)}: ${esc(c.from)} to ${esc(c.to)}</li>`).join('')}</ul>`
      : ''}
  </section>
  <section class="panel tbl-wrap" aria-label="Campus timetable">
    <table>
      <thead><tr><th>Time</th><th>Class</th><th>Headcount</th><th>Room (capacity)</th><th>Fill</th><th>Status</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </section>`;
}

async function importCsv(file) {
  if (!file) return;
  const result = sessionsFromCsv(await file.text(), ROOMS);
  const notes = [...result.errors, ...result.warnings];
  if (result.sessions.length) {
    state.campus.sessions = result.sessions;
    state.campus.changes = [];
    invalidate();
    notes.push(
      `Imported ${result.sessions.length} classes. Your enrolment matches classes by ID, so tick your classes again on My day.`,
    );
  } else {
    notes.unshift('Nothing was imported.');
  }
  state.campus.notes = notes;
  render();
}

function exportCampus() {
  const header = ['code', 'title', 'start', 'end', 'headcount', 'room', 'type', 'flexible'];
  const rows = [
    header,
    ...sortByStart(state.campus.sessions).map((s) => [
      s.code,
      s.title,
      format24(s.start),
      format24(s.end),
      s.headcount,
      roomOf(s.roomId)?.name ?? '',
      s.type ?? 'lecture',
      s.flexible === false ? 'no' : 'yes',
    ]),
  ];
  const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: 'text/csv' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'campus-timetable.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function assignCampusRooms() {
  const result = assignRooms(state.campus.sessions, ROOMS);
  state.campus.sessions = result.sessions;
  state.campus.changes = result.changes.map((c) => ({
    title: codeOf(c.id),
    from: roomName(c.from),
    to: roomName(c.to),
  }));
  state.campus.notes = [];
  if (result.unplaced.length) {
    state.campus.notes.push(`${result.unplaced.length} class(es) have no free room of the right type at their time.`);
  }
  if (result.undersized.length) {
    state.campus.notes.push(`${result.undersized.length} class(es) are bigger than any free room at their time.`);
  }
  invalidate();
  toast(`Rooms assigned. ${result.changes.length} class(es) moved.`);
}

function restoreCampus() {
  state.campus = { sessions: structuredClone(SESSIONS), changes: [], notes: [] };
  invalidate();
  toast('Sample timetable restored.');
}

// ---------- my day ----------

function viewMyDay() {
  const picks = sortByStart(state.campus.sessions)
    .map(
      (s) => `<label class="check">
        <input type="checkbox" data-enroll="${esc(s.id)}" ${state.enrolled.has(s.id) ? 'checked' : ''}>
        <span><strong>${esc(s.code)}</strong> ${esc(s.title)}<br>
        <span class="muted small">${formatRange(s.start, s.end)}, ${esc(roomName(s.roomId))}</span></span>
      </label>`,
    )
    .join('');

  const plan = currentPlan();
  const analysis = analyzeDay(myView());
  const recs = recommendResets(analysis.gaps, FACILITIES, pctAt);

  const timeline = analysis.sessions
    .map((s, i) => {
      const gap = i > 0 ? analysis.gaps[i - 1] : null;
      let gapItem = '';
      if (gap) {
        const text =
          gap.kind === 'clash'
            ? `Overlaps by ${formatDuration(gap.minutes)}`
            : `${KIND_TEXT[gap.kind]}${gap.minutes > 0 ? `, ${formatDuration(gap.minutes)}` : ''}`;
        gapItem = `<li class="gap gap-${gap.kind}">${text}</li>`;
      }
      return `${gapItem}<li class="slot">
        <time>${formatRange(s.start, s.end)}</time>
        <div><strong>${esc(s.code)}</strong> ${esc(s.title)}<br>
        <span class="muted small">${esc(roomName(s.roomId))}</span></div>
      </li>`;
    })
    .join('');

  const changeList = plan.changes.map((c) => `<li>${esc(describeChange(c))}</li>`).join('');
  const blockedList = plan.unresolved.map((u) => `<li>${esc(codeOf(u.id))}: ${esc(u.reason)}</li>`).join('');
  const reminderList = state.reminders
    .map((r) => `<li><strong>${formatTime(r.notifyAt)}</strong>: ${esc(r.message)}</li>`)
    .join('');
  const recList = recs.length
    ? recs
        .map(
          (r) => `<li><strong>${formatRange(r.gap.start, r.gap.start + r.gap.minutes)}</strong>: ${esc(
            r.facility?.name ?? 'No suitable spot',
          )}${r.pct !== null ? ` (${r.pct}% full)` : ''}</li>`,
        )
        .join('')
    : '<li class="muted">No reset windows yet. Gaps of 15 minutes or more appear here.</li>';

  return `
  <div class="two-col">
    <section class="panel">
      <h2>Your classes</h2>
      <p class="muted small">Tick the classes you attend. Everything on this tab is based on that list.</p>
      <div class="checklist">${picks}</div>
    </section>

    <section class="panel">
      <h2>Your day</h2>
      <dl class="metrics">
        ${metric('Back-to-back gaps', analysis.backToBackCount)}
        ${metric('Longest run', `${analysis.longestStreak} classes`)}
        ${metric('Reset time', formatDuration(analysis.resetMinutes))}
        ${metric('Clashes', analysis.clashes.length)}
      </dl>
      ${analysis.fatigueRisk ? '<p class="notice">Three or more classes back to back. Consider the break options below.</p>' : ''}
      ${analysis.sessions.length
        ? `<ol class="timeline">${timeline}</ol>`
        : '<p class="muted">Tick at least one class to see your day.</p>'}
    </section>
  </div>

  <section class="panel">
    <div class="row between">
      <div>
        <h2>Optimise my day</h2>
        <p class="muted small">Moves flexible classes later by up to 15 minutes to create a break, but only where the rest of the day still fits and a room is free. Fixed classes never move.</p>
      </div>
      ${state.planApplied
        ? '<button class="btn" type="button" data-action="revert">Use my original day</button>'
        : '<button class="btn btn-primary" type="button" data-action="optimize-day">Optimise my day</button>'}
    </div>
    ${state.planApplied
      ? `<p class="small">Back-to-back gaps: ${plan.before.backToBackCount} to ${plan.after.backToBackCount}. Longest run: ${plan.before.longestStreak} to ${plan.after.longestStreak} classes.</p>`
      : ''}
    ${plan.changes.length ? `<h3>Changes</h3><ul>${changeList}</ul>` : ''}
    ${plan.unresolved.length ? `<h3>Could not fix</h3><ul class="muted">${blockedList}</ul>` : ''}
  </section>

  <section class="panel">
    <div class="row between">
      <div>
        <h2>Reset windows</h2>
        <p class="muted small">The least busy suitable spot for each break, based on the forecast.</p>
      </div>
      <button class="btn" type="button" data-action="reminders">Set reminders</button>
    </div>
    <ul class="plain">${recList}</ul>
    ${state.reminders.length ? `<h3>Reminders</h3><ul class="plain">${reminderList}</ul>` : ''}
  </section>`;
}

async function setReminders() {
  const analysis = analyzeDay(myView());
  const recs = recommendResets(analysis.gaps, FACILITIES, pctAt);
  state.reminders = reminderPlan(recs, nowMinutes());
  clearTimers();

  if ('Notification' in window && Notification.permission === 'default') {
    try {
      await Notification.requestPermission();
    } catch {
      // Treated as not granted below.
    }
  }
  const canNotify = 'Notification' in window && Notification.permission === 'granted';
  const upcoming = state.reminders.filter((r) => r.delayMinutes >= 0);

  if (state.clock.mode === 'sim') {
    toast('Reminders are listed. They only fire in live-clock mode.');
  } else if (!upcoming.length) {
    toast('No upcoming reset windows to remind you about.');
  } else {
    if (canNotify) {
      upcoming.forEach((r) =>
        state.timers.push(
          setTimeout(() => new Notification('Campus Reset Planner', { body: r.message }), r.delayMinutes * 60000),
        ),
      );
      toast(`${upcoming.length} reminder(s) set. They fire while this page stays open.`);
    } else {
      toast('Reminders are listed here. Allow notifications to get them on screen.');
    }
  }
  render();
}

// ---------- live campus ----------

function viewLive() {
  return `
  <section class="panel">
    <h2>Campus facilities</h2>
    <p class="muted">Live readings, adjusted by check-ins. The forecast covers the next two hours.</p>
    <div class="row between">
      <fieldset class="segmented">
        <legend class="sr-only">Clock</legend>
        <label><input type="radio" name="clock" value="live"> Live clock</label>
        <label><input type="radio" name="clock" value="sim"> Simulated time</label>
      </fieldset>
      <div class="row">
        <label for="sim-slider">Time</label>
        <input id="sim-slider" type="range" min="480" max="1200" step="15">
        <output id="sim-out" for="sim-slider"></output>
      </div>
    </div>
    <p class="muted small">${esc(FEED_NOTE)}</p>
  </section>
  <div id="live-grid" class="facility-grid" aria-live="polite"></div>`;
}

function sparkline(points, tone) {
  const w = 240;
  const h = 48;
  const x = (i) => (i / (points.length - 1)) * w;
  const y = (p) => h - (Math.min(100, p.pct) / 100) * h;
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p).toFixed(1)}`).join(' ');
  const first = points[0].pct;
  const last = points[points.length - 1].pct;
  return `<svg class="spark spark-${tone}" viewBox="0 0 ${w} ${h}" role="img"
    aria-label="Forecast: ${first}% now, ${last}% in two hours">
    <path d="${d}" fill="none" stroke="currentColor" stroke-width="2" /></svg>`;
}

function facilityCard(f, t, active) {
  const live = liveOccupancy(f, t, feed, active);
  const points = forecast(f, t, feed, active);
  const peak = points.reduce((best, p) => (p.pct > best.pct ? p : best), points[0]);
  const [label, tone] = LEVEL[live.level];
  return `<article class="facility" aria-labelledby="fac-${f.id}">
    <div class="row between">
      <h3 id="fac-${f.id}">${esc(f.name)}</h3>
      <span class="tag tag-${tone}">${label}</span>
    </div>
    <p class="muted small">${esc(f.note)}</p>
    <div class="bar" role="img" aria-label="${live.pct}% full"><span class="bar-${tone}" style="width:${Math.min(100, live.pct)}%"></span></div>
    <p class="small">${live.occupied} of ${f.capacity} people (${live.pct}%). Checked in: ${active}.</p>
    ${sparkline(points, tone)}
    <p class="muted small">Next two hours peak at ${peak.pct}% around ${formatTime(peak.minutes)}.</p>
    <div class="row">
      <button class="btn" type="button" data-action="checkin" data-id="${f.id}">Check in</button>
      <button class="btn" type="button" data-action="checkout" data-id="${f.id}">Check out</button>
    </div>
  </article>`;
}

/** Updates only the grid, so the clock slider keeps focus while dragging. */
function updateLive() {
  const grid = $('#live-grid');
  if (!grid) return;
  const t = nowMinutes();
  document.querySelectorAll('input[name="clock"]').forEach((r) => (r.checked = r.value === state.clock.mode));
  const slider = $('#sim-slider');
  slider.value = state.clock.simMinutes;
  slider.disabled = state.clock.mode === 'live';
  $('#sim-out').textContent = `${formatTime(t)} (${state.clock.mode === 'live' ? 'live clock' : 'simulated'})`;
  grid.innerHTML = FACILITIES.map((f) => facilityCard(f, t, checkins.activeCount(f.id, dayKey(), t))).join('');
}

// ---------- shell ----------

function renderTabs() {
  $('#tabs').innerHTML = TABS.map(
    ([id, label]) =>
      `<button type="button" class="tab" data-tab="${id}" ${state.tab === id ? 'aria-current="page"' : ''}>${label}</button>`,
  ).join('');
}

function render() {
  renderTabs();
  const main = $('#main');
  if (state.tab === 'live') {
    if (!$('#live-grid')) main.innerHTML = viewLive();
    updateLive();
    return;
  }
  main.innerHTML = state.tab === 'campus' ? viewCampus() : viewMyDay();
}

function setTabFromHash() {
  const hash = location.hash.slice(1);
  state.tab = TABS.some(([id]) => id === hash) ? hash : 'campus';
  render();
}

function toggleTheme() {
  const root = document.documentElement;
  const current = root.dataset.theme ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  root.dataset.theme = current === 'dark' ? 'light' : 'dark';
  try {
    storage?.setItem(KEYS.theme, root.dataset.theme);
  } catch {
    // Preference not saved; the toggle still works for this visit.
  }
}

document.addEventListener('click', (event) => {
  const tab = event.target.closest('[data-tab]');
  if (tab) {
    location.hash = tab.dataset.tab;
    return;
  }
  const el = event.target.closest('[data-action]');
  if (!el) return;
  const id = el.dataset.id;

  switch (el.dataset.action) {
    case 'import':
      $('#csv-input').click();
      return;
    case 'export':
      exportCampus();
      return;
    case 'theme':
      toggleTheme();
      return;
    case 'reminders':
      setReminders();
      return;
    case 'assign-rooms':
      assignCampusRooms();
      break;
    case 'restore':
      restoreCampus();
      break;
    case 'optimize-day':
      invalidate();
      state.planApplied = true;
      currentPlan();
      toast('Day optimised. Review the changes below.');
      break;
    case 'revert':
      state.planApplied = false;
      state.reminders = [];
      clearTimers();
      break;
    case 'checkin':
      checkins.checkIn(id, dayKey(), nowMinutes());
      toast(`Checked in to ${facilityOf(id).name}.`);
      break;
    case 'checkout': {
      const ok = checkins.checkOut(id, dayKey(), nowMinutes());
      toast(ok ? 'Checked out.' : 'Nobody is checked in there right now.');
      break;
    }
    default:
      return;
  }
  render();
});

document.addEventListener('change', (event) => {
  const t = event.target;
  if (t.matches('[data-enroll]')) {
    if (t.checked) state.enrolled.add(t.dataset.enroll);
    else state.enrolled.delete(t.dataset.enroll);
    storage?.setItem(KEYS.enrollment, JSON.stringify([...state.enrolled]));
    invalidate();
    render();
  } else if (t.id === 'csv-input') {
    importCsv(t.files[0]).finally(() => (t.value = ''));
  } else if (t.name === 'clock') {
    state.clock.mode = t.value;
    updateLive();
  }
});

document.addEventListener('input', (event) => {
  if (event.target.id === 'sim-slider') {
    state.clock.simMinutes = Number(event.target.value);
    updateLive();
  }
});

window.addEventListener('hashchange', setTabFromHash);

const savedTheme = (() => {
  try {
    return storage?.getItem(KEYS.theme);
  } catch {
    return null;
  }
})();
if (savedTheme) document.documentElement.dataset.theme = savedTheme;

setTabFromHash();
setInterval(() => {
  if (state.tab === 'live') updateLive();
}, 30000);

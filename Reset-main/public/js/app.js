import '@fontsource-variable/archivo';
import { DEFAULT_ENROLLMENT, DAY_END, FACILITIES, FEED_SEED, ROOMS, SESSIONS } from './core/data.js';
import { createSimulatedFeed, forecast, liveOccupancy } from './core/forecast.js';
import { createCheckinLog } from './core/checkins.js';
import { analyzeCampus, analyzeDay, assignRooms, optimizeDay, sortByStart } from './core/scheduler.js';
import { recommendResets, reminderPlan } from './core/reset.js';
import { format24, formatDuration, formatRange, formatTime, parseTime } from './core/time.js';
import { sessionsFromCsv, toCsv } from './core/csv.js';
import { sessionsFromText } from './core/document-text.js';

const KEYS = { planner: 'crp.planner', oldEnrollment: 'crp.enrollment', theme: 'crp.theme' };
const TABS = [
  ['myday', 'Today', 'today'],
  ['campus', 'Timetable', 'grid'],
  ['live', 'Campus', 'campus'],
];
const LEVEL = {
  available: ['Available', 'available'],
  moderate: ['Moderate', 'moderate'],
  busy: ['Busy', 'busy'],
};

const $ = (selector, root = document) => root.querySelector(selector);
const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);

const icons = {
  today: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="3.5" y="5" width="17" height="16" rx="1"/><path d="M7.5 3v4M16.5 3v4M3.5 9.5h17M8 13h3M8 17h3"/></svg>',
  grid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="3.5" y="3.5" width="7" height="7"/><rect x="13.5" y="3.5" width="7" height="7"/><rect x="3.5" y="13.5" width="7" height="7"/><rect x="13.5" y="13.5" width="7" height="7"/></svg>',
  campus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M3 20.5h18M5 20V8l7-4 7 4v12M9 10h1M14 10h1M9 14h1M14 14h1M10 20v-3h4v3"/></svg>',
  sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg>',
  moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M20.2 15.1A8.4 8.4 0 0 1 8.9 3.8 8.5 8.5 0 1 0 20.2 15.1Z"/></svg>',
};

const storage = (() => {
  try {
    return window.localStorage;
  } catch (error) {
    console.error('Browser storage is unavailable.', error);
    return null;
  }
})();

let storageWarning = storage
  ? ''
  : 'Browser storage is unavailable. Changes will last only until this page is closed.';
let transitionToken = 0;
let introTimer = 0;

function isValidSession(session) {
  return Boolean(
    session &&
    typeof session.id === 'string' &&
    typeof session.code === 'string' &&
    typeof session.title === 'string' &&
    Number.isInteger(session.start) &&
    Number.isInteger(session.end) &&
    session.start >= 0 &&
    session.end > session.start &&
    session.end <= 1440 &&
    (session.headcount === null || (Number.isInteger(session.headcount) && session.headcount >= 0)) &&
    (session.roomId === null || typeof session.roomId === 'string'),
  );
}

function loadPlanner() {
  if (!storage) return { sessions: structuredClone(SESSIONS), enrolled: [...DEFAULT_ENROLLMENT], source: 'sample' };

  try {
    const raw = storage.getItem(KEYS.planner);
    if (raw) {
      const saved = JSON.parse(raw);
      if (
        !Array.isArray(saved.sessions) ||
        !saved.sessions.every(isValidSession) ||
        !Array.isArray(saved.enrolled)
      ) {
        throw new Error('Saved timetable data is invalid.');
      }
      const ids = new Set(saved.sessions.map((session) => session.id));
      return {
        sessions: saved.sessions,
        enrolled: saved.enrolled.filter((id) => typeof id === 'string' && ids.has(id)),
        source: saved.source === 'imported' ? 'imported' : 'sample',
      };
    }

    const oldEnrollment = storage.getItem(KEYS.oldEnrollment);
    const enrolled = oldEnrollment ? JSON.parse(oldEnrollment) : DEFAULT_ENROLLMENT;
    if (!Array.isArray(enrolled)) throw new Error('Saved class selections are invalid.');
    const sampleIds = new Set(SESSIONS.map((session) => session.id));
    return {
      sessions: structuredClone(SESSIONS),
      enrolled: enrolled.filter((id) => typeof id === 'string' && sampleIds.has(id)),
      source: 'sample',
    };
  } catch (error) {
    console.error('Saved timetable could not be loaded.', error);
    storageWarning = 'Saved timetable data could not be read. The sample timetable is shown; import or restore your schedule after checking browser storage.';
    return { sessions: structuredClone(SESSIONS), enrolled: [...DEFAULT_ENROLLMENT], source: 'sample' };
  }
}

const savedPlanner = loadPlanner();
const feed = createSimulatedFeed({ facilities: FACILITIES, seed: FEED_SEED });
const checkins = createCheckinLog({ storage });
const state = {
  tab: 'myday',
  campus: { sessions: savedPlanner.sessions, changes: [], notes: [] },
  enrolled: new Set(savedPlanner.enrolled),
  scheduleSource: savedPlanner.source,
  plan: null,
  planApplied: false,
  reminders: [],
  timers: [],
  import: null,
  theme: null,
  offline: { support: 'checking' },
  clock: { mode: 'live', simMinutes: 12 * 60 },
};

function roomOf(id) {
  return ROOMS.find((room) => room.id === id);
}

function roomLabel(session) {
  return roomOf(session.roomId)?.name ?? session.roomName?.trim() ?? 'Unassigned';
}

function facilityOf(id) {
  return FACILITIES.find((facility) => facility.id === id);
}

function codeOf(id) {
  return state.campus.sessions.find((session) => session.id === id)?.code ?? id;
}

function mySessions() {
  return state.campus.sessions.filter((session) => state.enrolled.has(session.id));
}

function nowMinutes() {
  if (state.clock.mode === 'sim') return state.clock.simMinutes;
  const date = new Date();
  return date.getHours() * 60 + date.getMinutes();
}

function dayKey() {
  const date = new Date();
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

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

function myView() {
  return state.planApplied ? currentPlan().sessions : mySessions();
}

function clearTimers() {
  state.timers.forEach(clearTimeout);
  state.timers = [];
}

function invalidate() {
  state.plan = null;
  state.planApplied = false;
  state.reminders = [];
  clearTimers();
}

function persistPlanner() {
  if (!storage) return false;
  try {
    storage.setItem(KEYS.planner, JSON.stringify({
      sessions: state.campus.sessions,
      enrolled: [...state.enrolled],
      source: state.scheduleSource,
    }));
    storageWarning = '';
    return true;
  } catch (error) {
    console.error('Timetable changes could not be saved.', error);
    storageWarning = 'Timetable changes could not be saved on this device. Free browser storage space or allow site storage, then export a CSV backup.';
    return false;
  }
}

function toast(message) {
  const element = $('#toast');
  element.textContent = message;
  element.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { element.hidden = true; }, 3600);
}

function pctAt(facilityId, minutes) {
  const facility = facilityOf(facilityId);
  return Math.round((feed.read(facilityId, minutes).occupied / facility.capacity) * 100);
}

function storageNotice() {
  return storageWarning ? `<p class="storage-notice" role="status">${esc(storageWarning)}</p>` : '';
}

function resolvedTheme() {
  return document.documentElement.dataset.theme ??
    (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
}

function updateThemeButton() {
  const button = $('[data-action="theme"]');
  if (!button) return;
  const theme = resolvedTheme();
  button.innerHTML = icons[theme === 'dark' ? 'sun' : 'moon'];
  button.setAttribute('aria-label', `Use ${theme === 'dark' ? 'light' : 'dark'} theme`);
  button.setAttribute('aria-pressed', String(theme === 'dark'));
  const themeColor = document.querySelector('meta[name="theme-color"]');
  if (themeColor) themeColor.setAttribute('content', theme === 'dark' ? '#111922' : '#f2f5f8');
}

function toggleTheme() {
  const next = resolvedTheme() === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  updateThemeButton();
  try {
    storage?.setItem(KEYS.theme, next);
  } catch (error) {
    console.error('Theme preference could not be saved.', error);
    toast('Theme changed for this visit, but the preference could not be saved.');
  }
}

function updateConnection() {
  const status = $('#connection');
  if (!status) return;
  if (!navigator.onLine) status.textContent = 'Offline';
  else if (state.offline.support === 'ready') status.textContent = 'Offline ready';
  else if (state.offline.support === 'checking') status.textContent = 'Preparing offline access';
  else if (state.offline.support === 'failed') status.textContent = 'Offline setup failed';
  else if (state.offline.support === 'unsupported') status.textContent = 'Offline mode unavailable';
  else status.textContent = 'Local preview';
}

async function setupOfflineSupport() {
  if (!('serviceWorker' in navigator)) {
    state.offline.support = 'unsupported';
    updateConnection();
    return;
  }
  if (import.meta.env.DEV) {
    state.offline.support = 'development';
    updateConnection();
    return;
  }
  try {
    await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' });
    await navigator.serviceWorker.ready;
    state.offline.support = 'ready';
  } catch (error) {
    console.error('Offline app shell could not be installed.', error);
    state.offline.support = 'failed';
  }
  updateConnection();
}

window.addEventListener('online', updateConnection);
window.addEventListener('offline', updateConnection);

function renderTabs() {
  const contents = TABS.map(([id, label, icon]) =>
    `<a class="tab" href="#${id}" data-tab="${id}" ${state.tab === id ? 'aria-current="page"' : ''}>
      ${icons[icon]}<span>${label}</span>
    </a>`,
  ).join('');
  $('#tabs').innerHTML = contents;
  $('#bottom-tabs').innerHTML = TABS.map(([id, label, icon]) =>
    `<a class="nav-link" href="#${id}" data-tab="${id}" ${state.tab === id ? 'aria-current="page"' : ''}>
      ${icons[icon]}<span>${label}</span>
    </a>`,
  ).join('');
}

function renderActionDock() {
  const dock = $('#action-dock');
  let action = '';
  if (state.tab === 'myday' && mySessions().length) {
    action = state.planApplied
      ? '<button class="button" type="button" data-action="revert">Use original day</button>'
      : '<button class="button button-primary" type="button" data-action="optimize-day">Optimize my day</button>';
  } else if (state.tab === 'campus' && !state.import) {
    action = '<button class="button button-primary" type="button" data-action="import">Import timetable</button>';
  }
  dock.innerHTML = action;
  dock.hidden = !action;
}

function pageHead(title, summary, source = '') {
  return `<header class="page-head">
    <div class="page-head-copy"><h1>${title}</h1><p class="page-date">${summary}</p></div>
    ${source ? `<p class="page-source">${source}</p>` : ''}
  </header>`;
}

function gapLabel(gap) {
  if (gap.kind === 'clash') return `Overlap by ${formatDuration(Math.abs(gap.minutes))}`;
  if (gap.kind === 'back-to-back') {
    return gap.minutes === 0 ? 'Classes back-to-back' : `${formatDuration(gap.minutes)} between classes`;
  }
  return `${formatDuration(gap.minutes)} open for ${gap.kind === 'meal' ? 'a meal' : 'a break'}`;
}

function renderAgenda(sessions, analysis) {
  if (!sessions.length) {
    return '<div class="empty-state"><h3>No classes selected</h3><p class="copy">Choose the classes you attend in your timetable to build your day.</p></div>';
  }
  const gapsByStart = new Map(analysis.gaps.map((gap) => [gap.toId, gap]));
  return `<ol class="timeline">${sortByStart(sessions).map((session) => {
    const gap = gapsByStart.get(session.id);
    const gapMarkup = gap
      ? `<li class="gap-row ${gap.kind === 'clash' ? 'gap-row--clash' : gap.kind === 'back-to-back' ? 'gap-row--short' : ''}">${esc(gapLabel(gap))}</li>`
      : '';
    return `${gapMarkup}<li class="agenda-row">
      <time datetime="${format24(session.start)}">${formatTime(session.start)}</time>
      <div class="agenda-course"><strong>${esc(session.code)}</strong><span>${esc(session.title)} · ${esc(roomLabel(session))}</span></div>
    </li>`;
  }).join('')}</ol>`;
}

function renderMetrics(analysis) {
  return `<dl class="metrics-line">
    <div><dt>Short breaks</dt><dd>${analysis.backToBackCount}</dd></div>
    <div><dt>Longest run</dt><dd>${analysis.longestStreak} ${analysis.longestStreak === 1 ? 'class' : 'classes'}</dd></div>
    <div><dt>Reset time</dt><dd>${formatDuration(analysis.resetMinutes)}</dd></div>
    <div><dt>Clashes</dt><dd>${analysis.clashes.length}</dd></div>
  </dl>`;
}

function renderMyDay() {
  const sessions = sortByStart(myView());
  const analysis = analyzeDay(sessions);
  const plan = currentPlan();
  const recommendations = recommendResets(analysis.gaps, FACILITIES, pctAt);
  const now = nowMinutes();
  const active = sessions.find((session) => session.start <= now && now < session.end);
  const next = active ?? sessions.find((session) => session.start > now);
  const today = new Intl.DateTimeFormat(undefined, { weekday: 'long' }).format(new Date());
  const focus = next
    ? `<section class="class-plane" aria-label="${active ? 'Current class' : 'Next class'}">
        <div class="class-plane-copy"><p class="class-plane-state">${active ? 'In progress' : 'Next on your plan'}</p>
        <h2>${esc(next.code)}</h2><p class="class-plane-title">${esc(next.title)}</p></div>
        <p class="class-plane-time">${formatRange(next.start, next.end)}</p>
        <p class="class-plane-room">${esc(roomLabel(next))}</p>
      </section>`
    : sessions.length
      ? '<section class="empty-state"><h2>No more classes today</h2><p class="copy">Your timetable has no upcoming classes.</p></section>'
      : '<section class="empty-state"><h2>Start with your timetable</h2><p class="copy">Import a schedule or choose classes from the sample to build today around your actual day.</p><div class="button-row empty-actions"><a class="button button-primary" href="#campus">Open timetable</a></div></section>';

  const focusIndex = next ? sessions.findIndex((session) => session.id === next.id) : -1;
  const earlierSessions = focusIndex > 0 ? sessions.slice(0, focusIndex) : [];
  const remainingSessions = focusIndex >= 0 ? sessions.slice(focusIndex + 1) : sessions;
  const nextGap = next && analysis.gaps.find((gap) =>
    gap.fromId === next.id && (gap.kind === 'reset' || gap.kind === 'meal'),
  );
  const breakCallout = nextGap
    ? `<div class="break-callout" role="note" aria-label="${formatDuration(nextGap.minutes)} open for ${nextGap.kind === 'meal' ? 'a meal' : 'a break'}">
        <span class="break-callout-rule" aria-hidden="true"></span>
        <p><strong>${formatDuration(nextGap.minutes)}</strong> open for ${nextGap.kind === 'meal' ? 'a meal' : 'a break'}</p>
      </div>`
    : '';
  const agendaMarkup = !sessions.length
    ? ''
    : next
    ? remainingSessions.length
      ? renderAgenda(remainingSessions, analyzeDay(remainingSessions))
      : '<p class="copy schedule-note">No more classes after this one.</p>'
    : renderAgenda(sessions, analysis);
  const earlierMarkup = earlierSessions.length
    ? `<details class="earlier-today"><summary>Earlier today · ${earlierSessions.length} ${earlierSessions.length === 1 ? 'class' : 'classes'}</summary>
       ${renderAgenda(earlierSessions, analyzeDay(earlierSessions))}</details>`
    : '';

  const recommendationsMarkup = recommendations.length
    ? recommendations.map((recommendation) =>
      `<li><strong>${formatRange(recommendation.gap.start, recommendation.gap.start + recommendation.gap.minutes)}</strong>
        <span> ${esc(recommendation.facility?.name ?? 'No suitable spot')}${recommendation.pct !== null ? `, ${recommendation.pct}% full` : ''}</span></li>`,
    ).join('')
    : '<li class="muted">Reset suggestions appear when there is a gap of at least 15 minutes.</li>';
  const changes = plan.changes.map((change) => {
    const parts = [];
    if (change.fromStart !== change.toStart) parts.push(`moved from ${formatTime(change.fromStart)} to ${formatTime(change.toStart)}`);
    if (change.fromRoom !== change.toRoom) parts.push(`room ${roomLabel({ roomId: change.fromRoom })} to ${roomLabel({ roomId: change.toRoom })}`);
    return `<li><strong>${esc(codeOf(change.id))}</strong>: ${esc(parts.join(', '))}</li>`;
  }).join('');
  const unresolved = plan.unresolved.map((item) =>
    `<li><strong>${esc(codeOf(item.id))}</strong>: ${esc(item.reason)}</li>`,
  ).join('');
  const reminders = state.reminders.map((reminder) =>
    `<li><strong>${formatTime(reminder.notifyAt)}</strong> ${esc(reminder.message)}</li>`,
  ).join('');
  const classSelection = sortByStart(state.campus.sessions).map((session) =>
    `<label class="check-row">
      <input type="checkbox" data-enroll="${esc(session.id)}" ${state.enrolled.has(session.id) ? 'checked' : ''}>
      <span><span class="check-title"><strong>${esc(session.code)}</strong> ${esc(session.title)}</span>
      <span class="check-detail">${formatRange(session.start, session.end)}, ${esc(roomLabel(session))}</span></span>
    </label>`,
  ).join('');

  return `<div class="page">
    ${pageHead('Make room between classes.', `Your ${today}`)}
    ${storageNotice()}
    ${focus}
    ${breakCallout}
    <section class="section" aria-labelledby="day-sequence">
      <div class="section-head"><h2 id="day-sequence">Today</h2><p>${sessions.length} ${sessions.length === 1 ? 'class' : 'classes'}</p></div>
      ${agendaMarkup}
      ${earlierMarkup}
      ${sessions.length ? renderMetrics(analysis) : ''}
      ${analysis.fatigueRisk ? '<p class="notice">Three or more classes run back to back. Review your options for a break.</p>' : ''}
      ${sessions.length ? (state.planApplied
        ? '<button class="button inline-primary" type="button" data-action="revert">Use original day</button>'
        : '<button class="button button-primary inline-primary" type="button" data-action="optimize-day">Optimize my day</button>') : ''}
    </section>
    ${sessions.length ? `<section class="section">
      <div class="section-head"><h2>Make room for a break</h2><p>Flexible classes can move up to 15 minutes.</p></div>
      <p class="copy plan-copy">The planner tries to create a 15-minute break without moving fixed classes or creating room conflicts.</p>
      ${state.planApplied ? `<div class="plan-result">
        <p class="small">Short breaks: ${plan.before.backToBackCount} to ${plan.after.backToBackCount}. Longest run: ${plan.before.longestStreak} to ${plan.after.longestStreak} classes.</p>
        ${changes ? `<div><h3>Suggested changes</h3><ul>${changes}</ul></div>` : '<p class="muted">No classes needed to move.</p>'}
        ${unresolved ? `<div><h3>Could not change</h3><ul>${unresolved}</ul></div>` : ''}
      </div>` : ''}
    </section>
    <section class="section">
      <div class="section-head">
        <div><h2>Reset windows</h2><p>Based on the simulated campus forecast.</p></div>
        <button class="button button-compact" type="button" data-action="reminders">Set reminders</button>
      </div>
      <ul class="plain-list">${recommendationsMarkup}</ul>
      ${state.reminders.length ? `<h3 class="reminders-heading">Reminders</h3><ul class="plain-list">${reminders}</ul>` : ''}
    </section>` : ''}
    ${state.campus.sessions.length ? `<details class="section class-selection">
      <summary class="section-head selection-summary">
        <span><h2>Choose your classes</h2><span class="copy">Select the classes you attend.</span></span>
        <span class="selection-action">Edit</span>
        <span class="selection-count">${mySessions().length} selected</span>
      </summary>
      <div class="checklist">${classSelection}</div>
    </details>` : ''}
  </div>`;
}

function campusFlags(session, analysis) {
  const room = roomOf(session.roomId);
  const flags = [];
  if (analysis.conflicts.some((conflict) => conflict.aId === session.id || conflict.bId === session.id)) {
    flags.push(['danger', 'Room clash']);
  }
  if (!room) {
    flags.push(['danger', session.roomName ? 'Room not in campus list' : 'Room unassigned']);
  } else {
    if (Number.isFinite(session.headcount) && session.headcount > room.capacity) flags.push(['danger', 'Over capacity']);
    if (room.type !== (session.type ?? 'lecture')) flags.push(['warning', 'Wrong room type']);
    if (Number.isFinite(session.headcount) && session.headcount / room.capacity < .45) flags.push(['warning', 'Under-used']);
  }
  if (!Number.isFinite(session.headcount)) flags.push(['warning', 'Enrollment unknown']);
  if (!flags.length) flags.push(['good', 'Good fit']);
  return flags.map(([tone, label]) => `<span class="flag ${tone === 'danger' ? 'flag--danger' : tone === 'good' ? 'flag--good' : ''}">${label}</span>`).join('');
}

function renderImportFields() {
  const current = state.import;
  if (!current) return '';
  if (current.status === 'reading') {
    return `<section class="import-panel" aria-labelledby="import-heading">
      <h2 id="import-heading">Reading your timetable</h2>
      <p class="import-name">${esc(current.fileName)}</p>
      <p class="import-progress" id="import-progress" role="status" aria-live="polite">${esc(current.message)}</p>
      <button class="button" type="button" data-action="cancel-import">Cancel import</button>
    </section>`;
  }
  if (current.status === 'error') {
    return `<section class="import-panel" aria-labelledby="import-heading">
      <h2 id="import-heading">Could not read this file</h2>
      <p class="notice error-notice">${esc(current.message)}</p>
      <div class="button-row"><button class="button button-primary" type="button" data-action="import">Choose another file</button>
      <button class="button" type="button" data-action="cancel-import">Close</button></div>
    </section>`;
  }

  const errors = [...(current.errors ?? []), ...(current.validationErrors ?? [])];
  const warnings = current.warnings ?? [];
  const classes = current.sessions ?? [];
  const review = classes.length
    ? `<form id="import-review-form">
        <div class="import-fields">${classes.map((session, index) => {
          const roomText = roomOf(session.roomId)?.name ?? session.roomName ?? '';
          const headcount = session.headcount === null || session.headcount === undefined ? '' : session.headcount;
          return `<fieldset class="import-row">
            <legend>${esc(session.code || 'New class')}</legend>
            <div class="field-grid">
              <label class="field">Course code<input name="import-code-${index}" data-import-field="code" data-index="${index}" value="${esc(session.code)}" autocomplete="off" required></label>
              <label class="field">Class title<input name="import-title-${index}" data-import-field="title" data-index="${index}" value="${esc(session.title)}" autocomplete="off" required></label>
              <label class="field">Starts<input name="import-start-${index}" type="time" data-import-field="start" data-index="${index}" value="${format24(session.start)}" required></label>
              <label class="field">Ends<input name="import-end-${index}" type="time" data-import-field="end" data-index="${index}" value="${format24(session.end)}" required></label>
              <label class="field">Room, if known<input name="import-room-${index}" data-import-field="roomName" data-index="${index}" value="${esc(roomText)}" autocomplete="off"></label>
              <label class="field">Enrollment, if known<input name="import-headcount-${index}" type="number" inputmode="numeric" min="0" step="1" data-import-field="headcount" data-index="${index}" value="${headcount}"></label>
              <label class="field">Class type<select name="import-type-${index}" data-import-field="type" data-index="${index}">
                <option value="lecture" ${session.type === 'lecture' ? 'selected' : ''}>Lecture</option>
                <option value="lab" ${session.type === 'lab' ? 'selected' : ''}>Lab</option>
              </select></label>
              <label class="field-checkbox"><input type="checkbox" data-import-field="flexible" data-index="${index}" ${session.flexible !== false ? 'checked' : ''}> Time can move during optimization</label>
            </div>
          </fieldset>`;
        }).join('')}</div>
        <p class="notice">Saving replaces the current timetable on this device. Check each class before saving.</p>
        <div class="import-actions">
          <button class="button button-primary" type="submit">Save timetable on this device</button>
          <button class="button" type="button" data-action="cancel-import">Keep current timetable</button>
        </div>
      </form>`
    : current.text !== undefined
      ? `<label class="field" for="extracted-text">Extracted text<textarea class="source-editor" id="extracted-text" data-action="edit-source">${esc(current.text)}</textarea></label>
         <div class="import-actions"><button class="button button-primary" type="button" data-action="analyze-text">Analyze text</button>
         <button class="button" type="button" data-action="import">Choose another file</button></div>`
      : `<div class="empty-state"><h3>No classes to review</h3><p class="copy">Choose another file or export your timetable as CSV and import it here.</p>
         <button class="button button-primary empty-actions" type="button" data-action="import">Choose another file</button></div>`;

  return `<section class="import-panel" aria-labelledby="import-heading">
    <h2 id="import-heading">Review imported classes</h2>
    <p class="import-name">${esc(current.fileName)}</p>
    <p class="copy">Documents are read on this device. Timetables are not uploaded. Confirm every detected time, room, and course before saving.</p>
    ${errors.length ? `<ul class="status-list status-list--error" role="alert">${errors.map((error) => `<li>${esc(error)}</li>`).join('')}</ul>` : ''}
    ${warnings.length ? `<ul class="status-list" role="status">${warnings.map((warning) => `<li>${esc(warning)}</li>`).join('')}</ul>` : ''}
    ${classes.length ? `<p class="offline-note">${classes.length} ${classes.length === 1 ? 'class' : 'classes'} detected. Blank enrollment counts stay unknown; English OCR is used only when needed.</p>` : ''}
    ${review}
    ${current.text && classes.length ? `<details class="source-details"><summary>Show extracted source text</summary><textarea class="source-editor" readonly>${esc(current.text)}</textarea></details>` : ''}
  </section>`;
}

function renderCampus() {
  const sessions = sortByStart(state.campus.sessions);
  const analysis = analyzeCampus(sessions, ROOMS);
  const knownCounts = sessions.filter((session) => Number.isFinite(session.headcount)).length;
  const average = knownCounts ? `${analysis.averageFill}%` : 'Not available';
  const rows = sessions.map((session) => {
    const room = roomOf(session.roomId);
    const enrollment = Number.isFinite(session.headcount) ? session.headcount : 'Unknown';
    const capacity = room ? room.capacity : 'Not listed';
    return `<details class="campus-class">
      <summary class="campus-summary">
        <time class="campus-time">${formatRange(session.start, session.end)}</time>
        <span class="campus-name"><strong>${esc(session.code)}</strong><span>${esc(session.title)}</span></span>
        <span class="campus-room">${esc(roomLabel(session))}</span>
      </summary>
      <dl class="campus-detail">
        <div><dt>Enrollment</dt><dd>${enrollment}</dd></div>
        <div><dt>Room capacity</dt><dd>${capacity}</dd></div>
        <div><dt>Room fit</dt><dd>${campusFlags(session, analysis)}</dd></div>
      </dl>
    </details>`;
  }).join('');
  const notes = state.campus.notes.length
    ? `<ul class="status-list" role="status">${state.campus.notes.map((note) => `<li>${esc(note)}</li>`).join('')}</ul>`
    : '';
  const changes = state.campus.changes.length
    ? `<section class="section"><div class="section-head"><h2>Room assignment changes</h2></div>
       <ul class="plain-list">${state.campus.changes.map((change) =>
         `<li><strong>${esc(change.title)}</strong>: ${esc(change.from)} to ${esc(change.to)}</li>`,
       ).join('')}</ul></section>`
    : '';

  return `<div class="page">
    ${pageHead('Timetable', 'Classes, rooms, and enrollment', state.scheduleSource === 'imported' ? 'Saved on this device' : 'Sample schedule')}
    ${storageNotice()}
    <p class="copy">Room and capacity checks use the campus list. Readings are local; no timetable is uploaded.</p>
    <div class="toolbar" aria-label="Timetable actions">
      <button class="button button-primary" type="button" data-action="import">Import timetable</button>
      <button class="button" type="button" data-action="export" ${sessions.length ? '' : 'disabled'}>Export CSV</button>
      <button class="button" type="button" data-action="assign-rooms" ${sessions.length ? '' : 'disabled'}>Assign rooms</button>
      <button class="button" type="button" data-action="restore">Restore sample</button>
    </div>
    <dl class="metrics-line metrics-line--compact">
      <div><dt>Room clashes</dt><dd>${analysis.conflicts.length}</dd></div>
      <div><dt>Over capacity</dt><dd>${analysis.overCapacity.length}</dd></div>
      <div><dt>Unassigned</dt><dd>${analysis.unassigned.length}</dd></div>
      <div><dt>Average fill</dt><dd>${average}</dd></div>
    </dl>
    ${notes}
    ${sessions.length
      ? `<section aria-label="Class timetable"><div class="class-list">${rows}</div></section>`
      : '<div class="empty-state"><h2>No timetable yet</h2><p class="copy">Import a PDF, DOCX, legacy DOC, or CSV timetable to get started.</p></div>'}
    ${changes}
    ${renderImportFields()}
  </div>`;
}

function makeFeedNote() {
  return `Simulated occupancy, adjusted by local check-ins. Not a verified live feed. Forecast seed: ${FEED_SEED}.`;
}

function renderLive() {
  return `<div class="page">
    ${pageHead('Campus', 'Facility availability and short-term forecasts')}
    <p class="copy">${esc(makeFeedNote())} Your check-ins are stored in this browser.</p>
    <div class="clock-controls">
      <fieldset class="clock-options">
        <legend>Time source</legend>
        <label><input type="radio" name="clock" value="live"> Device time</label>
        <label><input type="radio" name="clock" value="sim"> Choose a time</label>
      </fieldset>
      <label class="clock-slider" for="sim-slider"><span>Time</span><input id="sim-slider" type="range" min="480" max="1200" step="15"><output class="clock-output" id="sim-out" for="sim-slider"></output></label>
    </div>
    <div id="facility-list" class="facility-list" aria-live="polite"></div>
  </div>`;
}

function facilityRow(facility, time, active) {
  const current = liveOccupancy(facility, time, feed, active);
  const points = forecast(facility, time, feed, active);
  const peak = points.reduce((best, point) => point.pct > best.pct ? point : best, points[0]);
  const [label, tone] = LEVEL[current.level];
  return `<article class="facility-row" aria-labelledby="facility-${facility.id}">
    <div>
      <h2 class="facility-name" id="facility-${facility.id}">${esc(facility.name)}</h2>
      <p class="facility-note">${esc(facility.note)}</p>
      <p class="facility-level facility-level--${tone}">${label}</p>
    </div>
    <div class="facility-measure">
      <div class="occupancy-value"><span>${current.occupied} of ${facility.capacity} people</span><span>${current.pct}%</span></div>
      <div class="occupancy-track" role="meter" aria-label="${esc(facility.name)} occupancy" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${current.pct}" aria-valuetext="${current.occupied} of ${facility.capacity} people">
        <span style="width:${Math.min(100, current.pct)}%"></span>
      </div>
      <p class="facility-forecast">Forecast peak: ${peak.pct}% around ${formatTime(peak.minutes)}. ${active} local ${active === 1 ? 'check-in' : 'check-ins'} counted.</p>
    </div>
    <div class="facility-actions">
      <button class="button button-compact" type="button" data-action="checkin" data-id="${facility.id}">Check in</button>
      <button class="button button-compact" type="button" data-action="checkout" data-id="${facility.id}">Check out</button>
    </div>
  </article>`;
}

function updateLive() {
  const list = $('#facility-list');
  if (!list) return;
  const time = nowMinutes();
  document.querySelectorAll('input[name="clock"]').forEach((radio) => {
    radio.checked = radio.value === state.clock.mode;
  });
  const slider = $('#sim-slider');
  slider.value = state.clock.simMinutes;
  slider.disabled = state.clock.mode === 'live';
  $('#sim-out').textContent = `${formatTime(time)}${state.clock.mode === 'live' ? ' device time' : ''}`;
  list.innerHTML = FACILITIES.map((facility) =>
    facilityRow(facility, time, checkins.activeCount(facility.id, dayKey(), time)),
  ).join('');
}

function render(animatePage = false) {
  renderTabs();
  updateThemeButton();
  updateConnection();
  const main = $('#main');
  main.classList.remove('page-transition');
  if (state.tab === 'live') {
    if (!$('#facility-list')) main.innerHTML = renderLive();
    updateLive();
  } else {
    main.innerHTML = state.tab === 'campus' ? renderCampus() : renderMyDay();
  }
  renderActionDock();
  if (animatePage) {
    const token = ++transitionToken;
    document.body.classList.add('route-transition');
    void main.offsetWidth;
    main.classList.add('page-transition');
    setTimeout(() => {
      if (token !== transitionToken) return;
      main.classList.remove('page-transition');
      document.body.classList.remove('route-transition');
    }, 720);
  }
}

function goToTab(tab) {
  if (state.tab === tab) render();
  else location.hash = tab;
}

function setTabFromHash() {
  const hash = location.hash.slice(1);
  const previousTab = state.tab;
  state.tab = TABS.some(([id]) => id === hash) ? hash : 'myday';
  render(previousTab !== state.tab);
}

function finishIntro() {
  if (!document.body.classList.contains('intro-active')) return;
  clearTimeout(introTimer);
  document.body.classList.add('intro-exiting');
  try {
    sessionStorage.setItem('crp.intro-seen', '1');
  } catch (error) {
    console.error('Intro preference could not be saved.', error);
  }
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  setTimeout(() => {
    document.querySelectorAll('.site, main, .action-dock, .bottom-nav').forEach((element) => {
      element.inert = false;
    });
    document.body.classList.remove('intro-active', 'intro-exiting', 'intro-pending');
  }, reducedMotion ? 0 : 980);
}

function startIntro() {
  try {
    if (sessionStorage.getItem('crp.intro-seen') === '1') {
      document.body.classList.remove('intro-pending');
      return;
    }
  } catch (error) {
    console.error('Intro preference could not be read.', error);
  }
  document.querySelectorAll('.site, main, .action-dock, .bottom-nav').forEach((element) => {
    element.inert = true;
  });
  document.body.classList.add('intro-active');
  introTimer = setTimeout(finishIntro, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1480);
}

function exportCampus() {
  const header = ['code', 'title', 'start', 'end', 'headcount', 'room', 'type', 'flexible'];
  const rows = [
    header,
    ...sortByStart(state.campus.sessions).map((session) => [
      session.code,
      session.title,
      format24(session.start),
      format24(session.end),
      session.headcount,
      roomOf(session.roomId)?.name ?? session.roomName ?? '',
      session.type ?? 'lecture',
      session.flexible === false ? 'no' : 'yes',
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
  state.campus.changes = result.changes.map((change) => ({
    title: codeOf(change.id),
    from: roomOf(change.from)?.name ?? 'Unassigned',
    to: roomOf(change.to)?.name ?? 'Unassigned',
  }));
  state.campus.notes = [];
  if (result.unplaced.length) {
    const count = result.unplaced.length;
    state.campus.notes.push(`${count} ${count === 1 ? 'class has' : 'classes have'} no room assignment.`);
  }
  if (result.undersized.length) {
    const count = result.undersized.length;
    state.campus.notes.push(`${count} ${count === 1 ? 'class is' : 'classes are'} larger than any free room at that time.`);
  }
  if (result.unknownEnrollment.length) {
    const count = result.unknownEnrollment.length;
    state.campus.notes.push(`${count} ${count === 1 ? 'class has' : 'classes have'} unknown enrollment, so room capacity could not be checked. Add an enrollment count to assign a different room.`);
  }
  invalidate();
  const persisted = persistPlanner();
  toast(persisted ? `Rooms assigned. ${result.changes.length} class(es) moved.` : storageWarning);
  render();
}

function restoreCampus() {
  if (!window.confirm('Replace this timetable with the sample schedule? Your imported classes will be removed from this device.')) return;
  state.campus = { sessions: structuredClone(SESSIONS), changes: [], notes: [] };
  state.enrolled = new Set(DEFAULT_ENROLLMENT);
  state.scheduleSource = 'sample';
  invalidate();
  const persisted = persistPlanner();
  toast(persisted ? 'Sample timetable restored.' : storageWarning);
  render();
}

function normalizeImport() {
  const errors = [];
  const sessions = state.import.sessions.map((session, index) => {
    const label = `Class ${index + 1}`;
    const code = String(session.code ?? '').trim();
    const title = String(session.title ?? '').trim();
    let start;
    let end;
    let headcount;
    let type = String(session.type ?? 'lecture').toLowerCase();
    let roomName = String(session.roomName ?? '').trim();

    try {
      start = typeof session.start === 'number' ? session.start : parseTime(session.start);
      end = typeof session.end === 'number' ? session.end : parseTime(session.end);
      if (end <= start) throw new Error('end time must be after start time');
    } catch (error) {
      errors.push(`${label}: ${error.message}.`);
    }
    if (!code) errors.push(`${label}: add a course code.`);
    if (!title) errors.push(`${label}: add a class title.`);
    const rawCount = session.headcount;
    headcount = rawCount === null || rawCount === undefined || rawCount === '' ? null : Number(rawCount);
    if (headcount !== null && (!Number.isInteger(headcount) || headcount < 0)) {
      errors.push(`${label}: enrollment must be a whole number or blank.`);
    }
    if (!['lecture', 'lab'].includes(type)) {
      errors.push(`${label}: choose Lecture or Lab.`);
      type = 'lecture';
    }
    const room = ROOMS.find((candidate) => candidate.name.toLowerCase() === roomName.toLowerCase());
    if (room) roomName = room.name;

    return {
      id: String(session.id || `import-${index + 1}`),
      code,
      title,
      start,
      end,
      headcount,
      roomId: room?.id ?? null,
      roomName,
      type,
      flexible: session.flexible !== false,
    };
  });

  return { sessions, errors };
}

function saveImportedSchedule(event) {
  event.preventDefault();
  if (!state.import?.sessions?.length) return;
  const { sessions, errors } = normalizeImport();
  if (errors.length) {
    state.import.validationErrors = errors;
    render();
    return;
  }
  state.campus = { sessions, changes: [], notes: [...(state.import.warnings ?? [])] };
  state.enrolled = new Set(sessions.map((session) => session.id));
  state.scheduleSource = 'imported';
  invalidate();
  const persisted = persistPlanner();
  state.import.worker?.terminate();
  state.import = null;
  toast(persisted ? `Timetable saved on this device. ${sessions.length} classes are selected for Today.` : storageWarning);
  goToTab('myday');
}

function analyzeExtractedText() {
  const input = $('#extracted-text');
  if (!input || !state.import) return;
  const parsed = sessionsFromText(input.value, ROOMS);
  state.import.text = input.value;
  state.import.sessions = parsed.sessions;
  state.import.errors = parsed.errors;
  state.import.warnings = parsed.warnings;
  state.import.validationErrors = [];
  render();
}

function finishDocumentImport(data) {
  const parsed = sessionsFromText(data.text, ROOMS);
  state.import.status = 'ready';
  state.import.text = data.text;
  state.import.sessions = parsed.sessions;
  state.import.errors = [...(data.errors ?? []), ...parsed.errors];
  state.import.warnings = [...(data.warnings ?? []), ...parsed.warnings];
  state.import.validationErrors = [];
  state.import.worker = null;
  render();
}

async function importScheduleFile(file) {
  if (!file) return;
  const extension = file.name.split('.').pop()?.toLowerCase();
  state.import = { fileName: file.name, status: 'reading', message: 'Reading this file on your device' };
  goToTab('campus');

  if (extension === 'csv') {
    try {
      const result = sessionsFromCsv(await file.text(), ROOMS);
      state.import.status = 'ready';
      state.import.sessions = result.sessions;
      state.import.errors = result.errors;
      state.import.warnings = result.warnings;
      state.import.validationErrors = [];
      render();
    } catch (error) {
      state.import.status = 'error';
      state.import.message = `The CSV file could not be read: ${error.message}`;
      render();
    }
    return;
  }

  if (!['pdf', 'doc', 'docx'].includes(extension)) {
    state.import.status = 'error';
    state.import.message = 'Choose a PDF, DOCX, legacy DOC, or CSV timetable.';
    render();
    return;
  }

  try {
    const worker = new Worker(new URL('./workers/document.worker.js', import.meta.url), { type: 'module' });
    state.import.worker = worker;
    worker.addEventListener('message', (event) => {
      if (!state.import) return;
      const message = event.data;
      if (message.type === 'progress') {
        state.import.message = message.message;
        const progress = $('#import-progress');
        if (progress) progress.textContent = message.message;
      } else if (message.type === 'complete') {
        worker.terminate();
        finishDocumentImport(message);
      } else if (message.type === 'error') {
        worker.terminate();
        state.import.status = 'error';
        state.import.message = message.message;
        state.import.worker = null;
        render();
      }
    });
    worker.addEventListener('error', (event) => {
      worker.terminate();
      if (!state.import) return;
      state.import.status = 'error';
      state.import.message = `The local document reader stopped: ${event.message || 'unknown worker error'}`;
      state.import.worker = null;
      render();
    });
    worker.postMessage({ file });
  } catch (error) {
    state.import.status = 'error';
    state.import.message = `The local document reader could not start: ${error.message}`;
    render();
  }
}

function cancelImport() {
  state.import?.worker?.terminate();
  state.import = null;
  render();
}

function setReminders() {
  const analysis = analyzeDay(myView());
  const recommendations = recommendResets(analysis.gaps, FACILITIES, pctAt);
  state.reminders = reminderPlan(recommendations, nowMinutes());
  clearTimers();

  const permissionRequest = 'Notification' in window && Notification.permission === 'default'
    ? Notification.requestPermission()
    : Promise.resolve('denied');
  permissionRequest.then((permission) => {
    const upcoming = state.reminders.filter((reminder) => reminder.delayMinutes >= 0);
    if (state.clock.mode === 'sim') {
      toast('Reminders are listed below. They only fire with device time.');
    } else if (!upcoming.length) {
      toast('There are no upcoming reset windows to remind you about.');
    } else if (permission === 'granted') {
      upcoming.forEach((reminder) => {
        state.timers.push(setTimeout(() => {
          new Notification('Campus Reset', { body: reminder.message });
        }, reminder.delayMinutes * 60000));
      });
      toast(`${upcoming.length} reminder(s) set while this page stays open.`);
    } else {
      toast('Reminders are listed below. Allow notifications in browser settings for on-screen alerts.');
    }
    render();
  }).catch((error) => {
    console.error('Notification permission could not be requested.', error);
    toast('Reminders are listed below, but browser permission could not be requested.');
    render();
  });
}

function updateImportedField(target) {
  const index = Number(target.dataset.index);
  const field = target.dataset.importField;
  const session = state.import?.sessions?.[index];
  if (!session || !field) return;
  if (field === 'flexible') session.flexible = target.checked;
  else if (field === 'headcount') session.headcount = target.value;
  else if (field === 'start' || field === 'end') {
    try {
      session[field] = parseTime(target.value);
    } catch {
      session[field] = target.value;
    }
  } else {
    session[field] = target.value;
  }
  state.import.validationErrors = [];
}

function updateEnrollment(target) {
  if (target.checked) state.enrolled.add(target.dataset.enroll);
  else state.enrolled.delete(target.dataset.enroll);
  invalidate();
  if (!persistPlanner()) toast(storageWarning);
  render();
}

document.addEventListener('click', (event) => {
  const target = event.target instanceof Element ? event.target.closest('[data-action]') : null;
  if (!target) return;
  const id = target.dataset.id;
  switch (target.dataset.action) {
    case 'theme':
      toggleTheme();
      return;
    case 'import':
      $('#schedule-file').click();
      return;
    case 'export':
      exportCampus();
      return;
    case 'assign-rooms':
      assignCampusRooms();
      return;
    case 'restore':
      restoreCampus();
      return;
    case 'optimize-day':
      invalidate();
      state.planApplied = true;
      currentPlan();
      toast('Day optimized. Review the suggested changes.');
      render();
      return;
    case 'revert':
      state.planApplied = false;
      state.reminders = [];
      clearTimers();
      render();
      return;
    case 'reminders':
      setReminders();
      return;
    case 'checkin':
      checkins.checkIn(id, dayKey(), nowMinutes());
      toast(`Checked in to ${facilityOf(id).name}.`);
      updateLive();
      return;
    case 'checkout': {
      const checkedOut = checkins.checkOut(id, dayKey(), nowMinutes());
      toast(checkedOut ? 'Checked out.' : 'Nobody is checked in there right now.');
      updateLive();
      return;
    }
    case 'cancel-import':
      cancelImport();
      return;
    case 'analyze-text':
      analyzeExtractedText();
      return;
    default:
      return;
  }
});

document.addEventListener('submit', (event) => {
  if (event.target.id === 'import-review-form') saveImportedSchedule(event);
});

document.addEventListener('change', (event) => {
  const target = event.target;
  if (target.matches('[data-enroll]')) updateEnrollment(target);
  else if (target.id === 'schedule-file') {
    const file = target.files?.[0];
    target.value = '';
    void importScheduleFile(file);
  } else if (target.name === 'clock') {
    state.clock.mode = target.value;
    updateLive();
  } else if (target.matches('[data-import-field]')) {
    updateImportedField(target);
  }
});

document.addEventListener('input', (event) => {
  const target = event.target;
  if (target.id === 'sim-slider') {
    state.clock.simMinutes = Number(target.value);
    updateLive();
  } else if (target.matches('[data-import-field]')) {
    updateImportedField(target);
  } else if (target.id === 'extracted-text' && state.import) {
    state.import.text = target.value;
  }
});

document.addEventListener('focusin', (event) => {
  if (event.target.matches('input:not([type="radio"]):not([type="checkbox"]), select, textarea')) {
    document.body.classList.add('form-focused');
  }
});
document.addEventListener('focusout', () => {
  setTimeout(() => {
    if (!document.activeElement?.matches('input:not([type="radio"]):not([type="checkbox"]), select, textarea')) {
      document.body.classList.remove('form-focused');
    }
  }, 0);
});

window.addEventListener('hashchange', setTabFromHash);
document.addEventListener('click', (event) => {
  if (event.target.closest('[data-action="skip-intro"]')) finishIntro();
});

try {
  const savedTheme = storage?.getItem(KEYS.theme);
  if (savedTheme === 'light' || savedTheme === 'dark') document.documentElement.dataset.theme = savedTheme;
} catch (error) {
  console.error('Theme preference could not be read.', error);
}

setTabFromHash();
startIntro();
updateConnection();
void setupOfflineSupport();
setInterval(() => {
  if (state.tab === 'live') updateLive();
}, 30000);

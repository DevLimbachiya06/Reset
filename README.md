# Campus Reset Planner

A scheduling and optimisation tool for students with back-to-back classes, plus a campus companion dashboard that shows live availability and a two-hour forecast for campus facilities.

It came out of the "How might we help students with back-to-back classes find time to rest, eat and reset?" brainstorm. The features below map to the board.

## Run it

Requires Node.js 18 or newer. There are no dependencies to install.

```bash
npm start          # http://localhost:3000  (set PORT to change it)
npm test           # 29 unit tests
```

Open the app in a browser. Open it as a page, not as a file, because the browser needs the server to load the ES modules.

## Deploy to Cloudflare Pages

The app is fully static. No build step or server runtime is required.

In Cloudflare Dashboard:

1. Open **Workers & Pages** > **Create** > **Pages** > **Import a repository**.
2. Select `DevLimbachiya06/Reset`.
3. Use these settings:
   - Production branch: `main`
   - Build command: leave blank
   - Build output directory: `public`
   - Root directory: `/`
4. Save and deploy.

Cloudflare will assign a `*.pages.dev` URL. A custom domain can be attached from the project's **Custom domains** page after the first deployment.

## What it does

| Board idea | Where it lives |
|---|---|
| Better timetable planning | **Campus timetable** shows room clashes, over-capacity classes and room-type mismatches. **Assign rooms** fixes them. |
| Longer breaks between classes | **My day** shows every gap, marks back-to-back classes and fatigue risk (three or more in a row). **Optimise my day** moves flexible classes later to make a 15-minute break, only where the rest of the day and a room still work. |
| Food, nap pods, short breaks | **Reset windows** recommend the least busy suitable spot for each gap. Short gaps get rest spaces. Meal-length gaps may get food. |
| Reminders and notifications | **Set reminders** schedules a notification five minutes before each break. |
| Smart schedule app and class timing coordination | Timetable import and export as CSV, and the day optimiser. Classes marked fixed never move. |
| Live campus availability | **Live campus** shows each facility's occupancy, colour-coded by level. |
| Smart check-ins | Check in and out of a facility. Check-ins add to the reading and expire after 90 minutes if not closed. |
| Forecasting | Each facility has a two-hour forecast. It starts at what is observed now and drifts back to the typical curve. |
| Simulated campus feeds | A seeded simulated feed stands in for sensors. It is deterministic, so the same time always gives the same reading. |

Not built: the board's "mental health support" idea. This tool is about scheduling and facility availability, and it does not provide health advice.

## How the logic works

**Time** is stored as minutes since midnight. Intervals are half-open, so a class ending at 10:00 and one starting at 10:00 do not overlap.

**Gap classes** for the gap between two classes:

| Gap | Kind |
|---|---|
| Below 15 min | back-to-back |
| 15 to 44 min | reset window |
| 45 min or more | meal window |
| Negative (overlap) | clash |

**Campus room assignment** is greedy by start time. Each class keeps its current room if that room still fits. Otherwise it takes the smallest free room of the right type that fits. Classes that cannot be placed are reported, not hidden. The method is fast and explainable, but it is not guaranteed to find the best possible assignment for every timetable.

**Day optimiser.** Walks the student's classes in order. Where a gap is under 15 minutes, it tries to move a flexible class later, up to 15 minutes. A move is accepted only if:

1. the movement is within the limit,
2. the rest of the day can still be placed within its own limits (checked by simulating the cascade),
3. the class has a free room of the right type at the new time, and
4. the class ends before the end-of-day cut-off.

Any class that cannot be moved is listed with the reason.

**Forecast.** Expected occupancy is a base level plus Gaussian peaks for each facility type (food peaks at lunch and dinner, the library peaks late morning and mid-afternoon, and so on). The gap between what is observed now and what is expected is carried forward and fades with a 45-minute time constant.

## Data

Sample rooms, facilities, a timetable and a default enrolment are in `public/js/core/data.js`. The sample timetable includes deliberate problems so you can see the tools work: a room clash, an over-capacity class, a lab in a lecture room, and a fixed class.

**CSV import** needs these columns, in any order: `code,title,start,end,headcount,room,type`. Optional: `flexible` (`yes` or `no`, default `yes`). Times are `HH:MM` or `h:MM AM/PM`. `type` is `lecture` or `lab`. Room names are matched case-insensitively. Bad rows are skipped and reported with their line number.

Exports neutralise spreadsheet formulas, so a value starting with `=`, `+`, `-` or `@` cannot run when the file is opened.

## Connecting a real feed

The app reads occupancy through one method:

```js
feed.read(facilityId, minutesSinceMidnight) // -> { occupied, capacity }
```

Replace `createSimulatedFeed(...)` in `public/js/app.js` with an adapter that implements the same method, for example one that calls your gate-sensor or check-in API. The forecast and live views do not need to change.

## Project layout

```
server.js                    zero-dependency static server with a CSP header
public/
  index.html                 shell: tabs, main region, hidden CSV input, toast
  styles.css                 neutral tokens in light and dark, responsive layout
  js/app.js                  UI: the three tabs, events, rendering
  js/core/
    time.js                  parsing, formatting, interval overlap
    csv.js                   RFC 4180 parser, safe export, session import
    scheduler.js             gap analysis, campus analysis, room assignment, day optimiser
    forecast.js              simulated feed, live occupancy, forecast
    checkins.js              check-in log with expiry and persistence
    reset.js                 reset recommendations and reminder timing
    data.js                  sample data
tests/                       node:test suites for each core module
```

The core modules have no DOM dependency, so they run and test in Node unchanged.

## Privacy and data

Check-ins, enrolment and theme are stored in the browser's `localStorage`. Nothing is sent to a server. Timetables imported from CSV live in memory and are lost on reload, so export them if you want to keep them.

## Limits

- Forecasts come from a simulated feed. Their accuracy is not validated against real campus data.
- Reminders fire only while the page is open, and only in live-clock mode.
- Room assignment is a heuristic, as described above.
- The optimiser moves flexible classes forward only. It never moves a class earlier.
- Check-in counts are self-reported and are not verified.
- The app does not account for walking time between rooms and facilities.

## Next steps

1. Connect a real occupancy source behind the feed interface.
2. Add a server-side store for timetables, so each student's plan survives reloads and can be shared.
3. Validate the forecast against a few weeks of real readings and tune the curve per facility.
4. Add walking time between buildings to the reset recommendations.
5. Add an optional service worker so the app works offline.

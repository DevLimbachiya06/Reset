# Campus Reset Planner

A phone-first planner for class schedules, useful breaks, and campus facilities. Timetables and check-ins stay in the browser; the app has no account backend or cross-device sync.

## Run locally

Requires Node.js 22.13 or newer.

```bash
npm install
npm start          # http://127.0.0.1:3000
npm test           # node:test suites
npm run build      # production files in dist/
npm run preview    # serve the production build at http://127.0.0.1:3000
```

Open the app through the local server, not as a `file://` page. The start and build scripts prepare local Tesseract OCR assets under the ignored `public/static/ocr/` directory.

## Deploy to Cloudflare Pages

In the Cloudflare dashboard, create a Pages project from `DevLimbachiya06/Reset` and configure:

| Setting | Value |
|---|---|
| Production branch | `main` |
| Root directory | `/` |
| Build command | `npm run build` |
| Build output directory | `dist` |
| Environment variable | `NODE_VERSION=22.13.0` |

Deploy after the first build completes. Cloudflare serves the static app, manifest, offline worker, and locally bundled parsing/OCR assets. No application server or environment secrets are required.

## Main screens

- **Today** shows the next class, the student's selected classes, break windows, optional reminders, and an optimizer for flexible classes.
- **Timetable** checks room conflicts, capacity, and room type. It supports CSV export and import from CSV, PDF, DOCX, and legacy DOC.
- **Campus** shows facility occupancy and a two-hour forecast from a deterministic simulated feed. Check-ins are self-reported and stored locally; this is not a verified live sensor feed.

The sample timetable contains deliberate room and schedule problems so the analysis and optimizer can be explored without importing a file.

## Import and privacy

PDF, DOCX, and legacy DOC files are parsed in a same-origin browser worker. Scanned PDF pages and embedded document images can be read with the bundled English OCR model. Parsing and OCR are performed on the device; timetable files are not uploaded.

The import screen shows detected classes, errors, and extraction warnings. Review and edit the rows before choosing **Save timetable on this device**; that action replaces the current timetable. An unknown enrollment count remains unknown, and an unrecognized room is not matched to a guessed room.

The service worker precaches the production app shell and local OCR assets. After the first complete visit and cache installation, the planner can open without a network connection. The app displays whether offline installation is ready. Timetables, class selections, theme preference, and check-ins use this browser's local storage. Clearing site data or using another browser removes or separates that data.

CSV files use the columns `code,title,start,end,headcount,room,type`; the `flexible` column is optional. The `headcount` column may be blank when the value is unknown. Times accept `HH:MM` or `h:MM AM/PM`; types are `lecture` and `lab`. Bad rows are reported with their line number. Exported CSV cells are neutralized against spreadsheet formula execution.

## Behavior and limits

- Schedule times are stored as minutes since midnight. Adjacent classes that meet at the same time do not overlap.
- Gaps under 15 minutes are short breaks; 15–44 minutes are reset windows; gaps of 45 minutes or more are meal windows.
- Room assignment uses a greedy, explainable heuristic. A class with unknown enrollment keeps a valid existing room, but is not assigned to a different room based on a guessed capacity.
- The optimizer moves flexible classes later by at most 15 minutes. It does not move fixed classes, and reports when a safe room fit cannot be checked.
- Facility values are simulated, and check-in counts are self-reported. Forecast accuracy is not validated against campus sensors.
- Reminders fire only while the page remains open and device time is selected.
- The app provides scheduling and facility information, not health advice.

## Project layout

```text
public/
  index.html
  styles.css
  js/app.js
  js/core/                 time, CSV, timetable, scheduling, forecast, check-ins
  js/workers/              local document parsing and OCR
  static/                  manifest, icon, Cloudflare headers, generated OCR assets
scripts/                   local OCR asset preparation
tests/                     node:test suites for core logic
vite.config.js             production build and offline worker
```

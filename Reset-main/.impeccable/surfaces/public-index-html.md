---
version: 1
slug: "public-index-html"
primary_target: "public/index.html"
related_targets: []
---

# Surface brief

## Scope and visitor mode
Replace the whole Campus Reset Planner app surface as a phone-first, installable web app. Mode: Operate. Preserve the existing timetable analysis, enrollment, optimization, reset recommendations, facility check-ins, simulated occupancy, reminders, CSV import/export, and theme preference.

## Audience and task
Students plan the next campus day on a phone, often with weak or no connectivity. They need the next class, usable breaks, and campus facilities in one-handed reach. They may import a timetable from CSV, PDF, DOCX, or legacy DOC. Extraction and English OCR stay on-device; the student reviews and edits detected rows before replacing the current timetable. Keep the simulated facility feed clearly labeled.

## Direction contract
### THESIS
A campus day should read like a familiar student planner: show the next class, make open time obvious, then list the rest of the day in order.

### OWN-WORLD
Use a light blue-gray ground (#F2F5F8), navy ink (#142B40), quiet neutral dividers (#CCD6DF), and cobalt (#245DD8) for primary actions and break emphasis. Use a familiar sans-serif throughout and avoid decorative grids, stacked cards, and oversized display type.

### STORY
Show the next class as a calm summary, followed by a clear gap callout and the remaining classes. Keep earlier classes accessible without duplicating the focus class. Students can choose classes, optimize flexible sessions, inspect facilities, or import a timetable without leaving the main navigation. File processing is local and never silently replaces the current plan.

### FIRST VIEWPORT
At 390×844, place a compact Campus Reset header and honest offline state above the “Make room between classes” title. Show the next class with time and room between quiet dividers, then a short cobalt rule and break duration when a suitable gap follows. Continue with aligned time/course rows and a safe-area-aware bottom bar with Today, Timetable, and Campus.

### FORM
Student Day Planner, selected by the user from `.impeccable/mocks/decision/student-day-planner.html`. Its quiet, familiar planner structure is the composition to build from; preserve standard controls and the existing three-destination navigation.

### FINISH
unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Unresolved decisions
Timetable document layouts vary. Use conservative extraction, show an editable preview, explain unrecognized rows, and require confirmation before saving. English is the bundled OCR language; do not imply multilingual OCR.

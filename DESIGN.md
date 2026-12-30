# Campus Reset design system

## Direction

**Student Day Planner** makes the next class and the time between classes easy to scan. It uses familiar planner patterns: a direct page title, a quiet next-class summary, a clear break callout, and a simple schedule list. The visual treatment stays light and calm without hiding the app's planning and campus tools.

## Color

| Token | Light | Dark | Use |
|---|---|---|---|
| Canvas | `#F2F5F8` | `#111922` | Main ground |
| Surface | `#FFFFFF` | `#18232E` | Header, controls, navigation |
| Ink | `#142B40` | `#EDF3F8` | Primary text |
| Muted | `#5D7180` | `#B4C3CE` | Metadata and supporting text |
| Rule | `#CCD6DF` | `#435361` | Schedule and section dividers |
| Cobalt | `#245DD8` | `#82AAFF` | Primary actions, links, and open-break rule |
| Success | `#17643B` | `#8CD8A8` | Available and resolved states |
| Warning | `#805000` | `#FFD17A` | Incomplete or cautionary states |
| Danger | `#A52924` | `#FF9A91` | Conflicts and errors |

The light theme is the reference presentation; theme preference still follows the device until a student chooses a preference. Semantic colors identify status and never act as its only signal.

## Type and layout

- **Interface:** Avenir Next with Segoe UI and sans-serif fallbacks; use one familiar family across headings, controls, and schedule data.
- **Numerals:** tabular figures for times, enrollment counts, and occupancy values.
- **Scale:** 11–12px metadata, 13–14px supporting copy, 16px controls/body, 18px section headings, and a 29px mobile page title.
- **Layout:** 4px/8px spacing increments. Mobile content uses 16–20px side insets and an aligned time/course schedule.
- **Rules:** 1px neutral dividers organize class and facility rows. The next-class summary uses open space and top/bottom rules rather than a colored card.
- **Breaks:** an open cobalt rule leads into a concise duration and purpose, such as “60 min open for a meal.”
- **Corners:** 4px for controls; avoid decorative rounded-card systems.
- **Safe areas:** viewport-fit shell and `env(safe-area-inset-*)` padding for the header, content, and bottom navigation.

## Navigation and actions

Today, Timetable, and Campus are the three primary destinations. On narrow screens, a safe-area-aware bottom bar keeps each destination at least 48px high. Today optimization and timetable import remain reachable in a bottom action dock; the dock and navigation hide while a text field is focused. Wider screens use top navigation and in-flow primary actions.

Buttons, links, inputs, selects, and navigation controls have a minimum 48px target. Focus uses a visible cobalt outline. The next class appears once as the focus summary; later classes follow it in the schedule, while earlier classes remain available in a disclosure.

## Motion and state

Use motion only for control feedback and meaningful state transitions. `prefers-reduced-motion` removes authored movement.

Import has reading, error, empty, warning, editable-review, and save states. The student confirms before the current timetable is replaced. Empty schedule and no-class states each provide a clear next action. Storage errors explain that the current visit may not persist and offer CSV export as recovery. Offline readiness is reported explicitly; facility readings remain labeled as simulated.

## Local-first behavior

The service worker precaches the built app and OCR runtime/model. PDF, DOCX, legacy DOC, and CSV processing happens in the browser; OCR uses the bundled English model. Timetable records, class selections, theme preference, and check-ins remain in browser storage. Unknown enrollment stays unknown, and capacity-sensitive operations do not invent a value.

# Campus Reset design system

## Direction

Campus Reset is a **quietly futuristic campus cockpit**: atmospheric, precise, and built to make the shape of a student's day easy to scan. A dark botanical canvas, acid-lime signal color, subtle coordinate grid, glass-like navigation, and confident type give the planner a distinct identity without obscuring schedules or status. Two translucent student-pass motifs hover quietly behind the page content.

The opening sequence frames the app as a live workspace: a miniature planner window arrives, expands toward the viewer, and reveals the app. It plays once per browser tab session and can be skipped. Page changes use a short full-content perspective transition; ordinary edits and live facility refreshes do not.

## Color and type

| Token | Light | Dark | Use |
|---|---|---|---|
| Canvas | `#EDF2EB` | `#091311` | Atmospheric page ground |
| Surface | `#F7FAF4` | `#101D19` | Header, panels, controls |
| Ink | `#13231F` | `#EDF5E9` | Primary text |
| Muted | `#61716A` | `#9AAEA1` | Supporting text and metadata |
| Rule | `#CBD6CC` | `#293D34` | Dividers and outlines |
| Signal lime | `#B9ED50` | `#C1F35B` | Primary actions, active state, schedule time |
| Success | `#28714D` | `#8DE0AD` | Available and resolved states |
| Warning | `#92610C` | `#F3C76C` | Incomplete or cautionary states |
| Danger | `#B3433E` | `#FF958D` | Conflicts and errors |

Archivo Variable is used for the interface. Tabular numerals remain enabled for times, enrollment counts, and occupancy values. Semantic status colors never act as their only signal.

## Layout and components

- A responsive, centered workspace pairs a translucent sticky header with generous content spacing and a safe-area-aware mobile navigation dock.
- The next/current class is the primary focus panel; time, room, and course details remain clear in both themes.
- Timelines and facility rows use strong alignment and fine dividers, while related sections use restrained rounded surfaces.
- Lime is reserved for active navigation, important times, and primary actions. Ambient grid and glow effects stay low-contrast behind content.
- Touch and focus targets stay at least 44–48px. Visible focus outlines, semantic status text, and the skip-to-content link are preserved.

## Motion and state

The intro window zooms into the planner and gives way to the live app. Today, Timetable, and Campus transitions move the whole content surface with a brief depth-and-focus effect. Motion is skipped or reduced when `prefers-reduced-motion` is enabled. Skip intro remains available during the sequence.

Import has reading, error, empty, warning, editable-review, and save states. The student confirms before the current timetable is replaced. Empty schedule and no-class states each provide a clear next action. Storage errors explain that the current visit may not persist and offer CSV export as recovery. Offline readiness is reported explicitly; facility readings remain labeled as simulated.

## Local-first behavior

The service worker precaches the built app and OCR runtime/model. PDF, DOCX, legacy DOC, and CSV processing happens in the browser; OCR uses the bundled English model. Timetable records, class selections, theme preference, and check-ins remain in browser storage. Unknown enrollment stays unknown, and capacity-sensitive operations do not invent a value.

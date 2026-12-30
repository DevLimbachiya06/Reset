# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Students planning their campus day, especially when they have closely spaced classes and need to find time to rest, eat, or use campus facilities.

## Product Purpose

Campus Reset Planner helps students identify timetable conflicts, plan usable breaks, and check campus facility availability.

## Positioning

It combines timetable analysis and break planning with facility availability in one student-facing tool. Campus occupancy currently comes from a deterministic simulated feed.

## Operating Context

Students use the app around their campus schedule on phones and may have unreliable connectivity. They can provide a timetable by entering or importing it, select the classes they attend, and use the planner and facility views on the same device.

## Capabilities and Constraints

- The existing app analyzes class clashes, room capacity and type, break windows, and facility occupancy and forecasts.
- Users can import and export timetables as CSV and manage enrollment and check-ins in the browser.
- Add on-device timetable extraction from PDF, DOCX, and legacy DOC files, including offline OCR where the document contains scanned content.
- Document processing must use free, local software and must not upload timetable documents or personal data to a service.
- Personal timetable and check-in data stay on the user's device; cross-device account sync is not part of this product.
- The project is a dependency-light JavaScript web app with a static `public` directory, a small Node.js development server, and Cloudflare Pages hosting. No application backend is currently present.
- Facility readings are simulated, not connected to validated campus sensors.

## Brand Commitments

- Product name: Campus Reset Planner.
- The interface is for students and should use clear, direct language.

## Evidence on Hand

- Existing implementation and core-module tests are in this repository.
- Sample timetable, rooms, and facilities are defined in `public/js/core/data.js`.
- The sample occupancy feed is simulated; no verified live campus feed, customer evidence, or testimonials are available.

## Product Principles

- Keep timetable documents and personal schedule data on the user's device.
- Make schedule conflicts and recommendations understandable and actionable.
- Continue to work when connectivity is unavailable.
- Preserve user control over imported schedules and check-ins.

## Accessibility & Inclusion

- Mobile touch targets must be at least 44 CSS pixels.
- Body text and controls should meet WCAG AA contrast requirements.
- Support keyboard operation, visible focus, and reduced-motion preferences.

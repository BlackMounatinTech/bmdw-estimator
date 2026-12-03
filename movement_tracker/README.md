# Mickey’s Movement on Render

Mounted at `/movement/` on the existing BMDW Render service. Uses the same Gunicorn process as Notes, but a separate Flask app, cookie and SQLite database. No new service or disk allocation is needed.

- Access: public read/write without a password, explicitly requested by Michael on December 3, 2026. Anyone with the link can access the tracker. The persistent disk remains required.
- Records: `${BMDW_DATA_DIR}/mickeys-movement/movement.sqlite3`, on the existing `/var/data` disk.
- Session: persistent random signing secret stored in the database; secure HTTP-only cookie scoped to `/movement`; CSRF required on writes. This session is for write-request integrity, not authentication.
- API: relative `api/state` returns the state, optimistic revision and CSRF token. PUT validates state and rejects stale revisions. No app records are stored in browser local storage.
- Phone: Safari → Share → Add to Home Screen. Manifest, 180px Apple icon, 192px/512px icons and standalone presentation are included. Requires internet for loading/saving; no service worker caches personal records.
- Health: `/movement/healthz` returns only status and the release identifier.

Frontend source is in `frontend/`; compiled assets are committed under `static/` so the existing Python-only Render build is unchanged. To rebuild: `cd frontend && npm ci && npm run build`. The original app’s nutrition and workout domain logic is retained. Dictation uses browser speech recognition where available or the phone keyboard microphone; this is not a live AI nutrition database.

Validation: isolated public access, CSRF, state validation, revision conflict, URL mounting and app-restart persistence tests; existing Notes regression tests; production frontend build. Test records use separate temporary storage.

## Daily capture and simple workouts (December 3, 2026)

Daily updates sit immediately below the totals, beside the end-of-day water/knee/energy/sleep check-in. Typed or dictated drafts and saved journal entries belong to each calendar date. A reviewable walking-minute suggestion can be added when saving an update; food requires the existing explicit calorie review and is not automatically counted. Existing records load with empty journal/draft defaults. Continuous speech events append only new final fragments; actual microphone support depends on the device.

Strength days now use 3–4 movements and visible trial starting loads, with a dated upper/lower split. ACSM’s 2026 guidance is linked in the Plan guide. Bodyweight alone does not determine lifting capacity; effort, technique and knee response govern progression.

Domain checks: bundle `frontend/checks.ts` with the installed esbuild using `--bundle --platform=node --format=esm` and run the output with Node. Covers walking sums, future-walk/driving exclusions, food extraction, legacy defaults and all 30 simple sessions. Python round-trip tests cover journal, drafts, walking and check-in fields. Local browser checks cover top placement, saved updates and drafts, date separation, reviewed food, walking totals, check-ins, visible weights and mobile width. Dictation event handling was checked with a simulated recognizer; real hardware remains a device check.

## Adjusted days

A date can retain a `completedTraining` report (text preserves unknown sets/reps) and a `planOverride` containing the remaining meals and recovery session. All are part of the validated, revision-protected state, with no report values baked into the shipped source. Old days and the base 30-day schedule remain compatible. Adjusted days show the completed session, remaining meals and a projected total including already logged intake.

## Grocery constraint

Michael clarified on December 3, 2026: planned meals must use only his listed groceries. He does not currently have Greek yogurt. The base 30-day meal plan therefore excludes yogurt, oats, apples, bananas and mixed vegetables. It uses the listed eggs, meats, sardines, milk, bread, rice, potatoes, pasta, peas, bok choy, frozen blueberries, spreads, cheese, pantry ramen/KD/soup, and olive oil. The broader food-estimation dictionary can still recognize outside foods for logging; those are not required groceries. Shopping is optional restocking/supplies, not a requirement to buy new foods. KD can use his milk without butter.

## Simple Today and dated history

Today is now a compact checklist with four small totals, quick Update/Food/Check-in buttons, one next task, remaining short rows and a collapsed Done section. Meal, exercise, mobility and check-in details open on demand. Completing a meal retains its intake snapshot and a completion time; task details and updates persist in the selected date’s Log. No previously recorded data was deleted.

Calendar is a real month grid, including dates before the plan started, with saved-entry markers and links into the dated Log. The full future 30-day plan remains behind an expandable section. Log contains training reports, consumed food, updates, check-ins, plan-adjustment notes and completion times. Legacy completions retain an unknown-time label.

Verified in isolated browser storage: marking a meal advances the next task and records it in Log, updates/check-ins open only on demand, saved entries survive reload, Calendar opens December 1 as an empty historical date and December 3 with its record, and the phone layout has no horizontal overflow.

## Time-aware next instruction and Workout dropdown

The Today instruction uses the live Vancouver clock, selected date, consumed meals, recorded workout, walking minutes and knee check-in. It refreshes every 30 seconds and on focus, and advances the currently viewed live day at midnight. Completed training does not trigger another lifting session. Meals use the current time window rather than requiring old unlogged meals to be eaten again. Optional snacks do not block later walking indefinitely. Short walking suggestions use the remaining daily minutes, cap one suggested walk at ten minutes, and are suppressed for the knee-flare setting or elevated knee discomfort. This is plan guidance, not a diagnosis or a live coaching service.

A collapsed Workout section shows the reported completed movements, or each planned lift’s set progress, reps and trial/recorded load. Full exercise details remain available on demand. Selecting Today in navigation returns to the actual live day after browsing history.

Domain checks cover meal-to-recovery transitions, short remaining walks, no extra walk after the goal, knee limits, evening routines and historical/future dates. Browser clock tests verified that completing the meal yields recovery until the next meal, a 12:30 time transition changes the prompt without reloading, and a knee check-in changes it to recovery. Simulated test records remained in isolated preview storage.

## Food dropdown

Today now has a collapsed Food section alongside Workout. It lists only checked planned-meal snapshots and actual food logs, with calories beside each entry and a day total. Meal replacements suppress the original planned meal so they count once. The intake total and dropdown share the same `eatenItems` helper. Add food and full-log editing remain available on demand. Domain checks cover empty dates, retained portion snapshots and replacements; isolated browser checks verified the seven-entry current record, matching totals and date separation at phone width.

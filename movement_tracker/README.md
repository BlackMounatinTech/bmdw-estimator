# Mickey’s Movement on Render

Mounted at `/movement/` on the existing BMDW Render service. Uses the same Gunicorn process as Notes, but a separate Flask app, cookie and SQLite database. No new service or disk allocation is needed.

- Password: `MOVEMENT_PASSWORD` if explicitly configured; otherwise the existing `BMDW_APP_PASSWORD`. Never commit credentials. Production fails closed when the password or persistent disk is missing.
- Records: `${BMDW_DATA_DIR}/mickeys-movement/movement.sqlite3`, on the existing `/var/data` disk.
- Authentication: long-lived, secure HTTP-only session scoped to `/movement`; CSRF required on writes. Password changes invalidate Movement sessions.
- API: relative `api/state` returns the state, optimistic revision and CSRF token. PUT validates state and rejects stale revisions. No app records are stored in browser local storage.
- Phone: Safari → Share → Add to Home Screen. Manifest, 180px Apple icon, 192px/512px icons and standalone presentation are included. Requires internet for loading/saving; no service worker caches personal records.
- Health: `/movement/healthz` returns only status and the release identifier.

Frontend source is in `frontend/`; compiled assets are committed under `static/` so the existing Python-only Render build is unchanged. To rebuild: `cd frontend && npm ci && npm run build`. The original app’s nutrition and workout domain logic is retained. Dictation uses browser speech recognition where available or the phone keyboard microphone; this is not a live AI nutrition database.

Validation: isolated authentication, CSRF, state validation, revision conflict, URL mounting and app-restart persistence tests; existing Notes regression tests; production frontend build. Test records use separate temporary storage.

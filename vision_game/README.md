# Mickey’s Vision

Mounted at `/vision/` on the existing Render service. Quick, focus and deep rounds connect saved Notes priorities with editable personal goals and one concrete next action. XP counts reflection practice, not business performance.

Completed rounds and profile settings live in `/var/data/mickeys-vision/vision.sqlite3`. After the first online visit the service worker caches only the Vision shell. Drafts and pending rounds stay on the device until the server returns; session IDs make retries idempotent. The explicit Send to Notes action appends an unchecked task transactionally to today’s Notes, preserves metadata, and deduplicates retries and identical unfinished actions. Notes context is read live when available. Existing Notes targets remain separate from editable sprint examples.

No external AI service is needed to play. This shares the owner-approved public access model of Notes and Movement.

Validation: `python -m unittest discover -s tests -p 'test_*.py'`; JavaScript syntax checks; phone browser flow and offline completion/reconnection.

"""The owner's saved Story, stored alongside Notes rather than in CRM assets."""
import hashlib
import json
import os
from pathlib import Path
import secrets
from datetime import datetime, timezone

from flask import Blueprint, jsonify, render_template, request, send_file, session, url_for


def create_story_blueprint(connect, data_directory):
    story = Blueprint('story', __name__)

    def fingerprint(content):
        encoded = json.dumps(content, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode('utf-8')
        return hashlib.sha256(encoded).hexdigest()

    def schema(con):
        con.execute('''CREATE TABLE IF NOT EXISTS story_document (
            id INTEGER PRIMARY KEY CHECK(id=1), content TEXT NOT NULL,
            revision INTEGER NOT NULL DEFAULT 0, audio_sha256 TEXT,
            audio_content_sha256 TEXT, updated_at TEXT NOT NULL)''')
        columns = {row['name'] for row in con.execute('PRAGMA table_info(story_document)')}
        if 'audio_content_sha256' not in columns:
            # Serialize the one-time upgrade with saves/uploads and recheck after
            # taking the lock, since another request may have migrated first.
            if not con.in_transaction:
                con.execute('BEGIN IMMEDIATE')
            columns = {row['name'] for row in con.execute('PRAGMA table_info(story_document)')}
            if 'audio_content_sha256' not in columns:
                con.execute('ALTER TABLE story_document ADD COLUMN audio_content_sha256 TEXT')
                # Existing recordings were verified against the migrated Story.
                # Associate once; future text edits must preserve this original hash.
                row = con.execute('SELECT content,audio_sha256 FROM story_document WHERE id=1').fetchone()
                if row and row['audio_sha256']:
                    con.execute('UPDATE story_document SET audio_content_sha256=? WHERE id=1',
                                (fingerprint(json.loads(row['content'])),))

    def read():
        with connect() as con:
            schema(con)
            row = con.execute('SELECT * FROM story_document WHERE id=1').fetchone()
        if not row:
            return dict(content=None, revision=0, audio_sha256=None, audio_matches_text=False)
        content = json.loads(row['content'])
        return dict(content=content, revision=row['revision'],
                    audio_sha256=row['audio_sha256'], updated_at=row['updated_at'],
                    audio_matches_text=bool(row['audio_sha256'] and row['audio_content_sha256'] == fingerprint(content)))

    def audio_path(digest):
        return Path(data_directory()) / 'story_audio' / (digest + '.m4a')

    @story.get('/story')
    def show():
        session.setdefault('csrf', secrets.token_hex(24))
        saved = read()
        return render_template('story.html', csrf=session['csrf'], saved=saved,
            audio_url=url_for('story.audio', v=saved['audio_sha256'][:12]) if saved['audio_sha256'] else None)

    @story.route('/api/story', methods=['GET', 'PUT'])
    def document():
        if request.method == 'GET':
            return jsonify(read())
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict) or set(payload) != {'revision', 'content'}:
            return jsonify(error='Provide the saved revision and Story content.'), 400
        content, revision = payload['content'], payload['revision']
        if type(revision) is not int or revision < 0 or not isinstance(content, dict):
            return jsonify(error='Provide a valid saved revision and Story.'), 400
        if set(content) != {'title', 'subtitle', 'context', 'paragraphs'}:
            return jsonify(error='Include the title, subtitle, context and paragraphs.'), 400
        for key, limit in [('title', 100), ('subtitle', 200), ('context', 2000)]:
            if not isinstance(content[key], str) or len(content[key]) > limit:
                return jsonify(error='The Story title or context is invalid.'), 400
        paragraphs = content['paragraphs']
        if (not content['title'].strip() or not isinstance(paragraphs, list) or not 1 <= len(paragraphs) <= 1000
                or any(not isinstance(p, str) or not p.strip() or len(p) > 20000 for p in paragraphs)
                or sum(map(len, paragraphs)) > 500000):
            return jsonify(error='Provide the complete Story as paragraphs.'), 400
        stamp = datetime.now(timezone.utc).isoformat()
        with connect() as con:
            con.execute('BEGIN IMMEDIATE')
            schema(con)
            existing = con.execute('SELECT revision,audio_sha256,audio_content_sha256 FROM story_document WHERE id=1').fetchone()
            if (existing['revision'] if existing else 0) != revision:
                return jsonify(error='The Story changed. Reload before saving.'), 409
            if existing:
                con.execute('UPDATE story_document SET content=?, revision=revision+1, updated_at=? WHERE id=1',
                            (json.dumps(content, ensure_ascii=False), stamp))
            else:
                con.execute('INSERT INTO story_document(id,content,revision,updated_at) VALUES(1,?,1,?)',
                            (json.dumps(content, ensure_ascii=False), stamp))
        audio_matches_text = bool(existing and existing['audio_sha256']
                                  and existing['audio_content_sha256'] == fingerprint(content))
        return jsonify(ok=True, revision=revision + 1, audio_matches_text=audio_matches_text)

    @story.put('/api/story/audio')
    def upload_audio():
        # Only this binary import can exceed Notes' normal one-megabyte limit.
        request.max_content_length = 10 * 1024 * 1024
        try:
            revision = int(request.headers.get('If-Match', ''))
        except ValueError:
            return jsonify(error='Provide the saved Story revision in If-Match.'), 400
        if revision < 1 or request.mimetype != 'audio/mp4':
            return jsonify(error='Upload the Story recording as audio/mp4.'), 400
        body = request.get_data()
        if len(body) < 16 or body[4:8] != b'ftyp':
            return jsonify(error='The recording must be an M4A audio file.'), 400
        digest = hashlib.sha256(body).hexdigest()
        expected = request.headers.get('X-Content-SHA256')
        if expected and expected != digest:
            return jsonify(error='The recording checksum did not match.'), 400
        path = audio_path(digest)
        path.parent.mkdir(parents=True, exist_ok=True)
        temporary = path.with_name('.' + secrets.token_hex(12) + '.upload')
        try:
            with temporary.open('xb') as stream:
                stream.write(body)
                stream.flush()
                os.fsync(stream.fileno())
            with connect() as con:
                con.execute('BEGIN IMMEDIATE')
                schema(con)
                row = con.execute('SELECT revision,content FROM story_document WHERE id=1').fetchone()
                if not row or row['revision'] != revision:
                    return jsonify(error='The Story changed. Reload before uploading audio.'), 409
                os.replace(temporary, path)
                con.execute('UPDATE story_document SET audio_sha256=?, audio_content_sha256=?, revision=revision+1, updated_at=? WHERE id=1',
                            (digest, fingerprint(json.loads(row['content'])), datetime.now(timezone.utc).isoformat()))
        finally:
            temporary.unlink(missing_ok=True)
        return jsonify(ok=True, revision=revision + 1, audio_sha256=digest, audio_matches_text=True)

    @story.get('/story/audio')
    def audio():
        saved = read()
        digest = saved['audio_sha256']
        if not digest or not audio_path(digest).is_file():
            return 'Recording not found', 404
        return send_file(audio_path(digest), mimetype='audio/mp4', conditional=True,
                         etag=digest, download_name='The Story.m4a',
                         as_attachment=request.args.get('download') == '1')

    return story

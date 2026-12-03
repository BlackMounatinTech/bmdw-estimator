"""Public personal movement tracker, as explicitly requested by the owner."""
import hmac
import json
import os
import secrets
import sqlite3
from datetime import timedelta
from pathlib import Path
from flask import Flask, jsonify, redirect, request, send_from_directory, session, url_for
from pydantic import ValidationError
from .models import Save

VERSION = 'movement-render-20261203-garlic-onions-v11'
BASE = Path(__file__).parent
def create_app(data_dir=None):
    app=Flask(__name__,static_folder=None)
    root=Path(os.environ.get('BMDW_DATA_DIR','/var/data' if os.environ.get('RENDER') else BASE/'data'))
    data=Path(data_dir) if data_dir else root/'mickeys-movement'
    if os.environ.get('RENDER')=='true' and (not os.path.ismount(root) or not data.resolve().is_relative_to(root.resolve())):
        raise RuntimeError('Movement requires the existing persistent disk.')
    data.mkdir(parents=True,exist_ok=True)
    app.config.update(SESSION_COOKIE_NAME='mickeys_movement_session',SESSION_COOKIE_PATH='/movement',SESSION_COOKIE_HTTPONLY=True,SESSION_COOKIE_SECURE=os.environ.get('RENDER')=='true',SESSION_COOKIE_SAMESITE='Strict',PERMANENT_SESSION_LIFETIME=timedelta(days=365),MAX_CONTENT_LENGTH=500000)
    def db():
        con=sqlite3.connect(data/'movement.sqlite3',timeout=15)
        con.row_factory=sqlite3.Row
        return con
    with db() as con:
        con.execute('CREATE TABLE IF NOT EXISTS tracker (id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL, revision INTEGER NOT NULL, updated_at TEXT NOT NULL)')
        con.execute('CREATE TABLE IF NOT EXISTS app_metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL)')
        con.execute('INSERT OR IGNORE INTO app_metadata (key,value) VALUES (?,?)',('session_secret',secrets.token_hex(32)))
        app.secret_key=con.execute('SELECT value FROM app_metadata WHERE key=?',('session_secret',)).fetchone()['value']

    @app.before_request
    def protect():
        if request.path in ('/healthz','/static/manifest.webmanifest','/static/icon-180.png','/static/icon-192.png','/static/icon-512.png'):
            return
        session.setdefault('csrf',secrets.token_hex(24))
        if request.method in ('POST','PUT','DELETE') and not hmac.compare_digest(request.headers.get('X-CSRF-Token','') or request.form.get('csrf',''),session.get('csrf','!')):
            return jsonify(error='Refresh this page before saving.'),403

    @app.after_request
    def headers(response):
        response.headers['X-Content-Type-Options']='nosniff'
        response.headers['Referrer-Policy']='same-origin'
        if not request.path.startswith('/static/'):
            response.headers['Cache-Control']='no-store'
        return response

    @app.get('/healthz')
    def health():
        return jsonify(status='ok',version=VERSION)

    @app.get('/login')
    def login():
        return redirect(url_for('index'))

    @app.get('/')
    def index():
        return send_from_directory(BASE/'static','index.html')

    @app.get('/static/<path:filename>')
    def static_file(filename):
        return send_from_directory(BASE/'static',filename)

    @app.get('/api/state')
    def get_state():
        with db() as con:row=con.execute('SELECT data,revision FROM tracker WHERE id=1').fetchone()
        return jsonify(state=json.loads(row['data']) if row else None,revision=row['revision'] if row else 0,csrf=session['csrf'])

    @app.put('/api/state')
    def put_state():
        try:payload=Save.model_validate(request.get_json())
        except (ValidationError,ValueError,TypeError):return jsonify(error='Invalid tracker data.'),400
        encoded=json.dumps(payload.state.model_dump(exclude_none=True),allow_nan=False,separators=(',',':'))
        if len(encoded)>500000:return jsonify(error='Tracker backup is too large.'),413
        with db() as con:
            con.execute('BEGIN IMMEDIATE')
            row=con.execute('SELECT revision FROM tracker WHERE id=1').fetchone()
            current=row['revision'] if row else 0
            if payload.revision!=current:
                return jsonify(error='This tracker changed in another tab. Export your current entries, then reload the saved tracker.'),409
            next_rev=current+1
            con.execute("INSERT INTO tracker VALUES(1,?,?,datetime('now')) ON CONFLICT(id) DO UPDATE SET data=excluded.data,revision=excluded.revision,updated_at=excluded.updated_at",(encoded,next_rev))
        return jsonify(revision=next_rev)
    return app

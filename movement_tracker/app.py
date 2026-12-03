"""Password-protected personal movement tracker with persistent SQLite storage."""
import hashlib
import hmac
import json
import os
import secrets
import sqlite3
import time
from datetime import timedelta
from pathlib import Path
from flask import Flask, jsonify, redirect, render_template_string, request, send_from_directory, session, url_for
from pydantic import ValidationError
from .models import Save

VERSION = 'movement-render-20261203-v2'
BASE = Path(__file__).parent
LOGIN = '''<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Mickey’s Movement</title><meta name="theme-color" content="#133a30"><meta name="apple-mobile-web-app-capable" content="yes"><link rel="manifest" href="{{url_for('static_file',filename='manifest.webmanifest')}}"><link rel="apple-touch-icon" href="{{url_for('static_file',filename='icon-180.png')}}"><style>body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#f6f8f5;color:#20332e;font:16px/1.6 Arial,sans-serif}main{background:white;border:1px solid #e5eae6;border-radius:16px;padding:30px;max-width:360px;margin:22px}h1{font-size:27px;letter-spacing:-1px;margin:0 0 12px}p{color:#64745f}label{display:block;margin-top:20px}input,button{font:inherit;box-sizing:border-box;width:100%;border-radius:8px;padding:12px}input{border:1px solid #cad6c4;margin:8px 0 16px}button{background:#235e45;color:#fff;border:0;cursor:pointer}.mark{background:#133a30;color:#d8f490;border-radius:12px;width:48px;height:48px;display:grid;place-items:center;font-weight:bold;font-size:30px;margin-bottom:22px}.error{color:#9c493b}small{display:block;color:#71846a;margin-top:18px;font-size:14px}</style></head><body><main><div class="mark">M·</div><h1>Mickey’s Movement</h1><p>Your food, training and movement plan, saved across your devices.</p>{% if error %}<p role="alert" class="error">{{error}}</p>{% endif %}<form method="post"><input type="hidden" name="csrf" value="{{csrf}}"><label for="password">Existing estimator password</label><input id="password" name="password" type="password" autocomplete="current-password" required><button>Open my tracker</button></form><small>Sign in once on each device. Add this page to your Home Screen for quick access.</small></main></body></html>'''

def create_app(data_dir=None,password=None):
    app=Flask(__name__,static_folder=None)
    password = password if password is not None else (os.environ.get('MOVEMENT_PASSWORD') or os.environ.get('BMDW_APP_PASSWORD','')).strip()
    root=Path(os.environ.get('BMDW_DATA_DIR','/var/data' if os.environ.get('RENDER') else BASE/'data'))
    data=Path(data_dir) if data_dir else root/'mickeys-movement'
    if os.environ.get('RENDER')=='true' and (not os.path.ismount(root) or not data.resolve().is_relative_to(root.resolve())):
        raise RuntimeError('Movement requires the existing persistent disk.')
    data.mkdir(parents=True,exist_ok=True)
    app.secret_key=hashlib.sha256(('mickeys-movement-session-v1:'+password).encode()).digest()
    app.config.update(SESSION_COOKIE_NAME='mickeys_movement_session',SESSION_COOKIE_PATH='/movement',SESSION_COOKIE_HTTPONLY=True,SESSION_COOKIE_SECURE=os.environ.get('RENDER')=='true',SESSION_COOKIE_SAMESITE='Strict',PERMANENT_SESSION_LIFETIME=timedelta(days=365),MAX_CONTENT_LENGTH=500000)
    def db():
        con=sqlite3.connect(data/'movement.sqlite3',timeout=15)
        con.row_factory=sqlite3.Row
        return con
    with db() as con:
        con.execute('CREATE TABLE IF NOT EXISTS tracker (id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL, revision INTEGER NOT NULL, updated_at TEXT NOT NULL)')
        con.execute('CREATE TABLE IF NOT EXISTS login_limit (id INTEGER PRIMARY KEY CHECK(id=1), started REAL NOT NULL, attempts INTEGER NOT NULL)')

    @app.before_request
    def protect():
        if request.path in ('/healthz','/static/manifest.webmanifest','/static/icon-180.png','/static/icon-192.png','/static/icon-512.png'):
            return
        if not password:return 'Movement is not configured: set the existing estimator password.',503
        session.setdefault('csrf',secrets.token_hex(24))
        if request.path!='/login' and not session.get('authenticated'):
            return (jsonify(error='Please reopen the tracker and sign in again.'),401) if request.path.startswith('/api/') else redirect(url_for('login'))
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

    @app.route('/login',methods=['GET','POST'])
    def login():
        error=None
        if request.method=='POST':
            with db() as con:
                con.execute('BEGIN IMMEDIATE')
                row=con.execute('SELECT started,attempts FROM login_limit WHERE id=1').fetchone()
                now=time.time()
                if row and now-row['started']<300 and row['attempts']>=15:
                    return render_template_string(LOGIN,error='Too many attempts. Try again in five minutes.',csrf=session['csrf']),429
                started=row['started'] if row and now-row['started']<300 else now
                attempts=row['attempts']+1 if row and now-row['started']<300 else 1
                con.execute('INSERT INTO login_limit VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET started=excluded.started,attempts=excluded.attempts',(started,attempts))
            if hmac.compare_digest(request.form.get('password',''),password):
                with db() as con:con.execute('DELETE FROM login_limit WHERE id=1')
                session.clear();session.permanent=True;session['authenticated']=True;session['csrf']=secrets.token_hex(24)
                return redirect(url_for('index'))
            time.sleep(.4)
            error='That password didn’t match.'
        return render_template_string(LOGIN,error=error,csrf=session['csrf'])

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

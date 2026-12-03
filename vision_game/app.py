"""A small, persistent game mounted beside Notes and Movement on Render."""
import json
import os
import secrets
import sqlite3
import shutil
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Literal
import hmac
from flask import Flask, jsonify, request, send_from_directory, session
from pydantic import BaseModel, Field, ConfigDict, ValidationError, field_validator
from .config import DEFAULT_PROFILE

VERSION='vision-game-20261203-v3'
BASE=Path(__file__).parent
class Model(BaseModel):
    model_config=ConfigDict(extra='ignore')
class Profile(Model):
    name:str=Field(min_length=1,max_length=80)
    sprint_calls:int=Field(ge=1,le=100000)
    sprint_clients:int=Field(ge=1,le=10000)
    sprint_days:int=Field(ge=1,le=365)
    brand:str=Field(min_length=1,max_length=100)
    home_window:str=Field(max_length=100)
    birthday_window:str=Field(max_length=100)
    brand_window:str=Field(max_length=100)
    exit_window:str=Field(max_length=100)
    exit_target:str=Field(max_length=100)
    mission:str=Field(max_length=1000)
    why:str=Field(max_length=1000)
class SessionInput(Model):
    id:str=Field(pattern=r'^[A-Za-z0-9_-]{8,100}$')
    mode:Literal['quick','focus','deep']
    focus:str=Field(min_length=1,max_length=100)
    answers:dict[str,str]=Field(max_length=25)
    action:str=Field(min_length=1,max_length=1000)
    elapsed:int=Field(ge=0,le=14400)
    @field_validator('answers')
    @classmethod
    def bounded(cls,value):
        if any(len(k)>100 or len(v)>2000 for k,v in value.items()):raise ValueError('Answer too long')
        return value

def local_day():
    return datetime.now(timezone(timedelta(hours=-7))).date().isoformat()

def create_app(data_dir=None,notes_module=None):
    app=Flask(__name__,static_folder=None)
    root=Path(os.environ.get('BMDW_DATA_DIR','/var/data' if os.environ.get('RENDER') else BASE/'data'))
    data=Path(data_dir) if data_dir else root/'mickeys-vision'
    if os.environ.get('RENDER')=='true' and (not os.path.ismount(root) or not data.resolve().is_relative_to(root.resolve())):
        raise RuntimeError('Vision requires the existing persistent disk.')
    data.mkdir(parents=True,exist_ok=True)
    app.config.update(SESSION_COOKIE_NAME='mickeys_vision_session',SESSION_COOKIE_PATH='/vision',SESSION_COOKIE_HTTPONLY=True,SESSION_COOKIE_SECURE=os.environ.get('RENDER')=='true',SESSION_COOKIE_SAMESITE='Strict',PERMANENT_SESSION_LIFETIME=timedelta(days=365),MAX_CONTENT_LENGTH=100000)
    def db():
        c=sqlite3.connect(data/'vision.sqlite3',timeout=15);c.row_factory=sqlite3.Row;return c
    with db() as c:
        c.execute('CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY,value TEXT NOT NULL)')
        c.execute('INSERT OR IGNORE INTO metadata VALUES (?,?)',('secret',secrets.token_hex(32)))
        app.secret_key=c.execute('SELECT value FROM metadata WHERE key=?',('secret',)).fetchone()['value']
        c.execute('CREATE TABLE IF NOT EXISTS profile (id INTEGER PRIMARY KEY CHECK(id=1),data TEXT NOT NULL,revision INTEGER NOT NULL)')
        c.execute('INSERT OR IGNORE INTO profile VALUES(1,?,1)',(json.dumps(DEFAULT_PROFILE),))
        c.execute('CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY,day TEXT NOT NULL,mode TEXT NOT NULL,focus TEXT NOT NULL,answers TEXT NOT NULL,action TEXT NOT NULL,elapsed INTEGER NOT NULL,points INTEGER NOT NULL,created_at TEXT NOT NULL)')

    @app.before_request
    def protect():
        if request.path=='/healthz' or request.path.startswith('/static/') or request.path=='/sw.js':return
        session.setdefault('csrf',secrets.token_hex(24))
        if request.method in ('PUT','POST','DELETE') and not hmac.compare_digest(request.headers.get('X-CSRF-Token',''),session.get('csrf','!')):
            return jsonify(error='Reconnect and try again.'),403
    @app.after_request
    def headers(response):
        response.headers['X-Content-Type-Options']='nosniff'
        response.headers['Referrer-Policy']='same-origin'
        response.headers['Cache-Control']='no-cache' if not request.path.startswith('/api/') else 'no-store'
        return response
    @app.get('/')
    def index():return send_from_directory(BASE/'static','index.html')
    @app.get('/static/<path:filename>')
    def static_file(filename):return send_from_directory(BASE/'static',filename)
    @app.get('/sw.js')
    def sw():
        r=send_from_directory(BASE/'static','sw.js');r.headers['Service-Worker-Allowed']='/vision/';return r
    @app.get('/healthz')
    def health():
        space=shutil.disk_usage(data)
        persistent=os.path.ismount(root) and data.resolve().is_relative_to(root.resolve())
        return jsonify(status='ok',version=VERSION,storage={
            'persistent':persistent,'writable':os.access(data,os.W_OK),
            'total_bytes':space.total,'free_bytes':space.free})

    def notes_context():
        result={'day':local_day(),'today':[],'week':[],'month':[],'quarter':[],'birthday':[],'available':False}
        if notes_module is None:return result
        try:
            with notes_module.db() as c:
                tables={r[0] for r in c.execute("SELECT name FROM sqlite_master WHERE type='table'")}
                row=c.execute('SELECT content FROM days WHERE day=?',(result['day'],)).fetchone()
                if row:
                    body=json.loads(row['content'])
                    result['today']=[dict(id=t['id'],text=t['text'],done=bool(t.get('done')),bmt_priority=t.get('bmt_priority')) for g in body.get('lists',[]) for t in g.get('tasks',[]) if t.get('id') and t.get('text')][:30]
                if 'planning_lists' in tables:
                    for key,output in [('week','week'),('month','month'),('quarter','quarter'),('bday','birthday')]:
                        row=c.execute('SELECT content FROM planning_lists WHERE id=?',(key,)).fetchone()
                        if row:result[output]=[dict(id=t['id'],text=t['text'],done=bool(t.get('done')),bmt_priority=t.get('bmt_priority')) for t in json.loads(row['content']).get('tasks',[]) if t.get('id') and t.get('text')][:30]
            result['available']=True
        except (sqlite3.Error,ValueError,KeyError):pass
        return result
    def sent_ids():
        if notes_module is None:return set()
        try:
            with notes_module.db() as c:
                table=c.execute("SELECT 1 FROM sqlite_master WHERE name='vision_actions'").fetchone()
                return {r[0] for r in c.execute('SELECT session_id FROM vision_actions')} if table else set()
        except sqlite3.Error:return set()
    def summary():
        with db() as c:
            profile=c.execute('SELECT data,revision FROM profile WHERE id=1').fetchone()
            rows=c.execute('SELECT * FROM sessions ORDER BY created_at DESC LIMIT 60').fetchall()
            total=c.execute('SELECT COALESCE(SUM(points),0),COUNT(*) FROM sessions').fetchone()
            dates={r[0] for r in c.execute('SELECT DISTINCT day FROM sessions')}
        current=date.fromisoformat(local_day());start=current if current.isoformat() in dates else current-timedelta(days=1);streak=0
        while start.isoformat() in dates:streak+=1;start-=timedelta(days=1)
        sent=sent_ids()
        history=[dict(id=r['id'],day=r['day'],mode=r['mode'],focus=r['focus'],answers=json.loads(r['answers']),action=r['action'],elapsed=r['elapsed'],points=r['points'],created_at=r['created_at'],sent_to_notes=r['id'] in sent) for r in rows]
        return {'profile':json.loads(profile['data']),'revision':profile['revision'],'history':history,'points':total[0],'rounds':total[1],'streak':streak,'today_rounds':sum(1 for r in rows if r['day']==local_day()),'day':local_day(),'csrf':session['csrf']}
    @app.get('/api/state')
    def state():return jsonify(summary())
    @app.get('/api/context')
    def context():return jsonify(notes_context())
    @app.put('/api/profile')
    def update_profile():
        raw=request.get_json(silent=True) or {}
        try:profile=Profile.model_validate(raw.get('profile'))
        except ValidationError:return jsonify(error='Check your goal settings.'),400
        revision=raw.get('revision')
        if type(revision) is not int:return jsonify(error='Invalid revision.'),400
        with db() as c:
            r=c.execute('UPDATE profile SET data=?,revision=revision+1 WHERE id=1 AND revision=?',(json.dumps(profile.model_dump()),revision))
            if r.rowcount!=1:return jsonify(error='Goals changed in another tab. Reload before editing.'),409
        return jsonify(profile=profile.model_dump(),revision=revision+1)
    @app.post('/api/sessions')
    def finish():
        try:body=SessionInput.model_validate(request.get_json(silent=True))
        except ValidationError:return jsonify(error='Invalid round. Keep it on this device and retry.'),400
        points=min(100,len([v for v in body.answers.values() if v.strip()])*5)+10
        with db() as c:
            c.execute('INSERT OR IGNORE INTO sessions VALUES(?,?,?,?,?,?,?,?,?)',(body.id,local_day(),body.mode,body.focus,json.dumps(body.answers),body.action,body.elapsed,points,datetime.now(timezone.utc).isoformat()))
            row=c.execute('SELECT * FROM sessions WHERE id=?',(body.id,)).fetchone()
        return jsonify(id=row['id'],points=row['points'],day=row['day'])
    @app.post('/api/notes')
    def send_to_notes():
        body=request.get_json(silent=True) or {};sid=body.get('session_id')
        if not isinstance(sid,str) or len(sid)>100:return jsonify(error='Invalid round.'),400
        with db() as c:r=c.execute('SELECT action FROM sessions WHERE id=?',(sid,)).fetchone()
        if not r:return jsonify(error='Sync this round before sending to Notes.'),409
        if notes_module is None:return jsonify(error='Notes is unavailable. Your action is saved here.'),503
        day=notes_module.current_day();tid='vision-'+sid
        try:
            with notes_module.db() as c:
                c.execute('CREATE TABLE IF NOT EXISTS vision_actions (session_id TEXT PRIMARY KEY,day TEXT NOT NULL,task_id TEXT NOT NULL)')
                c.execute('BEGIN IMMEDIATE')
                already=c.execute('SELECT day,task_id FROM vision_actions WHERE session_id=?',(sid,)).fetchone()
                if already:return jsonify(day=already['day'],task_id=already['task_id'],duplicate=True,url='/notes/')
                row=c.execute('SELECT content,revision FROM days WHERE day=?',(day,)).fetchone()
                content=json.loads(row['content']) if row else {'lists':[],'note':''}
                task=next((t for group in content.get('lists',[]) for t in group.get('tasks',[]) if t.get('id')==tid or not t.get('done') and ' '.join(t.get('text','').casefold().split())==' '.join(r['action'].casefold().split())),None)
                if task:tid=task['id']
                if not task:
                    group=next((g for g in content['lists'] if g.get('id')=='daily-'+day),None)
                    if group is None:group={'id':'daily-'+day,'title':'Daily list','priority':'Medium','tasks':[]};content['lists'].append(group)
                    group['tasks'].append({'id':tid,'text':r['action'],'done':False,'priority':'High','source':'vision-game'})
                    if isinstance(content.get('taskOrder'),list):content['taskOrder'].append(tid)
                    revision=(row['revision'] if row else 0)+1
                    c.execute('INSERT INTO days VALUES(?,?,?) ON CONFLICT(day) DO UPDATE SET content=excluded.content,revision=excluded.revision',(day,json.dumps(content),revision))
                c.execute('INSERT INTO vision_actions VALUES(?,?,?)',(sid,day,tid))
            return jsonify(day=day,task_id=tid,duplicate=False,url='/notes/')
        except (sqlite3.Error,ValueError,KeyError):return jsonify(error='Could not add to Notes. Your round is saved; retry safely.'),503
    return app

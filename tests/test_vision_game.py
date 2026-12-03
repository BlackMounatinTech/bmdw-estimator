import json
import sqlite3
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from werkzeug.middleware.dispatcher import DispatcherMiddleware
from werkzeug.test import Client
from werkzeug.wrappers import Response
from vision_game.app import create_app, local_day

class VisionTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.root=Path(self.tmp.name)
        def db():
            c=sqlite3.connect(self.root/'notes.db');c.row_factory=sqlite3.Row;return c
        self.notes=SimpleNamespace(db=db,current_day=local_day)
        self.content={'lists':[{'id':'daily-'+local_day(),'tasks':[{'id':'existing','text':'Existing priority','done':False,'bmt_priority':{'key':'call_goal'},'unknown':'keep'}]}],'note':'keep note','taskOrder':['existing'],'unknown':42}
        with db() as c:
            c.execute('CREATE TABLE days(day TEXT PRIMARY KEY,content TEXT,revision INTEGER)')
            c.execute('CREATE TABLE planning_lists(id TEXT PRIMARY KEY,content TEXT,revision INTEGER)')
            c.execute('INSERT INTO days VALUES(?,?,7)',(local_day(),json.dumps(self.content)))
            c.execute('INSERT INTO planning_lists VALUES(?,?,1)',('week',json.dumps({'tasks':[{'id':'w','text':'Finish Wendy’s','done':False}]})))
        self.open()
    def open(self):
        self.app=create_app(self.root/'vision',self.notes)
        self.client=Client(DispatcherMiddleware(Response('Other'),{'/vision':self.app}),Response,use_cookies=True)
        self.state=self.client.get('/vision/api/state').json
        self.headers={'X-CSRF-Token':self.state['csrf']}
    def tearDown(self):self.tmp.cleanup()
    def post(self,path,body):return self.client.post('/vision/api/'+path,json=body,headers=self.headers)
    def round(self,id='test-round-1',action='Make the next 25 calls'):
        return self.post('sessions',{'id':id,'mode':'quick','focus':'calls','answers':{'focus':'calls','action':action},'action':action,'elapsed':30})
    def day(self):
        with self.notes.db() as c:
            r=c.execute('SELECT * FROM days').fetchone();return json.loads(r['content']),r['revision']
    def test_round_idempotence_persistence_and_explicit_notes(self):
        self.assertEqual(self.round().status_code,200);self.round()
        self.assertEqual(self.day(),(self.content,7))
        self.open();self.assertEqual(self.state['rounds'],1);self.assertEqual(self.state['points'],20)
        self.assertEqual(self.post('notes',{'session_id':'test-round-1'}).status_code,200)
        body,revision=self.day();self.assertEqual(revision,8);self.assertEqual(body['note'],'keep note');self.assertEqual(body['unknown'],42)
        self.assertEqual(body['lists'][0]['tasks'][0],self.content['lists'][0]['tasks'][0]);self.assertFalse(body['lists'][0]['tasks'][1]['done'])
        self.post('notes',{'session_id':'test-round-1'});self.assertEqual(self.day(),(body,8))
    def test_deduplicate_existing_action(self):
        self.round(action='  Existing priority  ');self.post('notes',{'session_id':'test-round-1'})
        self.assertEqual(self.day(),(self.content,7))
    def test_csrf_validation_and_profile_conflict(self):
        self.assertEqual(self.client.post('/vision/api/sessions',json={}).status_code,403)
        self.assertEqual(self.post('sessions',{}).status_code,400)
        p={**self.state['profile'],'sprint_calls':1200}
        def save(rev):return self.client.put('/vision/api/profile',json={'profile':p,'revision':rev},headers=self.headers)
        self.assertEqual(save(1).status_code,200);self.assertEqual(save(1).status_code,409)
        self.open();self.assertEqual(self.state['profile']['sprint_calls'],1200)
    def test_context_and_shell(self):
        ctx=self.client.get('/vision/api/context').json
        self.assertTrue(ctx['available']);self.assertEqual(ctx['today'][0]['bmt_priority'],{'key':'call_goal'})
        self.assertEqual(ctx['week'][0]['text'],'Finish Wendy’s')
        for url in ['/vision/','/vision/sw.js','/vision/static/app.js','/vision/static/icon-192.png']:
            with self.client.get(url) as r:self.assertEqual(r.status_code,200)
        self.assertEqual(self.post('notes',{'session_id':'missing'}).status_code,409)
    def test_health_reports_actual_storage(self):
        health=self.client.get('/vision/healthz').json
        self.assertEqual(health['status'],'ok')
        self.assertTrue(health['storage']['writable'])
        self.assertFalse(health['storage']['persistent'])
        self.assertGreater(health['storage']['free_bytes'],0)
        self.assertGreaterEqual(health['storage']['total_bytes'],health['storage']['free_bytes'])
if __name__=='__main__':unittest.main()

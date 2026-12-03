import json
import re
import tempfile
import unittest
from werkzeug.middleware.dispatcher import DispatcherMiddleware
from werkzeug.test import Client
from werkzeug.wrappers import Response
from movement_tracker.app import create_app

STATE={'settings':{'start':'2026-12-03','calories':2600,'maintenance':3000,'age':26,'sex':'unspecified','activity':1.55,'weight':200,'height':73},'days':{},'shopping':{}}

class MovementTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.app=create_app(self.temp.name,'local-test-only')
        self.client=Client(DispatcherMiddleware(Response('Other app'),{'/movement':self.app}),Response,use_cookies=True)
    def tearDown(self):self.temp.cleanup()
    def login(self):
        page=self.client.get('/movement/login')
        csrf=re.search('name="csrf" value="([^"]+)"',page.text).group(1)
        response=self.client.post('/movement/login',data={'password':'local-test-only','csrf':csrf})
        self.assertEqual(response.status_code,302)
        self.csrf=self.client.get('/movement/api/state').json['csrf']
    def save(self,state=STATE,revision=0,csrf=True):
        return self.client.put('/movement/api/state',json={'state':state,'revision':revision},headers={'X-CSRF-Token':self.csrf} if csrf else {})
    def test_auth_assets_and_mount(self):
        self.assertEqual(self.client.get('/movement/api/state').status_code,401)
        self.assertEqual(self.client.get('/movement/').status_code,302)
        self.assertEqual(self.client.get('/movement/static/app.js').status_code,302)
        self.assertEqual(self.client.get('/movement/static/icon-180.png').status_code,200)
        self.assertEqual(self.client.get('/movement/healthz').json['status'],'ok')
        self.login()
        self.assertIn('static/app.js',self.client.get('/movement/').text)
        self.assertEqual(self.client.get('/movement/static/app.js').status_code,200)
        manifest=self.client.get('/movement/static/manifest.webmanifest').json
        self.assertEqual(manifest['start_url'],'/movement/')
        self.assertEqual(manifest['display'],'standalone')
        self.assertEqual(self.client.get('/').text,'Other app')
    def test_save_validation_csrf_and_conflict(self):
        self.login()
        self.assertEqual(self.save(csrf=False).status_code,403)
        self.assertEqual(self.save().json['revision'],1)
        self.assertEqual(self.save().status_code,409)
        bad={**STATE,'settings':{**STATE['settings'],'calories':900}}
        self.assertEqual(self.save(bad,1).status_code,400)
        self.assertEqual(self.client.get('/movement/api/state').json['state']['settings']['calories'],2600)
    def test_data_survives_app_restart(self):
        self.login()
        example={**STATE,'days':{'2026-12-03':{'checks':{'meal-pre':True},'notes':'Local test record','water':2}}}
        self.assertEqual(self.save(example).status_code,200)
        new=create_app(self.temp.name,'local-test-only')
        client=Client(DispatcherMiddleware(Response(),{'/movement':new}),Response,use_cookies=True)
        csrf=re.search('name="csrf" value="([^"]+)"',client.get('/movement/login').text).group(1)
        client.post('/movement/login',data={'password':'local-test-only','csrf':csrf})
        saved=client.get('/movement/api/state').json
        self.assertEqual(saved['state']['days']['2026-12-03']['water'],2)
        self.assertEqual(saved['revision'],1)
    def test_missing_password_fails_closed(self):
        a=create_app(self.temp.name,'')
        self.assertEqual(a.test_client().get('/').status_code,503)

if __name__=='__main__':unittest.main()

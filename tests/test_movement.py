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
        self.app=create_app(self.temp.name)
        self.client=Client(DispatcherMiddleware(Response('Other app'),{'/movement':self.app}),Response,use_cookies=True)
        self.csrf=self.client.get('/movement/api/state').json['csrf']
    def tearDown(self):self.temp.cleanup()
    def save(self,state=STATE,revision=0,csrf=True):
        return self.client.put('/movement/api/state',json={'state':state,'revision':revision},headers={'X-CSRF-Token':self.csrf} if csrf else {})
    def test_public_access_assets_and_mount(self):
        self.assertEqual(self.client.get('/movement/api/state').status_code,200)
        with self.client.get('/movement/') as r:
            self.assertEqual(r.status_code,200)
            self.assertIn('static/app.js',r.text)
        with self.client.get('/movement/static/app.js') as r:self.assertEqual(r.status_code,200)
        with self.client.get('/movement/static/icon-180.png') as r:self.assertEqual(r.status_code,200)
        with self.client.get('/movement/static/manifest.webmanifest') as r:manifest=r.json
        self.assertEqual(manifest['start_url'],'/movement/')
        self.assertEqual(manifest['display'],'standalone')
        self.assertEqual(self.client.get('/').text,'Other app')
        self.assertEqual(self.client.get('/movement/login').status_code,302)
    def test_save_validation_csrf_and_conflict(self):
        self.assertEqual(self.save(csrf=False).status_code,403)
        self.assertEqual(self.save().json['revision'],1)
        self.assertEqual(self.save().status_code,409)
        bad={**STATE,'settings':{**STATE['settings'],'calories':900}}
        self.assertEqual(self.save(bad,1).status_code,400)
        self.assertEqual(self.client.get('/movement/api/state').json['state']['settings']['calories'],2600)
    def test_daily_updates_and_checkin_roundtrip(self):
        entry={'id':'update1','text':'Walked ten minutes, then walked five minutes. Had two eggs.','time':'2026-12-03T18:00:00Z','walkingMinutes':15}
        state={**STATE,'days':{'2026-12-03':{'journal':[entry],'updateDraft':'Next update draft','completedAt':{'end-check':'2026-12-03T22:00:00Z'},'walkMinutes':15,'water':6,'pain':2,'energy':4,'sleep':'8','checks':{'end-check':True},'notes':'Comfortable walking'}}}
        self.assertEqual(self.save(state).status_code,200)
        day=self.client.get('/movement/api/state').json['state']['days']['2026-12-03']
        self.assertEqual(day['journal'],[entry])
        self.assertEqual(day['updateDraft'],'Next update draft')
        self.assertEqual(day['walkMinutes'],15)
        self.assertEqual(day['water'],6)
        self.assertTrue(day['checks']['end-check'])
        self.assertEqual(day['completedAt']['end-check'],'2026-12-03T22:00:00Z')

    def test_adjusted_day_and_unknown_workout_reps_are_preserved(self):
        day={'planOverride':{'note':'Recovery after completed training','meals':[{'id':'lunch','time':'12:00','title':'Chicken','ingredients':[{'key':'chicken','qty':2}],'prep':'Poach','kcal':340,'protein':62,'carbs':0,'fat':8,'fiber':0}],'workout':{'title':'Recover','tag':'RECOVERY','duration':'No further lifting','cardio':20,'note':'Optional easy walk','exercises':[]}},'completedTraining':{'title':'Reported morning session','items':[{'name':'Deadlifts','detail':'225 lb, a few reps at 315 lb, then 135 lb. Sets and exact reps unknown.'}]}}
        self.assertEqual(self.save({**STATE,'days':{'2026-12-03':day}}).status_code,200)
        saved=self.client.get('/movement/api/state').json['state']['days']['2026-12-03']
        self.assertEqual(saved['planOverride']['meals'][0]['kcal'],340)
        self.assertIn('exact reps unknown',saved['completedTraining']['items'][0]['detail'])
        self.assertEqual(saved['planOverride']['workout']['exercises'],[])

    def test_data_and_session_secret_survive_app_restart(self):
        example={**STATE,'days':{'2026-12-03':{'checks':{'meal-pre':True},'notes':'Local test record','water':2}}}
        self.assertEqual(self.save(example).status_code,200)
        new=create_app(self.temp.name)
        self.assertEqual(new.secret_key,self.app.secret_key)
        client=Client(DispatcherMiddleware(Response(),{'/movement':new}),Response,use_cookies=True)
        saved=client.get('/movement/api/state').json
        self.assertEqual(saved['state']['days']['2026-12-03']['water'],2)
        self.assertEqual(saved['revision'],1)

if __name__=='__main__':unittest.main()

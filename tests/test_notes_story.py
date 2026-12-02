import hashlib
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import mickeys_notes.app as notes


class StoryTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.old_data = notes.DATA
        notes.DATA = Path(self.tmp.name)
        self.env = patch.dict(os.environ, {'NOTES_PASSWORD': '', 'RENDER': ''})
        self.env.start()
        self.old_public = notes.app.config.get('PUBLIC_ACCESS')
        notes.app.config['PUBLIC_ACCESS'] = True
        self.client = notes.app.test_client()
        self.client.get('/')
        with self.client.session_transaction() as session:
            self.csrf = {'X-CSRF-Token': session['csrf']}
        self.content = dict(title='The Story', subtitle='December 2026 to January 2028',
            context='An imagined future. All amounts are USD.',
            paragraphs=['The first twenty-five customers. Montréal, Comox, and home.', '<script>alert("test")</script>'])

    def tearDown(self):
        notes.DATA = self.old_data
        if self.old_public is None:
            notes.app.config.pop('PUBLIC_ACCESS', None)
        else:
            notes.app.config['PUBLIC_ACCESS'] = self.old_public
        self.env.stop()
        self.tmp.cleanup()

    def save(self, revision=0):
        return self.client.put('/api/story', json={'revision': revision, 'content': self.content}, headers=self.csrf)

    def upload(self, body, revision=1, **headers):
        return self.client.put('/api/story/audio', data=body, content_type='audio/mp4',
            headers={**self.csrf, 'If-Match': str(revision), **headers})

    def test_navigation_mounting_and_existing_notes_are_preserved(self):
        existing = {'revision': 0, 'content': {'tasks': [{'id': 'keep', 'text': 'Keep this task', 'done': False}], 'draft': 'Draft'}}
        self.client.put('/api/lists/week', json=existing, headers=self.csrf)
        before = self.client.get('/api/lists/week').json
        self.assertEqual(self.save().status_code, 200)
        for route in ['/', '/tomorrow', '/lists/week', '/lists/finished', '/story']:
            page = self.client.get(route, environ_overrides={'SCRIPT_NAME': '/notes'})
            self.assertEqual(page.status_code, 200)
            self.assertIn('href="/notes/story"', page.text)
        page = self.client.get('/story').text
        self.assertIn('aria-current="page">The Story</a>', page)
        self.assertNotIn('id="capture"', page)
        self.assertEqual(self.client.get('/api/lists/week').json, before)

    def test_saved_content_persists_across_sessions_and_is_escaped(self):
        self.assertIn('being moved here', self.client.get('/story').text)
        self.assertEqual(self.save().json, {'ok': True, 'revision': 1})
        fresh = notes.app.test_client()
        self.assertEqual(fresh.get('/api/story').json['content'], self.content)
        page = fresh.get('/story').text
        self.assertIn('Montréal, Comox', page)
        self.assertIn('&lt;script&gt;', page)
        self.assertNotIn('<script>alert', page)
        self.assertNotIn('bmt-receipt', page)
        self.assertEqual(fresh.get('/story').headers['Cache-Control'], 'no-store')

    def test_current_notes_access_rules_and_csrf_apply_to_story(self):
        self.assertEqual(self.client.put('/api/story', json={'revision': 0, 'content': self.content}).status_code, 403)
        self.assertEqual(self.client.put('/api/story/audio', data=b'not audio').status_code, 403)
        notes.app.config['PUBLIC_ACCESS'] = False
        with patch.dict(os.environ, {'NOTES_PASSWORD': 'unit-test-only'}):
            self.assertEqual(self.client.get('/story').status_code, 302)
            self.assertEqual(self.client.get('/story/audio').status_code, 302)
            self.assertEqual(self.client.get('/api/story').status_code, 401)

    def test_stale_saves_and_invalid_content_never_overwrite(self):
        self.save()
        self.content['title'] = 'Changed elsewhere'
        self.assertEqual(self.save().status_code, 409)
        self.assertEqual(self.client.get('/api/story').json['content']['title'], 'The Story')
        self.content['paragraphs'] = []
        self.assertEqual(self.save(1).status_code, 400)
        self.assertEqual(self.client.get('/api/story').json['revision'], 1)

    def test_large_audio_is_persistent_checksum_verified_and_seekable(self):
        self.save()
        body = b'\x00\x00\x00\x1cftypM4A ' + b'a' * (2 * 1024 * 1024)
        digest = hashlib.sha256(body).hexdigest()
        result = self.upload(body, **{'X-Content-SHA256': digest})
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json['revision'], 2)
        self.assertEqual(result.json['audio_sha256'], digest)
        fresh = notes.app.test_client()
        self.assertEqual(fresh.get('/api/story').json['audio_sha256'], digest)
        with fresh.get('/story/audio') as full:
            self.assertEqual(full.data, body)
        with fresh.get('/story/audio', headers={'Range': 'bytes=0-31'}) as partial:
            self.assertEqual(partial.status_code, 206)
            self.assertEqual(partial.data, body[:32])
        with fresh.head('/story/audio') as head:
            self.assertEqual(int(head.headers['Content-Length']), len(body))
        self.assertIn('/story/audio?v=' + digest[:12], fresh.get('/story').text)
        self.assertNotIn('autoplay', fresh.get('/story').text)

    def test_bad_or_stale_audio_upload_does_not_replace_recording(self):
        self.save()
        body = b'\x00\x00\x00\x1cftypM4A ' + b'x' * 30
        self.assertEqual(self.upload(b'not audio').status_code, 400)
        self.assertEqual(self.upload(body, **{'X-Content-SHA256': 'wrong'}).status_code, 400)
        self.assertEqual(self.upload(body).status_code, 200)
        self.assertEqual(self.upload(body + b'other', revision=1).status_code, 409)
        self.assertEqual(self.client.get('/api/story').json['audio_sha256'], hashlib.sha256(body).hexdigest())
        self.assertFalse(list((notes.DATA / 'story_audio').glob('*.upload')))

    def test_only_audio_route_gets_the_larger_request_limit(self):
        self.save()
        self.assertEqual(self.upload(b'\x00\x00\x00\x1cftypM4A '+b'a'*(10*1024*1024)).status_code, 413)
        response = self.client.put('/api/story', data=b' '*(1024*1024+1), content_type='application/json', headers=self.csrf)
        self.assertEqual(response.status_code, 413)
        self.assertEqual(self.client.get('/api/story').json['revision'], 1)

if __name__ == '__main__':
    unittest.main()

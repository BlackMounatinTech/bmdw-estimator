import copy
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import mickeys_notes.app as notes
from mickeys_notes.bmt_priorities import task_id


def tier(key, period='2026-12-02', horizon='day', done=False):
    return {'id': task_id(horizon, period, key), 'text': 'BMT: ' + key, 'done': done, 'source': 'bmt-crm',
            'bmt_priority': {'key': key, 'period': period, 'horizon': horizon}, 'extra': {'keep': True}}


class BmtTierTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.old = notes.DATA
        notes.DATA = Path(self.tmp.name)
        self.day = patch.object(notes, 'current_day', return_value='2026-12-02')
        self.day.start()
        self.config = patch.dict(notes.app.config, {'PUBLIC_ACCESS': True})
        self.config.start()
        self.client = notes.app.test_client()
        with self.client.session_transaction() as session:
            session['csrf'] = 'test'
        self.headers = {'X-CSRF-Token': 'test'}

    def tearDown(self):
        self.config.stop()
        self.day.stop()
        notes.DATA = self.old
        self.tmp.cleanup()

    def read(self, table, key):
        with notes.db() as con:
            column = 'day' if table == 'days' else 'id'
            row = con.execute('SELECT content,revision FROM ' + table + ' WHERE ' + column + '=?', (key,)).fetchone()
        return {'content': json.loads(row['content']), 'revision': row['revision']}

    def save(self, url, content, revision=0):
        response = self.client.put(url, json={'content': content, 'revision': revision}, headers=self.headers)
        self.assertEqual(response.status_code, 200, response.json)
        return response.json['revision']

    def test_api_normalizes_max_check_min_undo_and_max_undo_in_each_view(self):
        for horizon, period, table, key, url in [
                ('day', '2026-12-02', 'days', '2026-12-02', '/api/days/2026-12-02'),
                ('week', '2026-11-30', 'planning_lists', 'week', '/api/lists/week'),
                ('month', '2026-12-01', 'planning_lists', 'month', '/api/lists/month')]:
            tasks = [tier(name, period, horizon) for name in ('main', 'main_max', 'support', 'support_max')]
            personal = {'id': 'personal-' + horizon, 'text': 'Personal task', 'done': False, 'extra': {'retain': 1}}
            tasks.append(personal)
            content = {'lists': [{'id': 'group', 'tasks': tasks}], 'note': 'Keep note', 'draft': 'Keep capture'} if horizon == 'day' else {'tasks': tasks, 'draft': 'Keep capture'}
            revision = self.save(url, content)
            tasks[1]['done'] = True  # Legacy client checks MAX without updating MIN.
            revision = self.save(url, content, revision)
            saved = self.read(table, key)['content']
            current = saved['lists'][0]['tasks'] if horizon == 'day' else saved['tasks']
            by_key = {task['bmt_priority']['key']: task for task in current if task.get('source') == 'bmt-crm'}
            self.assertEqual([by_key[name]['done'] for name in ('main', 'main_max', 'support', 'support_max')], [True, True, False, False])
            self.assertTrue(all(by_key[name]['completed_on'] == '2026-12-02' for name in ('main', 'main_max')))
            self.assertIn(personal, current)
            by_key['main_max']['done'] = False  # Undoing MAX leaves MIN complete.
            revision = self.save(url, saved, revision)
            saved = self.read(table, key)['content']
            current = saved['lists'][0]['tasks'] if horizon == 'day' else saved['tasks']
            by_key = {task['bmt_priority']['key']: task for task in current if task.get('source') == 'bmt-crm'}
            self.assertEqual([by_key[name]['done'] for name in ('main', 'main_max')], [True, False])
            by_key['main_max']['done'] = True
            revision = self.save(url, saved, revision)
            saved = self.read(table, key)['content']
            current = saved['lists'][0]['tasks'] if horizon == 'day' else saved['tasks']
            by_key = {task['bmt_priority']['key']: task for task in current if task.get('source') == 'bmt-crm'}
            by_key['main']['done'] = False  # A stale client leaves MAX checked while undoing MIN.
            self.save(url, saved, revision)
            current = self.read(table, key)['content']
            current = current['lists'][0]['tasks'] if horizon == 'day' else current['tasks']
            by_key = {task['bmt_priority']['key']: task for task in current if task.get('source') == 'bmt-crm'}
            self.assertEqual([by_key[name]['done'] for name in ('main', 'main_max')], [False, False])
            self.assertTrue(all('completed_on' not in by_key[name] for name in ('main', 'main_max')))
            self.assertIn(personal, current)

    def test_source_period_horizon_and_family_guards_prevent_unrelated_coupling(self):
        for change in [
                lambda maximum: maximum.update(id='personal-max'),
                lambda maximum: maximum.update(source='personal'),
                lambda maximum: maximum['bmt_priority'].update(key='other_max'),
                lambda maximum: maximum['bmt_priority'].update(period='2026-12-03'),
                lambda maximum: maximum['bmt_priority'].update(horizon='week', period='2026-11-30'),
                lambda maximum: maximum['bmt_priority'].update(period='invalid'),
                lambda maximum: maximum['bmt_priority'].update(horizon='month', period='2026-12-02')]:
            minimum, maximum = tier('main'), tier('main_max', done=True)
            change(maximum)
            before = copy.deepcopy([minimum, maximum])
            notes.normalize_bmt_tiers([minimum, maximum], [])
            self.assertEqual([minimum, maximum], before)
        tasks = [tier('main'), tier('main_max', done=True), tier('support'), tier('support_max')]
        notes.normalize_bmt_tiers(tasks, [])
        self.assertEqual([task['done'] for task in tasks], [True, True, False, False])

    def test_missing_or_moved_partner_is_not_created_or_changed_in_another_list(self):
        maximum = tier('support_max', done=True)
        other_list = [tier('support')]
        before = copy.deepcopy(other_list)
        tasks = [maximum]
        notes.stamp_completions(tasks, [])
        self.assertEqual(len(tasks), 1)
        self.assertEqual(other_list, before)
        self.assertTrue(maximum['done'])
        self.assertEqual(maximum['completed_on'], '2026-12-02')

    def test_checking_max_preserves_an_existing_min_completion_date_and_metadata(self):
        minimum = tier('main', done=True)
        minimum['completed_on'] = '2026-12-01'
        maximum = tier('main_max')
        before = copy.deepcopy([minimum, maximum])
        maximum['done'] = True
        notes.stamp_completions([minimum, maximum], before)
        self.assertEqual(minimum, before[0])
        self.assertEqual(maximum['completed_on'], '2026-12-02')
        self.assertEqual(maximum['extra'], before[1]['extra'])

    def test_unchecked_max_is_optional_at_rollover_but_min_and_personal_tasks_roll(self):
        old_day = '2026-12-01'
        tasks = [tier(key, old_day) for key in ('main', 'main_max', 'support', 'support_max')]
        ordinary = tier('main_max', old_day)
        ordinary.update(id='personal-optional-wording', source='personal', text='Personal MAX wording')
        tasks.append(ordinary)
        original = {'lists': [{'id': 'historical', 'tasks': tasks}], 'note': 'Keep history', 'draft': 'Keep draft'}
        with notes.db() as con:
            con.execute('INSERT INTO days VALUES (?,?,7)', (old_day, json.dumps(original)))
            notes.carry_over(con, '2026-12-02')
            notes.carry_over(con, '2026-12-03')
        self.assertEqual(self.read('days', old_day), {'content': original, 'revision': 7})
        queued = self.read('planning_lists', 'unfinished')['content']['tasks']
        self.assertEqual({task['id'] for task in queued}, {tasks[0]['id'], tasks[2]['id'], ordinary['id']})
        with notes.db() as con:
            processed = {row['task_id'] for row in con.execute('SELECT task_id FROM task_rollovers WHERE source_day=?', (old_day,))}
        self.assertEqual(processed, {task['id'] for task in tasks})

    def test_completed_max_archives_normally_and_retains_exact_payload(self):
        maximum = tier('support_max', '2026-12-01', done=True)
        maximum['completed_on'] = '2026-12-01'
        original = copy.deepcopy(maximum)
        with notes.db() as con:
            con.execute('INSERT INTO days VALUES (?,?,4)', ('2026-12-01', json.dumps({'lists': [{'id': 'g', 'tasks': [maximum]}], 'note': ''})))
            notes.archive_completed(con, '2026-12-02')
            notes.carry_over(con, '2026-12-02')
            archived = con.execute('SELECT task FROM finished_tasks WHERE id=?', (maximum['id'],)).fetchone()
        self.assertEqual(json.loads(archived['task']), original)
        self.assertEqual(self.read('days', '2026-12-01')['content']['lists'][0]['tasks'], [])


if __name__ == '__main__':
    unittest.main()

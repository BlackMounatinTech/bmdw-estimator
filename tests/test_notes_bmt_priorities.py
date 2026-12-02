import copy
import json
import sqlite3
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from pathlib import Path
from unittest.mock import patch

import mickeys_notes.app as notes
from mickeys_notes.bmt_priorities import task_id


class BmtPriorityTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.old_data = notes.DATA
        notes.DATA = Path(self.tmp.name)
        self.day = patch.object(notes, 'current_day', return_value='2026-12-02')
        self.day_mock = self.day.start()
        self.config = patch.dict(notes.app.config, {'PUBLIC_ACCESS': True})
        self.config.start()
        self.client = self.make_client()
        self.headers = {'X-CSRF-Token': 'test'}

    def tearDown(self):
        self.config.stop()
        self.day.stop()
        notes.DATA = self.old_data
        self.tmp.cleanup()

    def make_client(self):
        client = notes.app.test_client()
        with client.session_transaction() as session:
            session['csrf'] = 'test'
        return client

    def plan(self, day=None, count=2):
        local = date.fromisoformat(day or self.day_mock.return_value)
        periods = {'today': local, 'tomorrow': local + timedelta(days=1),
                   'week': local - timedelta(days=local.weekday()), 'month': local.replace(day=1)}
        keys = ('main', 'support') if count <= 2 else ('main', 'main_max', 'support', 'support_max')
        return {'plan_date': local.isoformat(), 'periods': {
            name: {'period': period.isoformat(), 'tasks': [
                {'key': key, 'text': 'BMT: ' + name + ' ' + key}
                for key in keys[:count]]}
            for name, period in periods.items()}}

    def send(self, body=None, client=None, headers=None):
        return (client or self.client).put('/api/integrations/bmt-priorities', json=body if body is not None else self.plan(),
                                          headers=self.headers if headers is None else headers)

    def read(self, ref):
        table, key = ref
        column = 'day' if table == 'days' else 'id'
        with notes.db() as con:
            row = con.execute('SELECT content,revision FROM ' + table + ' WHERE ' + column + '=?', (key,)).fetchone()
        return None if row is None else {'content': json.loads(row['content']), 'revision': row['revision']}

    def seed(self, ref, content, revision=4):
        table, key = ref
        with notes.db() as con:
            if table == 'planning_lists':
                con.execute('CREATE TABLE IF NOT EXISTS planning_lists(id TEXT PRIMARY KEY,content TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 0)')
            if table == 'general':
                con.execute('CREATE TABLE IF NOT EXISTS general(id INTEGER PRIMARY KEY CHECK(id=1),content TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 0)')
            con.execute('INSERT OR REPLACE INTO ' + table + ' VALUES (?,?,?)', (key, json.dumps(content), revision))

    def tasks(self, ref):
        content = self.read(ref)['content']
        return [task for group in content['lists'] for task in group['tasks']] if ref[0] == 'days' else content['tasks']

    def ledger(self, ident):
        with notes.db() as con:
            return dict(con.execute('SELECT * FROM bmt_priority_ledger WHERE task_id=?', (ident,)).fetchone())

    def refs(self, plan=None):
        periods = (plan or self.plan())['periods']
        return [('days', periods['today']['period']), ('days', periods['tomorrow']['period']), ('planning_lists', 'week'), ('planning_lists', 'month')]

    def test_retries_are_idempotent_and_do_not_bump_unchanged_documents(self):
        result = self.send()
        self.assertEqual(result.status_code, 200, result.json)
        self.assertEqual((result.json['added'], result.json['updated'], result.json['skipped']), (8, 0, 0))
        before = [self.read(ref) for ref in self.refs()]
        for _ in range(3):
            retry = self.send()
            self.assertEqual((retry.json['added'], retry.json['updated'], retry.json['skipped']), (0, 0, 8))
        self.assertEqual([self.read(ref) for ref in self.refs()], before)
        with notes.db() as con:
            self.assertEqual(con.execute('SELECT COUNT(*) FROM bmt_priority_ledger').fetchone()[0], 8)
        self.assertTrue(all(len(self.tasks(ref)) == 2 for ref in self.refs()))

    def test_existing_two_tier_plan_migrates_to_exactly_four_without_replacing_old_ids(self):
        personal = {'id': 'personal-before-bmt', 'text': 'Personal task', 'done': False}
        original = {'lists': [{'id': 'personal-group', 'tasks': [personal]}], 'note': 'Private note',
                    'draft': 'Unsubmitted capture', 'extra': {'untouched': True}}
        today = ('days', '2026-12-02')
        self.seed(today, original, 5)
        first = self.send()
        self.assertEqual(first.json['added'], 8)
        existing = {ref: {task['id']: copy.deepcopy(task) for task in self.tasks(ref)} for ref in self.refs()}
        result = self.send(self.plan(count=4))
        self.assertEqual(result.status_code, 200, result.json)
        self.assertEqual((result.json['added'], result.json['updated'], result.json['skipped']), (8, 0, 8))
        for ref in self.refs():
            tasks = self.tasks(ref)
            managed = [task for task in tasks if task.get('source') == 'bmt-crm']
            self.assertEqual(len(managed), 4)
            self.assertEqual({task['bmt_priority']['key'] for task in managed}, {'main', 'main_max', 'support', 'support_max'})
            self.assertEqual([task['bmt_priority']['key'] for task in managed], ['main', 'main_max', 'support', 'support_max'])
            self.assertEqual(len({task['id'] for task in tasks}), len(tasks))
            for ident, old in existing[ref].items():
                self.assertEqual(next(task for task in tasks if task['id'] == ident), old)
        saved = self.read(today)['content']
        self.assertNotIn('taskOrder', saved)
        self.assertEqual(saved['lists'][0], original['lists'][0])
        for key in ('note', 'draft', 'extra'):
            self.assertEqual(saved[key], original[key])
        snapshot = [self.read(ref) for ref in self.refs()]
        for _ in range(2):
            retry = self.send(self.plan(count=4))
            self.assertEqual((retry.json['added'], retry.json['updated'], retry.json['skipped']), (0, 0, 16))
        self.assertEqual([self.read(ref) for ref in self.refs()], snapshot)
        with notes.db() as con:
            self.assertEqual(con.execute('SELECT COUNT(*) FROM bmt_priority_ledger').fetchone()[0], 16)

    def test_new_max_insertion_pairs_with_min_without_reordering_old_personal_tasks(self):
        self.send()
        ref = ('days', '2026-12-02')
        row = self.read(ref)
        main, support = row['content']['lists'][0]['tasks']
        personal = {'id': 'personal-between', 'text': 'Keep my position', 'done': False}
        row['content']['lists'].append({'id': 'personal', 'tasks': [personal]})
        original_order = [main['id'], personal['id'], support['id']]
        row['content']['taskOrder'] = list(original_order)
        self.seed(ref, row['content'], row['revision'] + 1)
        self.send(self.plan(count=4))
        saved = self.read(ref)
        maximum = task_id('day', '2026-12-02', 'main_max')
        support_max = task_id('day', '2026-12-02', 'support_max')
        self.assertEqual(saved['content']['taskOrder'], [main['id'], maximum, personal['id'], support['id'], support_max])
        self.assertEqual([ident for ident in saved['content']['taskOrder'] if ident in original_order], original_order)
        self.assertEqual(saved['content']['lists'][1]['tasks'], [personal])
        # A later user reorder is retained; a retry never reapplies initial migration order.
        saved['content']['taskOrder'] = [support_max, personal['id'], support['id'], maximum, main['id']]
        self.seed(ref, saved['content'], saved['revision'] + 1)
        before = self.read(ref)
        self.send(self.plan(count=4))
        self.assertEqual(self.read(ref), before)

    def test_four_tier_migration_preserves_completed_main_and_adds_max_goals(self):
        self.send()
        ref = ('days', '2026-12-02')
        row = self.read(ref)
        main = row['content']['lists'][0]['tasks'][0]
        main.update(done=True, completed_on='2026-12-02', text='BMT: Completed original minimum calls', extra={'keep': True})
        completed = copy.deepcopy(main)
        self.seed(ref, row['content'], row['revision'] + 1)
        result = self.send(self.plan(count=4))
        self.assertEqual(result.json['periods']['today']['added'], 2)
        tasks = self.tasks(ref)
        self.assertEqual(len(tasks), 4)
        self.assertIn(completed, tasks)
        self.assertEqual({task['bmt_priority']['key'] for task in tasks}, {'main', 'main_max', 'support', 'support_max'})
        self.send(self.plan(count=4))
        self.assertIn(completed, self.tasks(ref))

    def test_new_max_uses_natural_order_when_its_min_is_not_in_partial_task_order(self):
        self.send()
        ref = ('days', '2026-12-02')
        row = self.read(ref)
        personal = {'id': 'personal-first', 'text': 'Personal task', 'done': False}
        row['content']['lists'].append({'id': 'personal', 'tasks': [personal]})
        row['content']['taskOrder'] = [personal['id']]
        self.seed(ref, row['content'], row['revision'] + 1)
        self.send(self.plan(count=4))
        saved = self.read(ref)['content']
        self.assertEqual(saved['taskOrder'], [personal['id']])
        managed = [task for task in self.tasks(ref) if task.get('source') == 'bmt-crm']
        self.assertEqual([task['bmt_priority']['key'] for task in managed], ['main', 'main_max', 'support', 'support_max'])

    def test_four_tier_migration_does_not_restore_deleted_or_moved_old_slots(self):
        self.send()
        today = ('days', '2026-12-02')
        row = self.read(today)
        deleted = row['content']['lists'][0]['tasks'].pop(0)
        manual = row['content']['lists'][0]['tasks'][0]
        manual['text'] = 'BMT: User-chosen minimum other work'
        self.seed(today, row['content'], row['revision'] + 1)
        week = ('planning_lists', 'week')
        moved = copy.deepcopy(self.tasks(week)[0])
        response = self.client.put('/api/tasks/move', json={'task_id': moved['id'], 'revision': self.read(week)['revision'],
            'source': {'list': 'week'}, 'target': {'list': 'quarter'}}, headers=self.headers)
        self.assertEqual(response.status_code, 200, response.json)
        result = self.send(self.plan(count=4))
        self.assertEqual(result.status_code, 200, result.json)
        self.assertEqual(len(self.tasks(today)), 3)
        self.assertNotIn(deleted['id'], [task['id'] for task in self.tasks(today)])
        self.assertIn(manual, self.tasks(today))
        self.assertEqual(self.ledger(deleted['id'])['state'], 'deleted')
        self.assertEqual(self.ledger(manual['id'])['state'], 'manual')
        self.assertEqual(len(self.tasks(week)), 3)
        self.assertEqual(self.tasks(('planning_lists', 'quarter')), [moved])
        self.assertEqual(self.ledger(moved['id'])['state'], 'moved')
        self.send(self.plan(count=4))
        self.assertEqual(len(self.tasks(today)), 3)
        self.assertEqual(len(self.tasks(week)), 3)

    def test_personal_content_drafts_metadata_order_and_other_lists_are_preserved(self):
        daily = {'lists': [{'id': 'personal-group', 'title': 'Personal', 'priority': 'Low', 'tasks': [
            {'id': 'personal', 'text': 'Personal task', 'done': False, 'custom': {'keep': True}}]}],
            'note': 'Private note', 'draft': 'Unsubmitted capture', 'habits': {'historical': True},
            'taskOrder': ['personal'], 'extra': ['preserve']}
        week = {'tasks': [{'id': 'personal-week', 'text': 'Personal weekly task', 'done': False}], 'draft': 'Week capture', 'extra': {'keep': 1}}
        other = {'tasks': [{'id': 'personal-other', 'text': 'Leave this list alone', 'done': False}], 'draft': 'Other capture'}
        self.seed(('days', '2026-12-02'), daily, 9)
        self.seed(('planning_lists', 'week'), week, 8)
        self.seed(('planning_lists', 'quarter'), other, 7)
        self.seed(('general', '1'), other, 6)
        result = self.send()
        self.assertEqual(result.status_code, 200, result.json)
        saved = self.read(('days', '2026-12-02'))
        self.assertEqual(saved['revision'], 10)
        self.assertEqual(saved['content']['lists'][0], daily['lists'][0])
        for key in ('note', 'draft', 'habits', 'extra'):
            self.assertEqual(saved['content'][key], daily[key])
        self.assertEqual(saved['content']['taskOrder'][0], 'personal')
        saved_week = self.read(('planning_lists', 'week'))
        self.assertEqual(saved_week['revision'], 9)
        self.assertEqual(saved_week['content']['tasks'][0], week['tasks'][0])
        self.assertEqual(saved_week['content']['draft'], week['draft'])
        self.assertEqual(saved_week['content']['extra'], week['extra'])
        self.assertEqual(self.read(('planning_lists', 'quarter')), {'content': other, 'revision': 7})
        self.assertEqual(self.read(('general', '1')), {'content': other, 'revision': 6})

    def test_only_unedited_unfinished_generated_text_updates(self):
        self.send()
        body = self.plan()
        body['periods']['today']['tasks'][0]['text'] = 'BMT: A more relevant priority'
        result = self.send(body)
        self.assertEqual((result.json['updated'], result.json['skipped']), (1, 7))
        task = self.tasks(('days', '2026-12-02'))[0]
        self.assertEqual(task['text'], 'BMT: A more relevant priority')
        entry = self.ledger(task['id'])
        self.assertEqual(entry['original_text'], 'BMT: today main')
        self.assertEqual(entry['last_generated_text'], task['text'])
        self.assertEqual(entry['last_applied_text'], task['text'])

    def test_daily_addition_keeps_absent_task_order_absent_and_natural_order_intact(self):
        personal = {'id': 'personal', 'text': 'Personal task', 'done': False}
        original = {'lists': [{'id': 'personal-group', 'title': 'Personal', 'tasks': [personal]}],
                    'note': 'Keep note', 'draft': 'Keep capture', 'extra': {'untouched': True}}
        ref = ('days', '2026-12-02')
        self.seed(ref, original, 8)
        response = self.send()
        self.assertEqual(response.status_code, 200, response.json)
        saved = self.read(ref)
        self.assertNotIn('taskOrder', saved['content'])
        self.assertEqual(saved['content']['lists'][0], original['lists'][0])
        for key in ('note', 'draft', 'extra'):
            self.assertEqual(saved['content'][key], original[key])
        self.assertEqual(self.tasks(ref)[0], personal)
        self.assertEqual([task.get('source') for task in self.tasks(ref)[1:]], ['bmt-crm', 'bmt-crm'])
        before_retry = copy.deepcopy(saved)
        self.send()
        self.assertEqual(self.read(ref), before_retry)

    def test_stale_personal_autosave_cannot_overwrite_synced_priorities(self):
        daily = {'lists': [{'id': 'personal', 'tasks': [{'id': 'p-day', 'text': 'Personal task', 'done': False}]}], 'note': '', 'draft': 'Keep capture'}
        weekly = {'tasks': [{'id': 'p-week', 'text': 'Weekly personal task', 'done': False}], 'draft': 'Keep weekly capture'}
        self.seed(('days', '2026-12-02'), daily, 4)
        self.seed(('planning_lists', 'week'), weekly, 7)
        self.send()
        for url, ref, content, revision in [
                ('/api/days/2026-12-02', ('days', '2026-12-02'), daily, 4),
                ('/api/lists/week', ('planning_lists', 'week'), weekly, 7)]:
            before = self.read(ref)
            response = self.client.put(url, json={'content': content, 'revision': revision}, headers=self.headers)
            self.assertEqual(response.status_code, 409)
            self.assertEqual(self.read(ref), before)
            self.assertEqual(sum(task.get('source') == 'bmt-crm' for task in self.tasks(ref)), 2)

    def test_completed_and_manually_edited_tasks_keep_exact_text(self):
        self.send()
        ref = ('days', '2026-12-02')
        row = self.read(ref)
        tasks = row['content']['lists'][0]['tasks']
        tasks[0].update(done=True, text='BMT: Actual completed wording', completed_on='2026-12-02', extra='keep')
        tasks[1]['text'] = 'BMT: Michael changed this task'
        expected = copy.deepcopy(tasks)
        self.seed(ref, row['content'], row['revision'] + 1)
        body = self.plan()
        for task in body['periods']['today']['tasks']:
            task['text'] = 'BMT: New generated wording ' + task['key']
        result = self.send(body)
        self.assertEqual(result.json['updated'], 0)
        self.assertEqual(self.tasks(ref), expected)
        self.assertEqual(self.ledger(tasks[0]['id'])['state'], 'completed')
        self.assertEqual(self.ledger(tasks[1]['id'])['state'], 'manual')
        self.assertEqual(self.ledger(tasks[1]['id'])['last_generated_text'], 'BMT: New generated wording support')
        self.send()
        self.assertEqual(self.tasks(ref), expected)

    def test_deleted_task_is_suppressed_without_resurrection_on_retry(self):
        self.send()
        ref = ('planning_lists', 'week')
        row = self.read(ref)
        removed = row['content']['tasks'].pop(0)
        response = self.client.put('/api/lists/week', json=row, headers=self.headers)
        self.assertEqual(response.status_code, 200, response.json)
        for _ in range(2):
            self.assertEqual(self.send().status_code, 200)
        self.assertNotIn(removed['id'], [task['id'] for task in self.tasks(ref)])
        self.assertEqual(self.ledger(removed['id'])['state'], 'deleted')

    def test_manual_move_is_not_undone_and_moved_payload_is_preserved(self):
        self.send()
        ref = ('planning_lists', 'week')
        task = copy.deepcopy(self.tasks(ref)[0])
        response = self.client.put('/api/tasks/move', json={'task_id': task['id'], 'revision': self.read(ref)['revision'],
            'source': {'list': 'week'}, 'target': {'list': 'quarter'}}, headers=self.headers)
        self.assertEqual(response.status_code, 200, response.json)
        self.send()
        self.assertNotIn(task['id'], [item['id'] for item in self.tasks(ref)])
        self.assertEqual(self.tasks(('planning_lists', 'quarter')), [task])
        self.assertEqual(self.ledger(task['id'])['state'], 'moved')

    def test_tomorrow_becomes_today_with_the_same_ids_and_no_duplicate_group(self):
        self.send(self.plan(count=4))
        ref = ('days', '2026-12-03')
        before = [task['id'] for task in self.tasks(ref)]
        self.day_mock.return_value = '2026-12-03'
        result = self.send(self.plan(count=4))
        self.assertEqual(result.status_code, 200, result.json)
        self.assertEqual([task['id'] for task in self.tasks(ref)], before)
        self.assertEqual(len(before), 4)
        self.assertEqual(len(self.read(ref)['content']['lists']), 1)
        self.assertEqual(self.tasks(ref)[0]['text'], 'BMT: today main')
        self.assertEqual(result.json['periods']['today']['added'], 0)
        self.assertEqual(result.json['periods']['tomorrow']['added'], 4)

    def test_day_and_month_turnover_retire_only_old_unfinished_managed_plans(self):
        self.day_mock.return_value = '2026-11-30'
        self.send()
        month_ref = ('planning_lists', 'month')
        row = self.read(month_ref)
        old = copy.deepcopy(row['content']['tasks'])
        personal = {'id': 'month-personal', 'text': 'Personal month goal', 'done': False}
        row['content']['tasks'].append(personal)
        row['content']['draft'] = 'Keep month draft'
        self.seed(month_ref, row['content'], row['revision'] + 1)
        self.day_mock.return_value = '2026-12-07'
        result = self.send()
        self.assertEqual(result.json['periods']['month']['retired'], 2)
        self.assertEqual(result.json['periods']['week']['retired'], 2)
        current = self.tasks(month_ref)
        self.assertIn(personal, current)
        self.assertEqual(len([task for task in current if task.get('source') == 'bmt-crm' and not task['done']]), 2)
        self.assertEqual(self.read(month_ref)['content']['draft'], 'Keep month draft')
        for task in old:
            entry = self.ledger(task['id'])
            self.assertEqual(entry['state'], 'expired')
            self.assertEqual(json.loads(entry['last_payload']), task)
        self.assertEqual(len(self.tasks(('days', '2026-11-30'))), 2, 'Dated historical snapshots stay intact')

    def test_completed_period_entry_follows_the_existing_finished_archive(self):
        self.day_mock.return_value = '2026-11-30'
        self.send()
        ref = ('planning_lists', 'month')
        row = self.read(ref)
        done = row['content']['tasks'][0]
        done.update(done=True, completed_on='2026-11-30')
        original = copy.deepcopy(done)
        self.seed(ref, row['content'], row['revision'] + 1)
        self.day_mock.return_value = '2026-12-01'
        self.send()
        self.assertIn(original, self.tasks(ref), 'Integration must not bypass completed-task archival')
        with notes.db() as con:
            notes.archive_completed(con, '2026-12-01')
        self.assertNotIn(original, self.tasks(ref))
        with notes.db() as con:
            archived = con.execute('SELECT task FROM finished_tasks WHERE id=?', (original['id'],)).fetchone()
        self.assertEqual(json.loads(archived['task']), original)

    def test_manual_edits_survive_period_turnover_and_use_a_visible_slot(self):
        self.day_mock.return_value = '2026-11-30'
        self.send(self.plan(count=4))
        ref = ('planning_lists', 'month')
        row = self.read(ref)
        manual = row['content']['tasks'][0]
        manual['text'] = 'BMT: My deliberately retained monthly task'
        expected = copy.deepcopy(manual)
        self.seed(ref, row['content'], row['revision'] + 1)
        # No intervening sync: turnover itself must discover the manual edit.
        self.day_mock.return_value = '2026-12-01'
        result = self.send(self.plan(count=4))
        self.assertEqual(result.json['periods']['month']['retired'], 3)
        self.assertEqual(result.json['periods']['month']['added'], 3)
        self.assertEqual(result.json['periods']['month']['skipped'], 1)
        self.assertIn(expected, self.tasks(ref))
        self.assertEqual(len(self.tasks(ref)), 4)
        self.assertEqual(self.ledger(expected['id'])['state'], 'manual')
        self.day_mock.return_value = '2027-01-01'
        self.send(self.plan(count=4))
        self.assertIn(expected, self.tasks(ref))
        self.assertEqual(len(self.tasks(ref)), 4)

    def test_finished_archive_tombstone_blocks_recreation(self):
        self.send()
        ref = ('planning_lists', 'week')
        row = self.read(ref)
        done = row['content']['tasks'][0]
        ident = done['id']
        done.update(done=True, completed_on='2026-12-02')
        self.seed(ref, row['content'], row['revision'] + 1)
        self.day_mock.return_value = '2026-12-03'
        with notes.db() as con:
            notes.archive_completed(con, '2026-12-03')
        response = self.client.put('/api/finished/' + ident + '/delete', headers=self.headers)
        self.assertEqual(response.status_code, 200)
        self.send()
        self.assertNotIn(ident, [task['id'] for task in self.tasks(ref)])
        self.assertEqual(self.ledger(ident)['state'], 'completed')

    def test_cap_respects_manually_moved_in_managed_tasks(self):
        self.send(self.plan(count=4))
        week = self.read(('planning_lists', 'week'))
        for task in list(week['content']['tasks']):
            response = self.client.put('/api/tasks/move', json={'task_id': task['id'], 'revision': week['revision'],
                'source': {'list': 'week'}, 'target': {'list': 'days', 'date': '2026-12-04'}}, headers=self.headers)
            self.assertEqual(response.status_code, 200, response.json)
            week = {'content': response.json['content'], 'revision': response.json['revision']}
        self.day_mock.return_value = '2026-12-04'
        result = self.send(self.plan(count=4))
        self.assertEqual(result.json['periods']['today']['added'], 0)
        self.assertEqual(result.json['periods']['today']['skipped'], 4)
        self.assertEqual(len(self.tasks(('days', '2026-12-04'))), 4)

    def test_existing_unowned_id_is_never_adopted_or_edited(self):
        ident = task_id('day', '2026-12-02', 'main')
        personal = {'id': ident, 'text': 'A personal task with a coincident ID', 'done': False}
        self.seed(('days', '2026-12-02'), {'lists': [{'id': 'personal', 'tasks': [personal]}], 'note': 'Keep'}, 4)
        self.send()
        self.assertEqual(self.tasks(('days', '2026-12-02'))[0], personal)
        self.assertEqual(self.ledger(ident)['state'], 'collision')

    def test_concurrent_retries_share_one_schema_and_one_set_of_ids(self):
        barrier = threading.Barrier(2)
        def send(_):
            client = self.make_client()
            barrier.wait(timeout=5)
            response = self.send(self.plan(count=4), client=client)
            return response.status_code, response.json
        with ThreadPoolExecutor(max_workers=2) as workers:
            results = list(workers.map(send, range(2)))
        self.assertTrue(all(status == 200 for status, _ in results), results)
        self.assertEqual(sum(body['added'] for _, body in results), 16)
        self.assertEqual(sum(body['skipped'] for _, body in results), 16)
        self.assertTrue(all(len(self.tasks(ref)) == 4 for ref in self.refs()))

    def test_atomic_failure_rolls_back_tasks_ledger_and_revisions(self):
        self.send()
        before = [self.read(ref) for ref in self.refs()]
        with notes.db() as con:
            old_ledger = [dict(row) for row in con.execute('SELECT * FROM bmt_priority_ledger ORDER BY task_id')]
            con.execute("CREATE TRIGGER fail_bmt BEFORE UPDATE ON planning_lists BEGIN SELECT RAISE(ABORT,'atomic test'); END")
        body = self.plan()
        for value in body['periods'].values():
            value['tasks'][0]['text'] = 'BMT: Changed text for rollback test'
        from mickeys_notes.bmt_priorities import apply_plan
        with self.assertRaises(sqlite3.IntegrityError):
            with notes.db() as con:
                apply_plan(con, body, '2026-12-02')
        self.assertEqual([self.read(ref) for ref in self.refs()], before)
        with notes.db() as con:
            self.assertEqual([dict(row) for row in con.execute('SELECT * FROM bmt_priority_ledger ORDER BY task_id')], old_ledger)

    def test_bad_payloads_and_csrf_cannot_change_notes(self):
        self.assertEqual(self.send(headers={}).status_code, 403)
        cases = [[], {}, {'plan_date': '2026-12-01', 'periods': self.plan()['periods']}]
        for mutate in [
            lambda body: body.update(extra=True),
            lambda body: body['periods'].pop('tomorrow'),
            lambda body: body['periods']['week'].update(period='2026-12-02'),
            lambda body: body['periods']['month'].update(period='2026-11-01'),
            lambda body: body['periods']['today']['tasks'].append({'key': 'other', 'text': 'BMT: Extra'}),
            lambda body: body['periods']['today']['tasks'][1].update(key='main'),
            lambda body: body['periods']['today']['tasks'][0].update(text='Other: Wrong prefix'),
            lambda body: body['periods']['today']['tasks'][0].update(text='BMT: bad\nline'),
            lambda body: body['periods']['today']['tasks'][0].update(text='BMT: ' + 'x' * 500),
            lambda body: body['periods']['today']['tasks'][0].update(done=True),
        ]:
            body = self.plan()
            mutate(body)
            cases.append(body)
        too_many = self.plan(count=4)
        too_many['periods']['today']['tasks'].append({'key': 'extra', 'text': 'BMT: Fifth task'})
        cases.append(too_many)
        for body in cases:
            with self.subTest(body=body):
                self.assertEqual(self.send(body).status_code, 400)
        with notes.db() as con:
            self.assertEqual(con.execute('SELECT COUNT(*) FROM days').fetchone()[0], 0)
        body = self.plan(count=0)
        body['periods']['today']['tasks'] = [{'key': 'main', 'text': 'BMT: Keep calls under <20min and margin >30%'}]
        result = self.send(body)
        self.assertEqual(result.status_code, 200, result.json)
        self.assertEqual(result.json['added'], 1)


if __name__ == '__main__':
    unittest.main()

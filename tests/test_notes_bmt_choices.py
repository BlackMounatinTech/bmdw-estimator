import copy
import json
import sqlite3
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor

import mickeys_notes.app as notes
from mickeys_notes.bmt_priorities import apply_plan
import test_notes_bmt_priorities as fixtures


class BmtChoiceTests(unittest.TestCase):
    setUp = fixtures.BmtPriorityTests.setUp
    tearDown = fixtures.BmtPriorityTests.tearDown
    make_client = fixtures.BmtPriorityTests.make_client
    send = fixtures.BmtPriorityTests.send
    read = fixtures.BmtPriorityTests.read
    seed = fixtures.BmtPriorityTests.seed
    tasks = fixtures.BmtPriorityTests.tasks
    ledger = fixtures.BmtPriorityTests.ledger
    refs = fixtures.BmtPriorityTests.refs
    legacy_plan = fixtures.BmtPriorityTests.plan

    def plan(self, day=None):
        body = self.legacy_plan(day=day, count=0)
        for name, period in body['periods'].items():
            factor = 5 if name == 'week' else 22 if name == 'month' else 1
            options = [{'key': key, 'text': f'{calls * factor} calls, aim for {low * factor}–{high * factor} bookings ({key})',
                        'calls': calls * factor, 'bookings_low': low * factor, 'bookings_high': high * factor}
                       for key, calls, low, high in [('minimum', 150, 5, 7), ('standard', 225, 8, 11), ('maximum', 300, 10, 14)]]
            period['tasks'] = [{'key': 'call_goal', 'text': options[0]['text'], 'options': options, 'selected_option': 'minimum'}]
        return body

    def choices(self, ref):
        return [task for task in self.tasks(ref) if task.get('bmt_priority', {}).get('key') == 'call_goal' and task.get('source') == 'bmt-crm']

    def action_plan(self, day=None):
        body = self.plan(day)
        for name, period in body['periods'].items():
            period['tasks'].append({'key': 'priority_action', 'text': 'Review the best next opportunity for ' + name})
        return body

    def actions(self, ref):
        return [task for task in self.tasks(ref) if task.get('bmt_priority', {}).get('key') == 'priority_action' and task.get('source') == 'bmt-crm']

    def choose(self, ref, selected, done=False, custom_text=None):
        row = self.read(ref)
        tasks = [task for group in row['content']['lists'] for task in group['tasks']] if ref[0] == 'days' else row['content']['tasks']
        task = next(task for task in tasks if task.get('bmt_priority', {}).get('key') == 'call_goal')
        meta = task['bmt_priority']
        meta['selected_option'] = selected
        task['text'] = custom_text or next(option['text'] for option in meta['options'] if option['key'] == selected)
        task['done'] = done
        url = '/api/days/' + ref[1] if ref[0] == 'days' else '/api/lists/' + ref[1]
        response = self.client.put(url, json=row, headers=self.headers)
        self.assertEqual(response.status_code, 200, response.json)
        return self.choices(ref)[0]

    def test_four_active_goals_migrate_to_one_choice_with_exact_ledger_history(self):
        today = ('days', '2026-12-02')
        personal = {'id': 'personal', 'text': 'Keep personal task', 'done': False}
        original = {'lists': [{'id': 'personal', 'tasks': [personal]}], 'note': 'Keep note', 'draft': 'Keep capture', 'extra': {'keep': True}}
        self.seed(today, original, 7)
        self.send(self.legacy_plan(count=4))
        old = {ref: [copy.deepcopy(task) for task in self.tasks(ref) if task.get('source') == 'bmt-crm'] for ref in self.refs()}
        result = self.send()
        self.assertEqual(result.status_code, 200, result.json)
        self.assertEqual((result.json['added'], result.json['retired']), (4, 16))
        for ref in self.refs():
            active = [task for task in self.tasks(ref) if task.get('source') == 'bmt-crm']
            self.assertEqual(len(active), 1)
            self.assertEqual(active[0]['bmt_priority']['key'], 'call_goal')
            self.assertEqual(len(active[0]['bmt_priority']['options']), 3)
            for task in old[ref]:
                record = self.ledger(task['id'])
                self.assertEqual(record['state'], 'expired')
                self.assertEqual(json.loads(record['last_payload']), task)
        saved = self.read(today)['content']
        self.assertEqual(saved['lists'][0], original['lists'][0])
        self.assertNotIn('taskOrder', saved)
        for key in ('note', 'draft', 'extra'):
            self.assertEqual(saved[key], original[key])
        snapshot = [self.read(ref) for ref in self.refs()]
        retry = self.send()
        self.assertEqual((retry.json['added'], retry.json['updated'], retry.json['skipped'], retry.json['retired']), (0, 0, 4, 0))
        self.assertEqual([self.read(ref) for ref in self.refs()], snapshot)

    def test_each_choice_saves_independently_in_each_view_and_sync_keeps_selection(self):
        self.send()
        refs = self.refs()
        for index, ref in enumerate(refs):
            for selected in ('standard', 'maximum', 'minimum'):
                task = self.choose(ref, selected)
                self.assertEqual(task['bmt_priority']['selected_option'], selected)
                self.assertEqual(task['text'], next(option['text'] for option in task['bmt_priority']['options'] if option['key'] == selected))
                self.assertEqual(len(self.choices(ref)), 1)
            self.choose(ref, ('standard', 'maximum', 'standard', 'maximum')[index])
        snapshot = [self.read(ref) for ref in refs]
        result = self.send()
        self.assertEqual((result.json['added'], result.json['updated'], result.json['skipped']), (0, 0, 4))
        self.assertEqual([self.read(ref) for ref in refs], snapshot)

    def test_options_can_update_without_resetting_the_selected_target(self):
        self.send()
        ref = ('days', '2026-12-02')
        self.choose(ref, 'maximum')
        body = self.plan()
        option = body['periods']['today']['tasks'][0]['options'][2]
        option.update(text='350 calls, aim for 13–17 bookings (maximum)', calls=350, bookings_low=13, bookings_high=17)
        result = self.send(body)
        self.assertEqual(result.json['updated'], 1)
        task = self.choices(ref)[0]
        self.assertEqual(task['bmt_priority']['selected_option'], 'maximum')
        self.assertEqual(task['text'], option['text'])

    def test_completed_manual_deleted_and_moved_choices_are_protected(self):
        self.send()
        today, tomorrow, week, month = self.refs()
        completed = self.choose(today, 'standard', done=True)
        manual = self.choose(month, 'maximum', custom_text='My chosen wording remains intact')
        row = self.read(tomorrow)
        deleted = self.choices(tomorrow)[0]
        for group in row['content']['lists']:
            group['tasks'] = [task for task in group['tasks'] if task['id'] != deleted['id']]
        response = self.client.put('/api/days/' + tomorrow[1], json=row, headers=self.headers)
        self.assertEqual(response.status_code, 200)
        moved = self.choices(week)[0]
        response = self.client.put('/api/tasks/move', json={'task_id': moved['id'], 'revision': self.read(week)['revision'],
            'source': {'list': 'week'}, 'target': {'list': 'quarter'}}, headers=self.headers)
        self.assertEqual(response.status_code, 200, response.json)
        self.send()
        self.assertEqual(self.choices(today), [completed])
        self.assertEqual(self.choices(month), [manual])
        self.assertEqual(self.choices(tomorrow), [])
        self.assertEqual(self.choices(week), [])
        self.assertEqual(self.choices(('planning_lists', 'quarter')), [moved])
        for ident, state in [(completed['id'], 'completed'), (manual['id'], 'manual'), (deleted['id'], 'deleted'), (moved['id'], 'moved')]:
            self.assertEqual(self.ledger(ident)['state'], state)

    def test_legacy_migration_keeps_completed_edited_and_moved_old_rows(self):
        self.send(self.legacy_plan(count=4))
        ref = ('days', '2026-12-02')
        row = self.read(ref)
        old = row['content']['lists'][0]['tasks']
        old[0].update(done=True, completed_on='2026-12-02')
        old[1]['text'] = 'BMT: My deliberately edited legacy target'
        completed, manual, moved = copy.deepcopy(old[:3])
        self.seed(ref, row['content'], row['revision'] + 1)
        response = self.client.put('/api/tasks/move', json={'task_id': moved['id'], 'revision': self.read(ref)['revision'],
            'source': {'list': 'days', 'date': ref[1]}, 'target': {'list': 'quarter'}}, headers=self.headers)
        self.assertEqual(response.status_code, 200, response.json)
        result = self.send()
        self.assertEqual(result.json['periods']['today']['retired'], 1)
        self.assertIn(completed, self.tasks(ref))
        self.assertIn(manual, self.tasks(ref))
        self.assertEqual(len(self.choices(ref)), 1)
        self.assertEqual(self.tasks(('planning_lists', 'quarter')), [moved])

    def test_tomorrow_choice_keeps_its_uuid_and_selection_when_it_becomes_today(self):
        self.send()
        tomorrow = ('days', '2026-12-03')
        selected = self.choose(tomorrow, 'maximum')
        self.day_mock.return_value = '2026-12-03'
        result = self.send()
        self.assertEqual(result.json['periods']['today']['added'], 0)
        self.assertEqual(self.choices(tomorrow), [selected])
        self.assertEqual(result.json['periods']['tomorrow']['added'], 1)

    def test_one_unfinished_choice_rolls_over_once_without_option_tasks(self):
        self.day_mock.return_value = '2026-12-01'
        self.send()
        ref = ('days', '2026-12-01')
        selected = self.choose(ref, 'standard')
        snapshot = self.read(ref)
        with notes.db() as con:
            notes.carry_over(con, '2026-12-02')
            notes.carry_over(con, '2026-12-02')
        self.assertEqual(self.read(ref), snapshot)
        self.assertEqual(self.tasks(('planning_lists', 'unfinished')), [selected])

    def test_selected_choice_retires_normally_at_new_month_without_becoming_a_manual_edit(self):
        self.day_mock.return_value = '2026-11-30'
        self.send()
        ref = ('planning_lists', 'month')
        old = self.choose(ref, 'maximum')
        self.day_mock.return_value = '2026-12-01'
        result = self.send()
        self.assertEqual(result.json['periods']['month']['retired'], 1)
        self.assertEqual(len(self.choices(ref)), 1)
        self.assertNotEqual(self.choices(ref)[0]['id'], old['id'])
        self.assertEqual(self.ledger(old['id'])['state'], 'expired')
        self.assertEqual(json.loads(self.ledger(old['id'])['last_payload']), old)

    def test_different_target_after_completion_reopens_only_the_present_unchecked_choice(self):
        self.day_mock.return_value = '2026-11-30'
        self.send()
        ref = ('planning_lists', 'month')
        completed = self.choose(ref, 'minimum', done=True)
        self.send()
        self.assertEqual(self.ledger(completed['id'])['state'], 'completed')
        changed = self.choose(ref, 'maximum', done=False)
        self.assertFalse(changed['done'])
        self.assertNotIn('completed_on', changed)
        self.day_mock.return_value = '2026-12-01'
        result = self.send()
        self.assertEqual(result.json['periods']['month']['retired'], 1)
        self.assertEqual(result.json['periods']['month']['added'], 1)
        self.assertEqual(len(self.choices(ref)), 1)
        self.assertEqual(self.ledger(completed['id'])['state'], 'expired')
        self.assertEqual(json.loads(self.ledger(completed['id'])['last_payload']), changed)

    def test_choice_migration_rolls_back_legacy_retirement_if_any_target_write_fails(self):
        self.send(self.legacy_plan(count=4))
        before = [self.read(ref) for ref in self.refs()]
        with notes.db() as con:
            old_ledger = [dict(row) for row in con.execute('SELECT * FROM bmt_priority_ledger ORDER BY task_id')]
            con.execute("CREATE TRIGGER fail_choices BEFORE UPDATE ON planning_lists BEGIN SELECT RAISE(ABORT,'choice rollback test'); END")
        with self.assertRaises(sqlite3.IntegrityError):
            with notes.db() as con:
                apply_plan(con, self.plan(), self.day_mock.return_value)
        self.assertEqual([self.read(ref) for ref in self.refs()], before)
        with notes.db() as con:
            self.assertEqual([dict(row) for row in con.execute('SELECT * FROM bmt_priority_ledger ORDER BY task_id')], old_ledger)

    def test_choice_validation_bounds_and_invalid_autosave_leave_data_intact(self):
        mutators = [
            lambda task: task.update(selected_option='unknown'),
            lambda task: task.update(text='Does not match selected option'),
            lambda task: task['options'].append(copy.deepcopy(task['options'][0])),
            lambda task: task['options'][1].update(key='minimum'),
            lambda task: task['options'][0].update(calls=True),
            lambda task: task['options'][0].update(calls=-1),
            lambda task: task['options'][0].update(calls=3100001),
            lambda task: task['options'][0].update(bookings_low=8, bookings_high=7),
            lambda task: task['options'][0].update(bookings_high=151),
            lambda task: task['options'][0].update(extra='unknown'),
            lambda task: task['options'][0].update(text='bad\nline'),
        ]
        for mutate in mutators:
            body = self.plan()
            mutate(body['periods']['today']['tasks'][0])
            self.assertEqual(self.send(body).status_code, 400)
        body = self.plan()
        body['periods']['today']['tasks'].append({'key': 'main', 'text': 'BMT: Legacy mixed in'})
        self.assertEqual(self.send(body).status_code, 400)
        boundary = self.plan()
        option = boundary['periods']['month']['tasks'][0]['options'][2]
        option.update(calls=3100000, bookings_low=0, bookings_high=3100000)
        self.assertEqual(self.send(boundary).status_code, 200)
        ref = ('days', '2026-12-02')
        before = self.read(ref)
        row = copy.deepcopy(before)
        row['content']['lists'][0]['tasks'][0]['bmt_priority']['selected_option'] = 'invalid'
        response = self.client.put('/api/days/' + ref[1], json=row, headers=self.headers)
        self.assertEqual(response.status_code, 400)
        self.assertEqual(self.read(ref), before)

    def test_concurrent_choice_migration_is_atomic_and_idempotent(self):
        self.send(self.legacy_plan(count=4))
        barrier = threading.Barrier(2)
        def sync(_):
            client = self.make_client()
            barrier.wait(timeout=5)
            response = self.send(client=client)
            return response.status_code, response.json
        with ThreadPoolExecutor(max_workers=2) as workers:
            results = list(workers.map(sync, range(2)))
        self.assertTrue(all(status == 200 for status, _ in results), results)
        self.assertEqual(sum(body['added'] for _, body in results), 4)
        self.assertEqual(sum(body['retired'] for _, body in results), 16)
        self.assertTrue(all(len(self.choices(ref)) == 1 for ref in self.refs()))

    def test_action_sync_and_updates_use_stable_ids_without_counting_against_choices(self):
        self.send()
        ref = ('days', '2026-12-02')
        selected = self.choose(ref, 'maximum')
        result = self.send(self.action_plan())
        self.assertEqual((result.json['added'], result.json['skipped']), (4, 4))
        for target in self.refs():
            self.assertEqual(len(self.choices(target)), 1)
            self.assertEqual(len(self.actions(target)), 1)
        self.assertEqual(self.choices(ref), [selected])
        before = self.actions(ref)[0]
        body = self.action_plan()
        body['periods']['today']['tasks'][1]['text'] = 'Review the booked call and keep it under <20 minutes'
        result = self.send(body)
        self.assertEqual((result.json['added'], result.json['updated'], result.json['skipped']), (0, 1, 7))
        self.assertEqual(self.actions(ref)[0]['id'], before['id'])
        self.assertEqual(self.actions(ref)[0]['text'], body['periods']['today']['tasks'][1]['text'])
        snapshot = [self.read(target) for target in self.refs()]
        result = self.send(body)
        self.assertEqual((result.json['added'], result.json['updated'], result.json['skipped']), (0, 0, 8))
        self.assertEqual([self.read(target) for target in self.refs()], snapshot)

    def test_omitted_action_is_retired_once_and_delayed_payload_cannot_resurrect_it(self):
        self.send(self.action_plan())
        old = {ref: self.actions(ref)[0] for ref in self.refs()}
        result = self.send()
        self.assertEqual(result.json['retired'], 4)
        for ref, action in old.items():
            self.assertEqual(self.actions(ref), [])
            self.assertEqual(len(self.choices(ref)), 1)
            entry = self.ledger(action['id'])
            self.assertEqual(entry['state'], 'expired')
            self.assertEqual(json.loads(entry['last_payload']), action)
        snapshot = [self.read(ref) for ref in self.refs()]
        self.assertEqual(self.send().json['retired'], 0)
        delayed = self.send(self.action_plan())
        self.assertEqual((delayed.json['added'], delayed.json['updated'], delayed.json['skipped']), (0, 0, 8))
        self.assertEqual([self.read(ref) for ref in self.refs()], snapshot)

    def test_completed_manual_moved_and_deleted_actions_are_not_retired_or_recreated(self):
        self.send(self.action_plan())
        today, tomorrow, week, month = self.refs()
        snapshots = {}
        for ref, field in [(today, 'done'), (tomorrow, 'text')]:
            row = self.read(ref)
            tasks = [task for group in row['content']['lists'] for task in group['tasks']]
            action = next(task for task in tasks if task['bmt_priority']['key'] == 'priority_action')
            action[field] = True if field == 'done' else 'My edited action must remain'
            response = self.client.put('/api/days/' + ref[1], json=row, headers=self.headers)
            self.assertEqual(response.status_code, 200, response.json)
            snapshots[ref] = self.actions(ref)[0]
        moved = self.actions(week)[0]
        response = self.client.put('/api/tasks/move', json={'task_id': moved['id'], 'revision': self.read(week)['revision'],
            'source': {'list': 'week'}, 'target': {'list': 'quarter'}}, headers=self.headers)
        self.assertEqual(response.status_code, 200, response.json)
        deleted = self.actions(month)[0]
        row = self.read(month)
        row['content']['tasks'] = [task for task in row['content']['tasks'] if task['id'] != deleted['id']]
        self.assertEqual(self.client.put('/api/lists/month', json=row, headers=self.headers).status_code, 200)
        self.assertEqual(self.send().json['retired'], 0)
        self.assertEqual(self.actions(today), [snapshots[today]])
        self.assertEqual(self.actions(tomorrow), [snapshots[tomorrow]])
        self.assertEqual(self.actions(week), [])
        self.assertEqual(self.actions(month), [])
        self.assertEqual(self.actions(('planning_lists', 'quarter')), [moved])
        for _ in range(2):
            result = self.send(self.action_plan())
            self.assertEqual((result.json['added'], result.json['updated']), (0, 0))
        for action, state in [(snapshots[today], 'completed'), (snapshots[tomorrow], 'manual'), (moved, 'moved'), (deleted, 'deleted')]:
            self.assertEqual(self.ledger(action['id'])['state'], state)

    def test_moved_in_action_uses_only_the_action_slot_and_never_blocks_a_call_goal(self):
        self.send(self.action_plan())
        ref = ('planning_lists', 'week')
        moved = self.actions(ref)[0]
        response = self.client.put('/api/tasks/move', json={'task_id': moved['id'], 'revision': self.read(ref)['revision'],
            'source': {'list': 'week'}, 'target': {'list': 'days', 'date': '2026-12-04'}}, headers=self.headers)
        self.assertEqual(response.status_code, 200, response.json)
        self.day_mock.return_value = '2026-12-04'
        result = self.send(self.action_plan())
        today = ('days', '2026-12-04')
        self.assertEqual(result.json['periods']['today']['added'], 1)
        self.assertEqual(result.json['periods']['today']['skipped'], 1)
        self.assertEqual(len(self.choices(today)), 1)
        self.assertEqual(self.actions(today), [moved])

    def test_action_has_same_uuid_when_tomorrow_becomes_today(self):
        self.send(self.action_plan())
        ref = ('days', '2026-12-03')
        original = self.actions(ref)[0]
        self.day_mock.return_value = '2026-12-03'
        result = self.send(self.action_plan())
        self.assertEqual(result.json['periods']['today']['added'], 0)
        self.assertEqual(len(self.actions(ref)), 1)
        self.assertEqual(self.actions(ref)[0]['id'], original['id'])

    def test_action_payload_rejects_duplicates_unknowns_legacy_mixing_and_invalid_text(self):
        self.send()
        snapshot = [self.read(ref) for ref in self.refs()]
        cases = []
        body = self.action_plan()
        body['periods']['today']['tasks'] = [body['periods']['today']['tasks'][1]]
        cases.append(body)
        for extra in [
                {'key': 'priority_action', 'text': 'Duplicate action'},
                {'key': 'main', 'text': 'BMT: Mixed legacy goal'},
                {'key': 'unknown', 'text': 'Unknown action'}]:
            body = self.action_plan()
            body['periods']['today']['tasks'].append(extra)
            cases.append(body)
        body = self.plan()
        body['periods']['today']['tasks'].append(copy.deepcopy(body['periods']['today']['tasks'][0]))
        cases.append(body)
        for text in ['', '  leading space', 'bad\nline', 'x' * 501, 123]:
            body = self.action_plan()
            body['periods']['today']['tasks'][1]['text'] = text
            cases.append(body)
        body = self.action_plan()
        body['periods']['today']['tasks'][1]['extra'] = True
        cases.append(body)
        for body in cases:
            self.assertEqual(self.send(body).status_code, 400)
        self.assertEqual([self.read(ref) for ref in self.refs()], snapshot)

    def test_valid_goal_and_action_are_prevalidated_before_a_later_invalid_period_writes_anything(self):
        body = self.action_plan()
        body['periods']['tomorrow']['period'] = 'invalid'
        result = self.send(body)
        self.assertEqual(result.status_code, 400)
        self.assertEqual(result.json['error'], 'Use the actual date, Monday or first day of the month for each period.')
        with notes.db() as con:
            self.assertEqual(con.execute('SELECT COUNT(*) FROM days').fetchone()[0], 0)
            self.assertIsNone(con.execute("SELECT 1 FROM sqlite_master WHERE name='bmt_priority_ledger'").fetchone())

    def test_action_first_payload_still_creates_an_independent_call_goal_slot(self):
        body = self.action_plan()
        for period in body['periods'].values():
            period['tasks'].reverse()
        result = self.send(body)
        self.assertEqual(result.status_code, 200, result.json)
        self.assertEqual(result.json['added'], 8)
        for ref in self.refs():
            self.assertEqual(len(self.choices(ref)), 1)
            self.assertEqual(len(self.actions(ref)), 1)


if __name__ == '__main__':
    unittest.main()

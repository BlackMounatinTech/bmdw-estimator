"""Idempotent BMT-owned priorities; personal task identity and content stay intact."""
import json
import re
import uuid
from datetime import date, datetime, timedelta, timezone

PERIODS = ('today', 'tomorrow', 'week', 'month')
LEDGER = 'bmt_priority_ledger'
MAX_TEXT = 500
TASK_KEYS = ('main', 'main_max', 'support', 'support_max')
MAX_TASKS = len(TASK_KEYS)
OPTION_KEYS = ('minimum', 'standard', 'maximum')
MAX_CALLS = 3100000


def _plain_text(text):
    return (isinstance(text, str) and 1 <= len(text) <= MAX_TEXT and text == text.strip()
            and not re.search(r'[\x00-\x1f\x7f]', text))


def validate_options(options, selected):
    if not isinstance(options, list) or not 1 <= len(options) <= 3:
        raise ValueError('Choose one to three call-goal options.')
    seen, clean = set(), []
    for option in options:
        if not isinstance(option, dict) or set(option) != {'key', 'text', 'calls', 'bookings_low', 'bookings_high'}:
            raise ValueError('Check the call-goal option fields.')
        key = option['key']
        if not isinstance(key, str) or key not in OPTION_KEYS or key in seen or not _plain_text(option['text']):
            raise ValueError('Use each known call-goal option once with a short description.')
        calls, low, high = option['calls'], option['bookings_low'], option['bookings_high']
        if (any(type(number) is not int for number in (calls, low, high))
                or not 0 <= low <= high <= calls <= MAX_CALLS):
            raise ValueError('Use whole, nonnegative call and booking ranges, with bookings no greater than calls.')
        seen.add(key)
        clean.append(dict(option))
    if not isinstance(selected, str) or selected not in seen:
        raise ValueError('Select one of the supplied call-goal options.')
    return clean


def choice_metadata(task):
    """Validate owned choice metadata, without treating an unrelated task as managed."""
    meta = task.get('bmt_priority') if isinstance(task, dict) else None
    if (not isinstance(task, dict) or not isinstance(task.get('id'), str)
            or not task['id'].startswith('bmt-crm-') or task.get('source') != 'bmt-crm'
            or not isinstance(meta, dict) or meta.get('key') != 'call_goal'):
        return None
    horizon, period = meta.get('horizon'), meta.get('period')
    try:
        day = date.fromisoformat(period)
    except (TypeError, ValueError):
        raise ValueError('Check the saved call-goal period.') from None
    if (horizon not in ('day', 'week', 'month') or day.isoformat() != period
            or horizon == 'week' and day.weekday() != 0 or horizon == 'month' and day.day != 1
            or not _plain_text(task.get('text'))):
        raise ValueError('Check the saved call-goal period and text.')
    validate_options(meta.get('options'), meta.get('selected_option'))
    return meta


def _manual(entry, task):
    meta = task.get('bmt_priority', {})
    if (task.get('source') != 'bmt-crm' or not isinstance(meta, dict)
            or (meta.get('horizon'), meta.get('period'), meta.get('key')) != (entry['horizon'], entry['period'], entry['slot'])):
        return True
    if entry['slot'] == 'call_goal':
        try:
            choice = choice_metadata(task)
        except ValueError:
            return True
        return not choice or task['text'] != next(option['text'] for option in choice['options'] if option['key'] == choice['selected_option'])
    return task['text'] != entry['last_applied_text']


def validate(payload, today):
    if not isinstance(payload, dict) or set(payload) != {'plan_date', 'periods'}:
        raise ValueError('Provide the plan date and exactly four priority periods.')
    try:
        local = date.fromisoformat(today)
        plan = date.fromisoformat(payload['plan_date'])
    except (TypeError, ValueError):
        raise ValueError('Choose a valid local plan date.') from None
    if plan.isoformat() != payload['plan_date'] or plan != local:
        raise ValueError('Generate a new plan for the current local date.')
    periods = payload['periods']
    if not isinstance(periods, dict) or set(periods) != set(PERIODS):
        raise ValueError('Include Today, Tomorrow, This Week and This Month exactly once.')
    expected = {'today': local, 'tomorrow': local + timedelta(days=1),
                'week': local - timedelta(days=local.weekday()), 'month': local.replace(day=1)}
    clean = {}
    for name in PERIODS:
        value = periods[name]
        if not isinstance(value, dict) or set(value) != {'period', 'tasks'} or value['period'] != expected[name].isoformat():
            raise ValueError('Use the actual date, Monday or first day of the month for each period.')
        tasks = value['tasks']
        if not isinstance(tasks, list) or len(tasks) > MAX_TASKS:
            raise ValueError('Keep at most four BMT priorities in each period.')
        new_mode = any(isinstance(task, dict) and task.get('key') in ('call_goal', 'priority_action') for task in tasks)
        if new_mode:
            keys = [task.get('key') for task in tasks if isinstance(task, dict)]
            if (len(keys) != len(tasks) or len(keys) > 2
                    or any(not isinstance(key, str) or key not in ('call_goal', 'priority_action') for key in keys)
                    or len(set(keys)) != len(keys) or 'call_goal' not in keys):
                raise ValueError('Use one call goal with at most one priority action, without legacy goals.')
        seen, items = set(), []
        for task in tasks:
            if not isinstance(task, dict):
                raise ValueError('Check the priority fields.')
            if task.get('key') == 'call_goal':
                if set(task) != {'key', 'text', 'options', 'selected_option'}:
                    raise ValueError('Check the call-goal fields.')
                options = validate_options(task['options'], task['selected_option'])
                if not _plain_text(task['text']) or task['text'] != next(option['text'] for option in options if option['key'] == task['selected_option']):
                    raise ValueError('The call-goal description must match its selected option.')
                items.append(dict(task, options=options))
                continue
            if task.get('key') == 'priority_action':
                if set(task) != {'key', 'text'} or not _plain_text(task['text']):
                    raise ValueError('Use one short line of plain text for the priority action.')
                items.append(dict(task))
                continue
            if set(task) != {'key', 'text'}:
                raise ValueError('Each priority needs only its stable key and text.')
            key, text = task['key'], task['text']
            if not isinstance(key, str) or key not in TASK_KEYS or key in seen:
                raise ValueError('Use main, main_max, support and support_max at most once in each period.')
            if (not isinstance(text, str) or not 6 <= len(text) <= MAX_TEXT
                    or text != text.strip() or not text.startswith('BMT: ')
                    or not text[5:].strip() or re.search(r'[\x00-\x1f\x7f]', text)):
                raise ValueError('Use one line of plain text starting BMT: and no more than 500 characters.')
            seen.add(key)
            items.append({'key': key, 'text': text})
        clean[name] = {'period': value['period'], 'tasks': items}
    return clean


def task_id(horizon, period, key):
    # Today and Tomorrow are two views of the SAME dated list, not two namespaces.
    value = 'https://blackmountaintechnologies.ca/notes/bmt/' + horizon + '/' + period + '/' + key
    return 'bmt-crm-' + uuid.uuid5(uuid.NAMESPACE_URL, value).hex


def _schema(con):
    con.execute('CREATE TABLE IF NOT EXISTS general (id INTEGER PRIMARY KEY CHECK(id=1), content TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0)')
    con.execute('CREATE TABLE IF NOT EXISTS planning_lists (id TEXT PRIMARY KEY, content TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0)')
    con.execute('''CREATE TABLE IF NOT EXISTS bmt_priority_ledger (
        task_id TEXT PRIMARY KEY, horizon TEXT NOT NULL, period TEXT NOT NULL, slot TEXT NOT NULL,
        list_type TEXT NOT NULL, list_key TEXT NOT NULL, state TEXT NOT NULL,
        original_text TEXT NOT NULL, last_generated_text TEXT NOT NULL, last_applied_text TEXT NOT NULL,
        last_payload TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, retired_at TEXT,
        UNIQUE(horizon, period, slot))''')


def _tasks(ref, content):
    if ref[0] == 'days':
        return [task for group in content.get('lists', []) for task in group.get('tasks', [])]
    return content.get('tasks', [])


def apply_plan(con, payload, today):
    """Caller owns the connection context/commit. All changes share one write lock."""
    periods = validate(payload, today)
    if not con.in_transaction:
        con.execute('BEGIN IMMEDIATE')
    _schema(con)
    now = datetime.now(timezone.utc).isoformat(timespec='seconds')
    documents = {}
    for table, column in (('days', 'day'), ('general', 'id'), ('planning_lists', 'id')):
        for row in con.execute('SELECT ' + column + ',content,revision FROM ' + table):
            ref = (table, str(row[column]))
            documents[ref] = {'content': json.loads(row['content']), 'revision': row['revision'], 'dirty': False}
    ledger = {row['task_id']: dict(row) for row in con.execute('SELECT * FROM ' + LEDGER)}
    archived = set()
    if con.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='finished_tasks'").fetchone():
        # Include deleted archive entries: their tombstones intentionally prevent resurrection.
        archived = {row['id'] for row in con.execute('SELECT id FROM finished_tasks')}

    def document(ref):
        if ref not in documents:
            content = {'lists': [], 'note': ''} if ref[0] == 'days' else {'tasks': [], 'draft': ''}
            documents[ref] = {'content': content, 'revision': 0, 'dirty': False}
        return documents[ref]

    def locations(ident):
        return [(ref, task) for ref, doc in documents.items()
                for task in _tasks(ref, doc['content']) if task.get('id') == ident]

    def remove(ref, ident):
        doc = document(ref)
        if ref[0] == 'days':
            for group in doc['content']['lists']:
                group['tasks'] = [task for task in group['tasks'] if task['id'] != ident]
            if 'taskOrder' in doc['content']:
                doc['content']['taskOrder'] = [key for key in doc['content']['taskOrder'] if key != ident]
        else:
            doc['content']['tasks'] = [task for task in doc['content']['tasks'] if task['id'] != ident]
        doc['dirty'] = True

    def record(entry, state, task=None, generated=None, applied=None, retired=False):
        entry.update(state=state, updated_at=now)
        if task is not None:
            entry['last_payload'] = json.dumps(task, ensure_ascii=False)
        if generated is not None:
            entry['last_generated_text'] = generated
        if applied is not None:
            entry['last_applied_text'] = applied
        if retired:
            entry['retired_at'] = now
        con.execute('''INSERT INTO bmt_priority_ledger VALUES (
            :task_id,:horizon,:period,:slot,:list_type,:list_key,:state,:original_text,
            :last_generated_text,:last_applied_text,:last_payload,:created_at,:updated_at,:retired_at)
            ON CONFLICT(task_id) DO UPDATE SET state=excluded.state,
            last_generated_text=excluded.last_generated_text,last_applied_text=excluded.last_applied_text,
            last_payload=excluded.last_payload,updated_at=excluded.updated_at,retired_at=excluded.retired_at''', entry)
        ledger[entry['task_id']] = entry

    counts = {name: {'period': value['period'], 'added': 0, 'updated': 0, 'skipped': 0, 'retired': 0}
              for name, value in periods.items()}
    # Explicitly undoing a completed choice (including selecting a new target)
    # reopens that existing task. It never recreates an archived or absent task.
    for entry in list(ledger.values()):
        if entry['slot'] != 'call_goal' or entry['state'] != 'completed' or entry['task_id'] in archived:
            continue
        ref = (entry['list_type'], entry['list_key'])
        current = next((task for place, task in locations(entry['task_id']) if place == ref), None)
        if current is not None and not current.get('done') and not _manual(entry, current):
            record(entry, 'active', current, applied=current['text'])
    # Only obsolete, unfinished BMT entries still in their original shared list expire.
    # A manual move or completion remains the user's choice and keeps its own lifecycle.
    for entry in list(ledger.values()):
        horizon = entry['horizon']
        if horizon not in ('week', 'month') or entry['period'] >= periods[horizon]['period']:
            continue
        if entry['state'] != 'active':
            continue
        ref = (entry['list_type'], entry['list_key'])
        found = locations(entry['task_id'])
        target = next((task for place, task in found if place == ref), None)
        if entry['task_id'] in archived:
            record(entry, 'completed')
        elif target is None:
            record(entry, 'moved' if found else 'deleted', found[0][1] if found else None)
        elif target.get('done'):
            record(entry, 'completed', target)
        elif _manual(entry, target):
            record(entry, 'manual', target)
        else:
            remove(ref, entry['task_id'])
            record(entry, 'expired', target, retired=True)
            counts[horizon]['retired'] += 1

    for name, value in periods.items():
        horizon = 'day' if name in ('today', 'tomorrow') else name
        ref = ('days', value['period']) if horizon == 'day' else ('planning_lists', name)
        doc = document(ref)
        requested = {task['key'] for task in value['tasks']}
        for old in list(ledger.values()):
            retire_legacy = 'call_goal' in requested and old['slot'] in TASK_KEYS
            retire_action = 'priority_action' not in requested and old['slot'] == 'priority_action'
            if ((old['horizon'], old['period'], old['list_type'], old['list_key']) != (horizon, value['period'], ref[0], ref[1])
                    or not (retire_legacy or retire_action) or old['state'] != 'active'):
                continue
            found = locations(old['task_id'])
            previous = next((task for place, task in found if place == ref), None)
            if old['task_id'] in archived:
                record(old, 'completed')
            elif previous is None:
                record(old, 'moved' if found else 'deleted', found[0][1] if found else None)
            elif previous.get('done'):
                record(old, 'completed', previous)
            elif _manual(old, previous):
                record(old, 'manual', previous)
            else:
                remove(ref, old['task_id'])
                record(old, 'expired', previous, retired=True)
                counts[name]['retired'] += 1
        for wanted in value['tasks']:
            ident = task_id(horizon, value['period'], wanted['key'])
            entry, found = ledger.get(ident), locations(ident)
            task = next((item for place, item in found if place == ref), None)
            if entry is None:
                # Never adopt an unrelated existing task, even in the unlikely ID-collision case.
                state = 'collision' if found or ident in archived else 'active'
                entry = dict(task_id=ident, horizon=horizon, period=value['period'], slot=wanted['key'],
                             list_type=ref[0], list_key=ref[1], state=state, original_text=wanted['text'],
                             last_generated_text=wanted['text'], last_applied_text=wanted['text'],
                             last_payload='{}', created_at=now, updated_at=now, retired_at=None)
                if state == 'collision':
                    record(entry, state, found[0][1] if found else None)
                    counts[name]['skipped'] += 1
                    continue
                choice_goal = wanted['key'] == 'call_goal'
                limited_slot = wanted['key'] if wanted['key'] in ('call_goal', 'priority_action') else None
                occupied = sum(1 for item in _tasks(ref, doc['content']) if item.get('id') in ledger and not item.get('done')
                               and (limited_slot is None or ledger[item['id']]['slot'] == limited_slot))
                if occupied >= (1 if limited_slot is not None else MAX_TASKS):
                    # A moved-in managed task uses a slot; do not displace it or personal tasks.
                    counts[name]['skipped'] += 1
                    continue
                task = {'id': ident, 'text': wanted['text'], 'done': False, 'source': 'bmt-crm',
                        'bmt_priority': {'period': value['period'], 'horizon': horizon, 'key': wanted['key']}}
                if choice_goal:
                    task['bmt_priority'].update(options=wanted['options'], selected_option=wanted['selected_option'])
                minimum_id = task_id(horizon, value['period'], wanted['key'].removesuffix('_max')) if wanted['key'].endswith('_max') else None
                def is_minimum(item):
                    return (item.get('id') == minimum_id and item.get('source') == 'bmt-crm'
                            and item.get('bmt_priority') == {'period': value['period'], 'horizon': horizon, 'key': wanted['key'].removesuffix('_max')})
                def insert(items):
                    paired = next((index for index, item in enumerate(items) if minimum_id and is_minimum(item)), None)
                    items.insert(len(items) if paired is None else paired + 1, task)
                if horizon == 'day':
                    content = doc['content']
                    group = next((item for item in content['lists'] if minimum_id and any(is_minimum(existing) for existing in item['tasks'])), None)
                    if group is None:
                        group = next((item for item in content['lists'] if item['id'] == 'bmt-priorities-' + value['period']), None)
                    if group is None:
                        group = {'id': 'bmt-priorities-' + value['period'], 'title': 'BMT priorities', 'priority': 'High', 'tasks': []}
                        content['lists'].append(group)
                    insert(group['tasks'])
                    if 'taskOrder' in content:
                        order = list(content['taskOrder'])
                        paired = minimum_id if any(is_minimum(item) for item in _tasks(ref, content)) else None
                        # If MIN already uses natural fallback order, let its new MAX
                        # do the same rather than move MAX ahead of that MIN.
                        if paired is None or paired in order:
                            order.insert(order.index(paired) + 1 if paired in order else len(order), ident)
                        content['taskOrder'] = order
                else:
                    insert(doc['content']['tasks'])
                doc['dirty'] = True
                record(entry, 'active', task)
                counts[name]['added'] += 1
                continue
            if entry['state'] in ('deleted', 'moved', 'expired', 'completed', 'collision'):
                record(entry, entry['state'], generated=wanted['text'])
            elif ident in archived:
                record(entry, 'completed', generated=wanted['text'])
            elif task is None:
                record(entry, 'moved' if found else 'deleted', found[0][1] if found else None, generated=wanted['text'])
            elif task.get('done'):
                record(entry, 'completed', task, generated=wanted['text'])
            elif entry['state'] == 'manual' or _manual(entry, task):
                record(entry, 'manual', task, generated=wanted['text'])
            elif wanted['key'] == 'call_goal':
                selected = task['bmt_priority']['selected_option']
                option = next((item for item in wanted['options'] if item['key'] == selected), None)
                if option is not None:
                    meta = dict(task['bmt_priority'], options=wanted['options'], selected_option=selected)
                    changed = meta != task['bmt_priority'] or task['text'] != option['text']
                    task.update(text=option['text'], bmt_priority=meta)
                    record(entry, 'active', task, generated=option['text'], applied=option['text'])
                    if changed:
                        doc['dirty'] = True
                        counts[name]['updated'] += 1
                        continue
                else:
                    record(entry, 'active', task, generated=wanted['text'])
            elif task['text'] != wanted['text']:
                task['text'] = wanted['text']
                doc['dirty'] = True
                record(entry, 'active', task, generated=wanted['text'], applied=wanted['text'])
                counts[name]['updated'] += 1
                continue
            else:
                record(entry, 'active', task, generated=wanted['text'])
            counts[name]['skipped'] += 1

    for (table, key), doc in documents.items():
        if not doc['dirty']:
            continue
        column = 'day' if table == 'days' else 'id'
        text = json.dumps(doc['content'], ensure_ascii=False)
        con.execute('INSERT OR IGNORE INTO ' + table + ' (' + column + ',content,revision) VALUES (?,?,0)', (key, text))
        con.execute('UPDATE ' + table + ' SET content=?,revision=revision+1 WHERE ' + column + '=?', (text, key))
    return {'ok': True, 'plan_date': today,
            **{key: sum(value[key] for value in counts.values()) for key in ('added', 'updated', 'skipped', 'retired')},
            'periods': counts}

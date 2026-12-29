#!/usr/bin/env python3
"""Digest of the Claude Code sessions active in one time range, for the brief's recent-work section.

Usage: recent-work-digest.py <start-iso> <end-iso> [projects-dir]
  start-iso, end-iso  ISO 8601 with an offset (Z allowed), start before end; the range is
                      start-inclusive, end-exclusive.
  projects-dir        default: $CLAUDE_CONFIG_DIR/projects, else ~/.claude/projects.
Exit 2 on bad arguments, with this text on stderr; exit 3 when projects-dir cannot be read or holds
no transcripts.

Prints JSON Lines: the first line {"range", "summary"}, then one object per session, in order of
its first activity. Times are ISO 8601 to the second, in this machine's local zone. The digest
carries records with their provenance and judges nothing. Each session:
  session, cwds    its id and the working directories its transcript records in range
  branches         the git branches (gitBranch) its transcript records in range, as recorded
  names            [{name, kind}] its titles and agent names before the range end, as recorded
  derived          [{via, id}] the sessions it derives from directly (launch, subprocess, fork,
                   compact, ...); parent is its launch or subprocess source
  first, last      its earliest and latest activity in range, its subagents' included
  first_prompt     the provenance of its first prompt where that prompt came before the range
                   end, in range or not, without text
  user_turns       turns in range with their provenance, leaving out a turn whose origin or
                   turnOrigin is peer, task-notification or system, a compact summary, a turn
                   marked isMeta other than a scheduled first prompt, and a session's first
                   prompt where it has a launch or subprocess source (that prompt's provenance
                   stays in first_prompt, marked launch_prompt); each text is carried whole.
                   A result answering one of the session's AskUserQuestion calls is a turn
                   marked answer_to, with no text: its answers, each with its question, whether
                   it is an offered option label, and the user's notes apart; no other tool
                   result is read.
                   Provenance is what the record carries: origin and, where set, promptSource,
                   entrypoint, isMeta, turnOrigin, isCompactSummary, isVisibleInTranscriptOnly;
                   and queued (sent mid-turn, with commandMode and humanTurn where recorded).
                   These are the record's fields; they do not establish who wrote a turn.
  prs              pull requests with a pr-link record in range
  calls            mcp__ calls in range (ntfy and Hey Pippy alert tools left out): tool, time and
                   the identifier keys of the input, never its body, result or outcome
  scheduled_fires  its scheduled-task fires in range
  mentions         pull requests and issue keys named in its assistant text in range, and in
                   its first prompt where that prompt has a launch or subprocess source and falls
                   in range: pointers, not attribution
  errors           API error records in range
  closing          its own last assistant text in range, at closing_at: a claim of the session
  missing_sources  sources it may still hold copies of: not found, read in part, or unknown
Entries taken from its subagents carry agent. Records copied from a source session are left out by their uuid.
summary.unreadable counts the files, folders, lines and records that could not be read.
Standard library only. Reads; writes nothing.
"""
import datetime
import json
import os
import re
import sys
import time

PR = re.compile(r'https://github\.com/([\w.-]+/[\w.-]+)/pull/(\d+)')
PR_REF = re.compile(r'(?<![\w./-])([\w.-]+/[\w.-]+)#(\d+)(?![0-9])')
ISSUE = re.compile(r'(?<![A-Za-z0-9_-])([A-Z][A-Z0-9]{1,6})-(\d{1,6})(?![0-9])')
CLOSING_LIMIT = 700
EDGE_VIAS = ('launch', 'subprocess')
NAME_KINDS = {'custom-title': 'customTitle', 'agent-name': 'agentName', 'ai-title': 'aiTitle'}
NOT_THE_USER = ('peer', 'task-notification', 'system')
ID_KEYS = ('id', 'identifier', 'issueId', 'projectId', 'documentId', 'parentId', 'project',
           'page_id', 'page_ids', 'parent', 'channel_id', 'thread_ts', 'message_ts', 'thread_id',
           'threadId', 'draft_id', 'canvas_id', 'slug', 'ref', 'container', 'calendarId', 'eventId',
           'pull_number', 'issue_number', 'owner', 'repo', 'messageId')
ACTIVE_SYSTEM = ('api_error', 'local_command', 'compact_boundary', 'scheduled_task_fire')
PROVENANCE = ('promptSource', 'entrypoint', 'isMeta', 'turnOrigin', 'isCompactSummary',
              'isVisibleInTranscriptOnly')


def parse_time(value):
    """An aware datetime, or None for a value that is not ISO 8601 with an offset."""
    if not isinstance(value, str):
        return None
    try:
        value = re.sub(r'([+-]\d\d)(\d\d)$', r'\1:\2', value.replace('Z', '+00:00'))
        value = re.sub(r'\.(\d+)', lambda m: '.' + (m.group(1) + '000000')[:6], value)
        dt = datetime.datetime.fromisoformat(value)
    except ValueError:
        return None
    return dt if dt.tzinfo else None


def text_of(content):
    """The text of a message, or None for a tool result."""
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        if any(isinstance(x, dict) and x.get('type') == 'tool_result' for x in content):
            return None
        return ' '.join((x.get('text') or '') for x in content
                        if isinstance(x, dict) and x.get('type') == 'text')
    return None


def head_tail(text, limit):
    text = text.strip()
    if len(text) > limit:
        text = text[:limit // 3] + ' … ' + text[-(limit * 2 // 3):]
    return text


def activity(d):
    kind = d.get('type')
    if kind in ('user', 'assistant'):
        return True
    if kind == 'attachment':
        a = d.get('attachment')
        return isinstance(a, dict) and a.get('type') == 'queued_command'
    return kind == 'system' and d.get('subtype') in ACTIVE_SYSTEM


def scalar_id(v):
    return isinstance(v, (str, int)) and not isinstance(v, bool)


def id_value(value):
    if isinstance(value, dict):
        value = {k: v for k, v in value.items()
                 if (k == 'id' or k.endswith('_id')) and scalar_id(v)}
    elif isinstance(value, list):
        value = [v for v in value if scalar_id(v)]
    elif not scalar_id(value):
        return None
    return None if value in ('', [], {}) else value


def id_keys(obj):
    ids = {}
    if isinstance(obj, dict):
        for key in ID_KEYS:
            value = id_value(obj.get(key))
            if value is not None:
                ids[key] = value
    return ids


def tool_call(c):
    """An mcp__ call as {tool, ids?}, ids where its input carries them; nothing else of it is read."""
    name, args = c.get('name') or '', c.get('input')
    if not name.startswith('mcp__') or 'ntfy' in name or name.split('__')[-1].startswith(('heypippy_', 'quipu_')):
        return None
    ids = id_keys(args)
    return {'tool': name, 'ids': ids} if ids else {'tool': name}


def kind_of(origin):
    return origin.get('kind') if isinstance(origin, dict) else origin


def records(paths, bad=None):
    """Records of one session across its files, each uuid once; unparsable lines, a last line
    still being written excepted, and non-string uuids are counted in bad[0] where bad is given."""
    seen = set()
    for path in paths:
        with open(path, encoding='utf-8', errors='replace') as fh:
            for line in fh:
                try:
                    d = json.loads(line)
                except Exception:
                    d = None
                if not isinstance(d, dict):
                    if bad is not None and line.strip() and line.endswith('\n'):
                        bad[0] += 1
                    continue
                uuid = d.get('uuid')
                if uuid is not None and not isinstance(uuid, str):
                    if bad is not None:
                        bad[0] += 1
                    continue
                if uuid:
                    if uuid in seen:
                        continue
                    seen.add(uuid)
                yield d


def in_event_order(recs):
    """Records ordered by their timestamps; one without a timestamp takes the time of the record
    before it in its file, or of the first one after it where none comes before."""
    times = []
    for d, _ in recs:
        ts = parse_time(d.get('timestamp'))
        times.append(ts.timestamp() if ts else None)
    keys, i = [None] * len(recs), 0
    while i < len(recs):
        j = i
        while j < len(recs) and recs[j][1] == recs[i][1]:
            j += 1
        last = next((t for t in times[i:j] if t is not None), float('-inf'))
        for k in range(i, j):
            last = times[k] if times[k] is not None else last
            keys[k] = last
        i = j
    order = sorted(range(len(recs)), key=lambda k: (keys[k], k))
    return [(recs[k][0], keys[k]) for k in order]


def index(sid, paths, bad):
    """The session's derivation sources as (via, id, own), own where the record names the session as
    the one it started; the uuids it holds; whether it was read only in part (an unparsable line or
    no records); and whether a derivation record of it was malformed, which is also counted in
    bad[0]."""
    sources, uuids, damaged, count, malformed = [], set(), [0], 0, False
    for d in records(paths, damaged):
        count += 1
        if d.get('type') == 'derived-from':
            srcs = d.get('sessions')
            if not isinstance(srcs, list):
                srcs = [None]
            for src in srcs:
                if (not isinstance(src, dict) or 'id' not in src
                        or not isinstance(src['id'], (str, type(None)))):
                    bad[0] += 1
                    malformed = True
                    continue
                if src.get('id') != sid and src.get('started') in (None, sid):
                    entry = (src.get('via'), src['id'], src.get('started') == sid)
                    if entry not in sources:
                        sources.append(entry)
        if d.get('uuid'):
            uuids.add(d['uuid'])
    return sources, uuids, bool(damaged[0]) or not count, malformed


def subagent_files(path, sid):
    """The agent-*.jsonl files at any depth under the session's subagents folder beside path; raises
    OSError where that folder, or the session folder holding it, cannot be read or listed."""
    folder = os.path.join(os.path.dirname(path), sid, 'subagents')
    try:
        os.stat(folder)
    except (FileNotFoundError, NotADirectoryError):
        return []
    found, errors = [], []
    for root, _, files in os.walk(folder, onerror=errors.append):
        found += [os.path.join(root, f) for f in files
                  if f.startswith('agent-') and f.endswith('.jsonl')]
    if errors:
        raise errors[0]
    return found


def subagent_uuids(sid, paths):
    """The record uuids of a session's subagent transcripts, which a session derived from it may copy,
    and the count of its subagent folders, files and lines that could not be read."""
    uuids, bad = set(), [0]
    for path in paths:
        try:
            files = subagent_files(path, sid)
        except OSError:
            bad[0] += 1
            continue
        for f in files:
            try:
                for d in records([f], bad):
                    if d.get('uuid'):
                        uuids.add(d['uuid'])
            except Exception:
                bad[0] += 1
    return uuids, bad[0]


def answers_of(d, asked):
    """The answered questions of a result record answering an AskUserQuestion call the session
    issued (its id in asked, with the call's questions), else None; no other tool result is read.
    Each: the question, the answer as recorded, option where every answer part is one of the
    question's offered labels, and the user's notes on it apart."""
    r, content = d.get('toolUseResult'), d.get('message', {}).get('content')
    if not isinstance(r, dict) or not isinstance(r.get('answers'), dict) or not isinstance(content, list):
        return None
    ids = [c.get('tool_use_id') for c in content if isinstance(c, dict) and c.get('type') == 'tool_result']
    call = next((i for i in ids if i in asked), None)
    if call is None:
        return None
    questions = r.get('questions') if isinstance(r.get('questions'), list) else asked[call]
    offered = {}
    for q in questions if isinstance(questions, list) else []:
        if isinstance(q, dict) and isinstance(q.get('question'), str):
            offered[q['question']] = {o.get('label') for o in q.get('options') or []
                                      if isinstance(o, dict) and isinstance(o.get('label'), str)}
    notes = r.get('annotations') if isinstance(r.get('annotations'), dict) else {}
    out = []
    for question, answer in r['answers'].items():
        labels = offered.get(question, set())
        parts = answer if isinstance(answer, list) else [answer]
        if len(parts) == 1 and isinstance(answer, str) and answer not in labels:
            parts = answer.split(', ')
        entry = {'question': question, 'answer': answer,
                 'option': bool(labels) and all(isinstance(x, str) and x in labels for x in parts)}
        note = notes.get(question)
        if isinstance(note, dict) and isinstance(note.get('notes'), str) and note['notes'].strip():
            entry['notes'] = note['notes']
        out.append(entry)
    return out or None


def from_user(d, origin):
    """Not a peer, task-notification or system turn, nor a compact summary."""
    return (origin not in NOT_THE_USER and d.get('turnOrigin') not in NOT_THE_USER
            and not d.get('isCompactSummary'))


def add_mentions(s, body):
    """Pull requests and issue keys a text names, added to the session's mentions as pointers."""
    s['mentions']['prs'].update('{}#{}'.format(r, n) for r, n in PR.findall(body) + PR_REF.findall(body))
    s['mentions']['issues'].update('{}-{}'.format(k, n) for k, n in ISSUE.findall(body))


def candidate(d, text, origin, when):
    """A candidate turn with its provenance; whose words it is stays the reading's judgment."""
    turn = dict(text=text.strip(), at=when, origin=origin)
    for key in PROVENANCE:
        if d.get(key):
            turn[key] = d[key]
    if d.get('promptSource') == 'queued':
        turn['queued'] = True
    return turn


def take_calls(calls, c, when, agent=None):
    call = tool_call(c)
    if call:
        call['at'] = when
        if agent:
            call['agent'] = agent
        calls.append(call)


def api_error(d):
    if d.get('type') == 'system' and d.get('subtype') == 'api_error':
        return 'api_error'
    if d.get('type') == 'assistant' and d.get('isApiErrorMessage'):
        return str(d.get('error') or 'api_error')
    return None


def subagents(s, paths, start, end, at, bounds, copied):
    """The calls, errors and prs of the session's subagents in range, each marked with its agent."""
    seen, folders = set(copied), set()
    for path in paths:
        if os.path.dirname(path) in folders:
            continue
        folders.add(os.path.dirname(path))
        try:
            entries = subagent_files(path, s['session'])
        except OSError:
            s['_unreadable'] += 1
            continue
        for entry in entries:
            try:
                if os.stat(entry).st_mtime < start:
                    continue
                subagent(s, entry, start, end, at, bounds, seen)
            except Exception:
                s['_unreadable'] += 1


def subagent(s, path, start, end, at, bounds, seen):
    """One subagent transcript's calls, errors and prs in range, marked with its agent; a record
    another of the session's subagent files already gave is read once."""
    agent, bad = os.path.basename(path)[len('agent-'):-len('.jsonl')], [0]
    for d in records([path], bad):
        try:
            uuid = d.get('uuid')
            if uuid:
                if uuid in seen:
                    continue
                seen.add(uuid)
            ts = parse_time(d.get('timestamp'))
            if ts is None and (d.get('timestamp') is not None or activity(d)):
                s['_unreadable'] += 1
            t = ts.timestamp() if ts else None
            kind = d.get('type')
            if kind == 'pr-link' and d.get('prRepository') and d.get('prNumber') and t is not None:
                if start <= t < end:
                    s['prs'].add(('{}#{}'.format(d['prRepository'], d['prNumber']), agent))
            if t is None or not start <= t < end:
                continue
            if kind == 'assistant':
                for c in d.get('message', {}).get('content', []) or []:
                    if isinstance(c, dict) and c.get('type') == 'tool_use':
                        take_calls(s['calls'], c, at(t), agent)
            error = api_error(d)
            if error:
                s['errors'].append({'kind': error, 'at': at(t), 'agent': agent})
            if activity(d):
                bounds.append(t)
        except Exception:
            s['_unreadable'] += 1
    s['_unreadable'] += bad[0]


def digest(paths, sid, sources, copied, start, end):
    s = {'session': sid, 'cwds': [], 'branches': [], 'names': [],
         'derived': [{'via': via, 'id': src} for via, src in sources],
         'parent': None, 'first': None, 'last': None,
         'first_prompt': None, 'user_turns': [], 'prs': set(), 'calls': [],
         'mentions': {'prs': set(), 'issues': set()}, 'errors': [], 'scheduled_fires': [],
         'closing': None, 'closing_at': None, '_unreadable': 0}
    launched = any(via in EDGE_VIAS for via, _ in sources)
    for via, src in sources:
        if via in EDGE_VIAS:
            s['parent'] = s['parent'] or src

    def at(t):
        return datetime.datetime.fromtimestamp(t, datetime.timezone.utc).astimezone().isoformat(
            timespec='seconds')

    first_prompt_seen, bounds, bad, recs, asked = False, [], [0], [], {}
    for path in paths:
        recs.extend((d, path) for d in records([path], bad))
    seen = set()
    for d, when in in_event_order(recs):
        uuid = d.get('uuid')
        if uuid:
            if uuid in seen:
                continue
            seen.add(uuid)
        try:
            if d.get('type') == 'derived-from' or d.get('uuid') in copied:
                continue
            kind = d.get('type')
            if kind in NAME_KINDS:
                name = d.get(NAME_KINDS[kind])
                entry = {'name': name, 'kind': kind}
                if when < end and name:
                    if entry in s['names']:
                        s['names'].remove(entry)
                    s['names'].append(entry)
                continue
            ts = parse_time(d.get('timestamp'))
            if ts is None and (d.get('timestamp') is not None or activity(d)):
                s['_unreadable'] += 1
            t = ts.timestamp() if ts else None
            in_range = t is not None and start <= t < end
            if in_range and d.get('cwd') and d['cwd'] not in s['cwds']:
                s['cwds'].append(d['cwd'])
            branch = d.get('gitBranch')
            if in_range and isinstance(branch, str) and branch and branch not in s['branches']:
                s['branches'].append(branch)
            error = api_error(d) if in_range else None
            if kind == 'assistant':
                for c in d.get('message', {}).get('content', []) or []:
                    if (isinstance(c, dict) and c.get('type') == 'tool_use'
                            and c.get('name') == 'AskUserQuestion'):
                        args = c.get('input')
                        asked[c.get('id')] = args.get('questions') if isinstance(args, dict) else None
            if kind == 'pr-link':
                if in_range and d.get('prRepository') and d.get('prNumber'):
                    s['prs'].add(('{}#{}'.format(d['prRepository'], d['prNumber']), None))
            elif kind == 'user':
                text = text_of(d.get('message', {}).get('content'))
                origin = kind_of(d.get('origin'))
                answers = answers_of(d, asked) if text is None else None
                if answers:
                    if in_range and not d.get('isMeta') and from_user(d, origin):
                        turn = candidate(d, '', origin, at(t))
                        del turn['text']
                        turn.update(answer_to='AskUserQuestion', answers=answers)
                        s['user_turns'].append(turn)
                elif text is None or not text.strip():
                    pass
                elif not first_prompt_seen and (not d.get('isMeta') or d.get('turnOrigin') == 'scheduled'):
                    first_prompt_seen = True
                    fp = {'at': at(t) if t is not None else None, 'origin': origin}
                    for key in PROVENANCE:
                        if d.get(key):
                            fp[key] = d[key]
                    if launched:
                        fp['launch_prompt'] = True
                    if t is None or t < end:
                        s['first_prompt'] = fp
                    if in_range and launched:
                        add_mentions(s, text)
                    if in_range and not launched and from_user(d, origin):
                        s['user_turns'].append(candidate(d, text, origin, at(t)))
                elif in_range and not d.get('isMeta') and from_user(d, origin):
                    s['user_turns'].append(candidate(d, text, origin, at(t)))
            elif kind == 'attachment':
                a = d.get('attachment')
                if (in_range and isinstance(a, dict) and a.get('type') == 'queued_command'
                        and not d.get('isMeta') and not a.get('isMeta')):
                    origin = kind_of(a.get('origin'))
                    text = text_of(a.get('prompt'))
                    if text and text.strip() and from_user(a, origin):
                        turn = dict(text=text.strip(), at=at(t), origin=origin, queued=True)
                        for key in ('commandMode', 'humanTurn'):
                            if a.get(key) is not None:
                                turn[key] = a[key]
                        s['user_turns'].append(turn)
            elif kind == 'assistant' and in_range:
                for c in d.get('message', {}).get('content', []) or []:
                    if not isinstance(c, dict):
                        continue
                    if c.get('type') == 'text' and (c.get('text') or '').strip() and not error:
                        body = c.get('text') or ''
                        add_mentions(s, body)
                        s['closing'] = head_tail(body, CLOSING_LIMIT)
                        s['closing_at'] = at(t)
                    elif c.get('type') == 'tool_use':
                        take_calls(s['calls'], c, at(t))
            if error:
                s['errors'].append({'kind': error, 'at': at(t)})
            if in_range and kind == 'system' and d.get('subtype') == 'scheduled_task_fire':
                s['scheduled_fires'].append(at(t))
            if in_range and activity(d):
                bounds.append(t)
        except Exception:
            s['_unreadable'] += 1
    s['_unreadable'] += bad[0]
    subagents(s, paths, start, end, at, bounds, copied)
    if bounds:
        s['first'], s['last'] = at(min(bounds)), at(max(bounds))
    s['prs'] = [dict({'pr': pr}, **({'agent': agent} if agent else {}))
                for pr, agent in sorted(s['prs'], key=lambda x: (x[0], x[1] or ''))]
    s['mentions'] = {k: sorted(v) for k, v in s['mentions'].items()}
    return s


def transcripts(root):
    """{session id: [paths]} for every transcript under root, and the folders that could not be listed."""
    paths, unreadable = {}, 0
    try:
        folders = list(os.scandir(root))
    except OSError:
        return paths, 1
    for folder in folders:
        try:
            if not folder.is_dir():
                continue
            for entry in os.scandir(folder.path):
                if entry.name.endswith('.jsonl') and entry.is_file():
                    sid = entry.name[:-len('.jsonl')].split('.orphaned-')[0]
                    paths.setdefault(sid, []).append(entry.path)
        except OSError:
            unreadable += 1
    return paths, unreadable


def main(argv):
    if len(argv) < 3:
        print(__doc__, file=sys.stderr)
        return 2
    started = time.time()
    start_dt, end_dt = parse_time(argv[1]), parse_time(argv[2])
    if not start_dt or not end_dt:
        print('start and end must be ISO 8601 with an offset\n' + __doc__, file=sys.stderr)
        return 2
    start, end = start_dt.timestamp(), end_dt.timestamp()
    if start >= end:
        print('start must be before end\n' + __doc__, file=sys.stderr)
        return 2
    config = os.path.expanduser(os.environ.get('CLAUDE_CONFIG_DIR') or '~/.claude')
    root = argv[3] if len(argv) > 3 else os.path.join(config, 'projects')
    if not os.path.isdir(root) or not os.access(root, os.R_OK | os.X_OK):
        print('projects dir not readable: ' + root, file=sys.stderr)
        return 3
    paths, unreadable = transcripts(root)
    if not paths:
        print('no transcripts under projects dir: ' + root, file=sys.stderr)
        return 3
    indexed, scanned = {}, 0

    def load(sid):
        nonlocal unreadable, scanned
        if sid not in indexed:
            readable = []
            for path in paths[sid]:
                try:
                    st = os.stat(path)
                    readable.append((st.st_mtime, path, st.st_size))
                except OSError:
                    unreadable += 1
            partial = len(readable) < len(paths[sid])
            readable.sort()
            paths[sid] = [path for _, path, _ in readable]
            bad = [0]
            try:
                indexed[sid] = index(sid, paths[sid], bad) if paths[sid] else None
                if indexed[sid] and partial:
                    indexed[sid] = indexed[sid][:2] + (True,) + indexed[sid][3:]
                scanned += sum(size for _, _, size in readable)
            except Exception:
                unreadable += 1
                indexed[sid] = None
            unreadable += bad[0]
        return indexed[sid]

    active = []
    for sid, found in list(paths.items()):
        newest, failed = 0, False
        for path in found:
            try:
                newest = max(newest, os.stat(path).st_mtime)
                for f in subagent_files(path, sid):
                    newest = max(newest, os.stat(f).st_mtime)
            except OSError:
                failed = True
        if newest >= start and load(sid):
            active.append(sid)
        elif failed:
            unreadable += 1
    sessions, sub_cache = [], {}
    for sid in active:
        own_sources, _, _, malformed = indexed[sid]
        inherited = set()
        for _, src, _ in own_sources:
            got = load(src) if src in paths else None
            if got:
                inherited |= {s2 for _, s2, _ in got[0]}
        sources = [(via, src) for via, src, own in own_sources
                   if own or src is None or src not in inherited]
        copied, missing = set(), [None] if malformed else []
        for via, src in sources:
            copies = via not in EDGE_VIAS + ('clear',)
            got = load(src) if src in paths else None
            if got:
                copied |= got[1]
                if copies:
                    if src not in sub_cache:
                        sub_cache[src] = subagent_uuids(src, paths[src])
                        unreadable += sub_cache[src][1]
                    copied |= sub_cache[src][0]
                    if got[2] or sub_cache[src][1]:
                        missing.append(src)
            elif copies:
                missing.append(src)
        try:
            s = digest(paths[sid], sid, sources, copied, start, end)
        except Exception:
            unreadable += 1
            continue
        unreadable += s.pop('_unreadable')
        if missing:
            s['missing_sources'] = list(dict.fromkeys(missing))
        if s['first']:
            sessions.append(s)
    sessions.sort(key=lambda s: parse_time(s['first']).timestamp())
    head = {'range': [argv[1], argv[2]],
            'summary': {'projects_dir': root, 'sessions': len(sessions),
                        'user_turns': sum(len(s['user_turns']) for s in sessions),
                        'calls': sum(len(s['calls']) for s in sessions),
                        'bytes_scanned': scanned, 'unreadable': unreadable,
                        'seconds': round(time.time() - started, 1)}}
    for item in [head] + sessions:
        line = json.dumps(item, ensure_ascii=False, separators=(',', ':')) + '\n'
        sys.stdout.buffer.write(line.encode('utf-8', 'replace'))
    sys.stdout.buffer.flush()
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))

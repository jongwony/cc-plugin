#!/usr/bin/env python3
"""Digest of the Claude Code sessions active in one time range, for the brief's recent-work section.

Usage: recent-work-digest.py <start-iso> <end-iso> [projects-dir]
  start-iso, end-iso  ISO 8601 with an offset (Z allowed), start before end; the range is
                      start-inclusive, end-exclusive.
  projects-dir        default: $CLAUDE_CONFIG_DIR/projects, else ~/.claude/projects.
Exit 2 on bad arguments, with this text on stderr; exit 3 when projects-dir cannot be read or holds
no transcripts (no transcripts, not "no activity").

Prints JSON Lines: the first line {"range", "summary"}, then one compact object per session, in
order of its first activity. Times are ISO 8601 to the second, in this machine's local zone, each
with the offset in force at that instant.
The digest judges nothing: it carries records with their provenance for the reader to judge, and
asserts no call's outcome or target and no session's end state. Each session:
  session
  cwds         every working directory its main transcript records in range
  names        [{name, kind}] every title and agent name the session carried before the range
               end, oldest first, a name used again moved to the end; kind is custom-title,
               agent-name or ai-title, an agent name that repeats an ai-title being ai-title
  derived      [{via, id}] every session it derives from directly (launch, subprocess, fork,
               compact, ...); a source's own sources it copied are left out, a derivation that
               names the session as the one it started is its own, and a source whose id is unknown
               has id null
  parent       the launch or subprocess parent its derived-from record gives, where known
  first, last  its earliest and latest activity in range, its subagents' included.
               Activity is a user or assistant record, a queued message, or a system record of
               subtype api_error, local_command, compact_boundary or scheduled_task_fire; pr-link
               and other metadata records are not activity
  first_prompt the provenance of its first prompt — its first non-meta user record, or a
               scheduled one marked meta, whatever its origin — in range or not, with no text: at, origin, promptSource, entrypoint,
               isMeta, turnOrigin, launch_prompt, harness
  user_turns   candidate turns in range whose origin is not peer, task-notification or system and
               that are not marked isMeta (a scheduled first prompt is the one meta record kept):
               the text as recorded, or its head and tail where it was cut, with at, origin,
               promptSource, entrypoint, isMeta, turnOrigin, and the marks queued (sent mid-turn),
               launch_prompt (the first prompt of a session with a launch or subprocess derivation), commandMode and
               humanTurn (a queued message's), and harness (a known harness opener: an interrupt notice, command output,
               an injected block, a wake or monitor event, or a generated summary)
  prs          [{pr, agent?}] pull requests with a pr-link record in range, as repo#number:
               pointers; a link does not tell what the session did with the pull request
  calls        [{tool, ids?, at, agent?}] mcp__ calls in range, reads included (ntfy left out:
               notifications, not records), each call at its own time, with the identifier keys its
               input carries. Input identifier values only: never a call's body, its result, or
               its outcome
  scheduled_fires  the times of its scheduled-task fires in range
  mentions     prs (a pull URL or owner/repo#N) and issues (a key in any case, upper-cased) named in
               its assistant text in range: pointers for a lookup
  errors       [{kind, at, agent?}] API error records in range
  closing      its own last assistant text in range, head and tail, with closing_at: a claim of the
               session, never a verified fact
  unreadable   where above 0, how many of its own and its subagents' lines and records could not be
               read; they are counted in summary.unreadable too
Calls, errors and prs from the session's subagents (agent-*.jsonl at any depth under
<sid>/subagents/) carry agent, the subagent's id; their turns and text are not taken.
A session id found in several transcript files, a `<sid>.orphaned-*` file among them, is read
across all of them in event-time order, each record once.
Records a session copies from a session it derives from, its subagents' records included, are left
out of every field but names, which may also hold a source's titles; a source whose transcript is
not found, or was read only in part (an unparsable line, a last line left unterminated, or no
records at all), leaves its copies in place and is named in the session's
missing_sources (fork, compact, resume, branch and background sources, which copy records, and
sources whose derivation kind is absent or unknown); a
derivation record that could not be read puts null there, its source unknown.
summary.unreadable counts transcript files and folders, a session's subagent folders included where
the session is in range, that could not be read, unparsable lines (a last line still being written excepted) and malformed records (a derivation record,
a non-string uuid, a non-scalar pull-request link, or an event whose time is absent or does not parse,
among them). A session's own unreadable count includes its transcript files that could not be read.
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
ISSUE = re.compile(r'(?<![A-Za-z0-9_])([A-Z][A-Z0-9]{1,6})-(\d{1,6})(?![0-9])', re.I)
TEXT_LIMIT = 400
CLOSING_LIMIT = 700
EDGE_VIAS = ('launch', 'subprocess')
COPYING_VIAS = ('fork', 'compact', 'resume', 'branch', 'background')
NAME_KINDS = {'custom-title': 'customTitle', 'agent-name': 'agentName', 'ai-title': 'aiTitle'}
NOT_THE_USER = ('peer', 'task-notification', 'system')
ID_KEYS = ('id', 'identifier', 'issueId', 'projectId', 'documentId', 'parentId', 'project',
           'page_id', 'page_ids', 'parent', 'channel_id', 'thread_ts', 'message_ts', 'thread_id',
           'threadId', 'draft_id', 'canvas_id', 'slug', 'ref', 'container', 'calendarId', 'eventId',
           'pull_number', 'issue_number', 'owner', 'repo', 'messageId')
ACTIVE_SYSTEM = ('api_error', 'local_command', 'compact_boundary', 'scheduled_task_fire')
HARNESS_PREFIXES = ('[Request interrupted', '<local-command-stdout>', '<local-command-stderr>',
                    '<local-command-caveat>', '<bash-stdout>', '<bash-stderr>',
                    '<artifact-content-authored-by-', '<system-reminder>', '<wake',
                    '<ci-monitor-event>')


MALFORMED = (ValueError, TypeError, AttributeError)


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


def cut(text):
    """The text whole, or its head and tail where it is longer than TEXT_LIMIT."""
    text = text.strip()
    if len(text) <= TEXT_LIMIT:
        return {'text': text}
    return {'head': text[:TEXT_LIMIT // 3], 'tail': text[-(TEXT_LIMIT * 2 // 3):]}


def head_tail(text, limit):
    text = text.strip()
    if len(text) > limit:
        text = text[:limit // 3] + ' … ' + text[-(limit * 2 // 3):]
    return text


def harness(text):
    """The text opens with a known harness opener."""
    return text.strip().startswith(HARNESS_PREFIXES)


def activity(d):
    kind = d.get('type')
    if kind in ('user', 'assistant'):
        return True
    if kind == 'attachment':
        a = d.get('attachment')
        return isinstance(a, dict) and a.get('type') == 'queued_command'
    return kind == 'system' and d.get('subtype') in ACTIVE_SYSTEM


def id_value(value):
    if isinstance(value, dict):
        value = {k: v for k, v in value.items()
                 if (k == 'id' or k.endswith('_id')) and isinstance(v, (str, int))}
    elif isinstance(value, list):
        value = [v for v in value if isinstance(v, (str, int))]
    elif not isinstance(value, (str, int)) or isinstance(value, bool):
        value = None
    return value or None


def id_keys(obj):
    ids = {}
    if isinstance(obj, dict):
        for key in ID_KEYS:
            value = id_value(obj.get(key))
            if value:
                ids[key] = value
    return ids


def tool_call(c):
    """An mcp__ call as {tool, ids?}, ids where its input carries them; nothing else of it is read."""
    name, args = c.get('name') or '', c.get('input')
    if not name.startswith('mcp__') or 'ntfy' in name:
        return None
    ids = id_keys(args)
    return {'tool': name, 'ids': ids} if ids else {'tool': name}


def kind_of(origin):
    return origin.get('kind') if isinstance(origin, dict) else origin


def records(paths, bad=None, tail=None):
    """Records of one session across its files, each uuid once; unparsable lines are counted in
    bad[0] where bad is given, and an unparsable last line still being written in tail[0]."""
    seen = set()
    for path in paths:
        with open(path, encoding='utf-8', errors='replace') as fh:
            for line in fh:
                try:
                    d = json.loads(line)
                except ValueError:
                    d = None
                if not isinstance(d, dict):
                    if bad is not None and line.strip() and line.endswith('\n'):
                        bad[0] += 1
                    elif tail is not None and line.strip():
                        tail[0] += 1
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
    the one it started, the uuids it holds, its pr-link keys and how many of its lines were
    unparsable, a last line left unterminated and a transcript with no records each counting one;
    a malformed derivation record is counted in bad[0] and skipped."""
    sources, uuids, links, damaged, tail, count = [], set(), set(), [0], [0], 0
    for d in records(paths, damaged, tail):
        count += 1
        if d.get('type') == 'derived-from':
            srcs = d.get('sessions')
            if not isinstance(srcs, list):
                bad[0] += 1
                continue
            for src in srcs:
                if (not isinstance(src, dict) or 'id' not in src
                        or not isinstance(src['id'], (str, type(None)))):
                    bad[0] += 1
                    continue
                if src.get('id') != sid and src.get('started') in (None, sid):
                    entry = (src.get('via'), src['id'], src.get('started') == sid)
                    if entry not in sources:
                        sources.append(entry)
        elif d.get('type') == 'pr-link':
            try:
                links.add((d.get('prRepository'), d.get('prNumber'), d.get('timestamp')))
            except TypeError:
                damaged[0] += 1
        if d.get('uuid'):
            uuids.add(d['uuid'])
    return sources, uuids, links, damaged[0] + tail[0] + (0 if count else 1)


def subagent_files(path, sid):
    """The agent-*.jsonl files at any depth under the session's subagents folder beside path; raises
    OSError where that folder exists and a part of it cannot be listed."""
    folder = os.path.join(os.path.dirname(path), sid, 'subagents')
    if not os.path.isdir(folder):
        return []
    found, errors = [], []
    for root, _, files in os.walk(folder, onerror=errors.append):
        found += [os.path.join(root, f) for f in files
                  if f.startswith('agent-') and f.endswith('.jsonl')]
    if errors:
        raise errors[0]
    return found


def subagent_uuids(sid, paths):
    """The record uuids of a session's subagent transcripts, which a session derived from it may copy."""
    uuids, ok = set(), True
    for path in paths:
        try:
            entries = subagent_files(path, sid)
        except OSError:
            ok = False
            continue
        try:
            bad = [0]
            for d in records(entries, bad):
                if d.get('uuid'):
                    uuids.add(d['uuid'])
            ok = ok and not bad[0]
        except (OSError,) + MALFORMED:
            ok = False
    return uuids, ok


def candidate(d, text, origin, when):
    """A candidate turn with its provenance; whose words it is stays the reading's judgment."""
    turn = dict(cut(text), at=when, origin=origin)
    for key in ('promptSource', 'entrypoint', 'turnOrigin'):
        if d.get(key) is not None:
            turn[key] = d[key]
    if d.get('isMeta'):
        turn['isMeta'] = True
    if d.get('promptSource') == 'queued':
        turn['queued'] = True
    if harness(text) or d.get('isCompactSummary') or d.get('isVisibleInTranscriptOnly'):
        turn['harness'] = True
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
            except (OSError,) + MALFORMED:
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
        except MALFORMED:
            s['_unreadable'] += 1
    s['_unreadable'] += bad[0]


def digest(paths, sid, sources, copied, copied_links, start, end):
    s = {'session': sid, 'cwds': [], 'names': [],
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

    first_prompt_seen, bounds, bad, recs = False, [], [0], []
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
            error = api_error(d) if in_range else None
            if kind == 'pr-link':
                key = (d.get('prRepository'), d.get('prNumber'), d.get('timestamp'))
                if key not in copied_links and in_range and d.get('prRepository') and d.get('prNumber'):
                    s['prs'].add(('{}#{}'.format(d['prRepository'], d['prNumber']), None))
            elif kind == 'user':
                text = text_of(d.get('message', {}).get('content'))
                origin = kind_of(d.get('origin'))
                if text is None or not text.strip():
                    pass
                elif not first_prompt_seen and (not d.get('isMeta') or d.get('turnOrigin') == 'scheduled'):
                    first_prompt_seen = True
                    fp = {'at': at(t) if t is not None else None, 'origin': origin}
                    for key in ('promptSource', 'entrypoint', 'isMeta', 'turnOrigin'):
                        if d.get(key) is not None:
                            fp[key] = d[key]
                    if launched:
                        fp['launch_prompt'] = True
                    if harness(text) or d.get('isCompactSummary') or d.get('isVisibleInTranscriptOnly'):
                        fp['harness'] = True
                    s['first_prompt'] = fp
                    if in_range and origin not in NOT_THE_USER:
                        turn = candidate(d, text, origin, at(t))
                        if launched:
                            turn['launch_prompt'] = True
                        s['user_turns'].append(turn)
                elif in_range and not d.get('isMeta') and origin not in NOT_THE_USER:
                    s['user_turns'].append(candidate(d, text, origin, at(t)))
            elif kind == 'attachment':
                a = d.get('attachment')
                if (in_range and isinstance(a, dict) and a.get('type') == 'queued_command'
                        and not d.get('isMeta') and not a.get('isMeta')):
                    origin = kind_of(a.get('origin'))
                    text = text_of(a.get('prompt'))
                    if text and text.strip() and origin not in NOT_THE_USER:
                        turn = dict(cut(text), at=at(t), origin=origin, queued=True)
                        for key in ('commandMode', 'humanTurn'):
                            if a.get(key) is not None:
                                turn[key] = a[key]
                        if harness(text):
                            turn['harness'] = True
                        s['user_turns'].append(turn)
            elif kind == 'assistant' and in_range:
                for c in d.get('message', {}).get('content', []) or []:
                    if not isinstance(c, dict):
                        continue
                    if c.get('type') == 'text' and (c.get('text') or '').strip() and not error:
                        body = c.get('text') or ''
                        s['mentions']['prs'].update('{}#{}'.format(r, n)
                                                    for r, n in PR.findall(body) + PR_REF.findall(body))
                        s['mentions']['issues'].update('{}-{}'.format(k.upper(), n)
                                                       for k, n in ISSUE.findall(body))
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
        except MALFORMED:
            s['_unreadable'] += 1
    s['_unreadable'] += bad[0]
    subagents(s, paths, start, end, at, bounds, copied)
    if bounds:
        s['first'], s['last'] = at(min(bounds)), at(max(bounds))
    s['prs'] = [dict({'pr': pr}, **({'agent': agent} if agent else {}))
                for pr, agent in sorted(s['prs'], key=lambda x: (x[0], x[1] or ''))]
    s['mentions'] = {k: sorted(v) for k, v in s['mentions'].items()}
    ai = {n['name'] for n in s['names'] if n['kind'] == 'ai-title'}
    names = []
    for n in s['names']:
        if n['kind'] == 'agent-name' and n['name'] in ai:
            n = {'name': n['name'], 'kind': 'ai-title'}
        if n in names:
            names.remove(n)
        names.append(n)
    s['names'] = names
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
            readable, lost = [], 0
            for path in paths[sid]:
                try:
                    size, mtime = os.stat(path).st_size, os.stat(path).st_mtime
                    readable.append((mtime, path, size))
                except OSError:
                    unreadable += 1
                    lost += 1
            readable.sort()
            paths[sid] = [path for _, path, _ in readable]
            bad = [0]
            try:
                got = index(sid, paths[sid], bad) if paths[sid] else None
                indexed[sid] = got[:3] + (got[3] + lost, bad[0], lost) if got else None
                scanned += sum(size for _, _, size in readable)
                unreadable += bad[0]
            except (OSError,) + MALFORMED:
                unreadable += 1
                indexed[sid] = None
        return indexed[sid]

    active = []
    for sid, found in list(paths.items()):
        newest, unlisted = 0, False
        for path in found:
            try:
                newest = max(newest, os.stat(path).st_mtime)
            except OSError:
                pass
            try:
                for f in subagent_files(path, sid):
                    newest = max(newest, os.stat(f).st_mtime)
            except OSError as e:
                try:
                    unlisted = unlisted or os.stat(e.filename).st_mtime >= start
                except (OSError, TypeError):
                    unlisted = True
        if newest < start:
            unreadable += unlisted
            continue
        if load(sid):
            active.append(sid)
    sessions, sub_cache = [], {}
    for sid in active:
        inherited = set()
        for _, src, _ in indexed[sid][0]:
            got = load(src) if src in paths else None
            if got:
                inherited |= {s2 for _, s2, _ in got[0]}
        sources = [(via, src) for via, src, own in indexed[sid][0]
                   if own or src is None or src not in inherited]
        copied, copied_links, missing = set(), set(), []
        for via, src in sources:
            copies = via in COPYING_VIAS or via not in EDGE_VIAS + ('clear',)
            got = load(src) if src in paths else None
            if got:
                if copies and src not in sub_cache:
                    sub_cache[src] = subagent_uuids(src, paths[src])
                sub, ok = sub_cache[src] if copies else (set(), True)
                copied |= got[1] | sub
                copied_links |= got[2]
                if (got[3] or not ok) and copies:
                    missing.append(src)
            elif copies:
                missing.append(src)
        if indexed[sid][4]:
            missing.append(None)
        try:
            s = digest(paths[sid], sid, sources, copied, copied_links, start, end)
        except (OSError,) + MALFORMED:
            unreadable += 1
            continue
        mine = s.pop('_unreadable')
        unreadable += mine
        own = mine + indexed[sid][4] + indexed[sid][5]
        if own:
            s['unreadable'] = own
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

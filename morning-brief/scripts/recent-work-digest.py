#!/usr/bin/env python3
"""Digest of the Claude Code sessions active in one time range, for the brief's recent-work section.

Usage: recent-work-digest.py <start-iso> <end-iso> [projects-dir]
  start-iso, end-iso  ISO 8601 with an offset (Z allowed); the range is start-inclusive, end-exclusive.
  projects-dir        default: $CLAUDE_CONFIG_DIR/projects, else ~/.claude/projects.
Exit 2 on bad arguments; exit 3 when projects-dir cannot be read (no transcripts, not "no activity").

Prints one JSON object: {"range", "sessions", "summary"}. The digest judges nothing: it carries
records with their provenance, and recent-work.md §Reading judges. Each session, with what reads it:
  session
  cwds         every working directory in range (§Reading repositories)
  names        every title and agent name the session carried, oldest first (§Page spawn-line match)
  derived      [{via, id}] every session it derives from (§Reading how it began)
  parent       the launch or subprocess parent its derived-from record gives (§Page edge)
  forked_from  the session it was forked from (§Rows fork header)
  spawned_by   the parent name the spawn header at its first prompt's start gives (§Page edge)
  first, last  its earliest and latest activity in range, its subagents' included (§Page node times).
               Activity is a user or assistant record, a queued message, or a system record of
               subtype api_error, local_command, compact_boundary or scheduled_task_fire; pr-link
               and other metadata records are not activity
  first_prompt the provenance of its first prompt, in range or not, with no text: at, origin,
               promptSource, entrypoint, isMeta, turnOrigin, launch_prompt (§Reading how it began)
  user_turns   candidate turns in range (§Reading whose words): text, or a slash command's name and
               arguments, with at, origin, promptSource, entrypoint, isMeta, turnOrigin, and the
               marks queued (sent mid-turn), launch_prompt (a launcher or another session wrote it)
               and harness (a wrapper the harness wrote: an interrupt notice, command output, an
               injected tag block, or a generated summary)
  prs          [{pr, agent?}] pull requests from its pr-link records in range, as repo#number
               (§Rows connecting record)
  calls        [{tool, ids, at, ok, result_ids}] every tool call in range that carries identifiers,
               reads included — an mcp__ call by its identifier keys (ntfy left out: notifications,
               not records), a `gh pr` command by number, URL and repo; ok is the paired result's
               outcome; result_ids holds identifier keys the result returned for a call whose input
               carried none. Identifier values only, never a call's body (§Reading whether a call
               acted, and whether result_ids name a record it created)
  mentions     prs and issues named in its assistant text in range: pointers for a lookup (§Reading)
  errors       [{kind, at}] API error records in range, and ended_with_error when the last in-range
               event is one (§Reading stopped runs)
  closing      its own last assistant text in range, head and tail, with closing_at: a claim of the
               session, never a verified fact (§Reading "세션 보고 HH:MM")
Calls, errors and prs from the session's subagents (<sid>/subagents/agent-*.jsonl) carry agent,
the subagent's id; its turns and text are not taken (§Reading: a subagent's act is the session's).
A session id found in several transcript files is read across all of them, each record once.
Records a session copies from a session it derives from are left out of every field.
summary.unreadable counts transcript files and folders that could not be read, and malformed records (§Reading coverage).
Standard library only. Reads; writes nothing.
"""
import datetime
import json
import os
import re
import shlex
import sys
import time

PR = re.compile(r'https://github\.com/([\w.-]+/[\w.-]+)/pull/(\d+)')
ISSUE = re.compile(r'\b([A-Z][A-Z0-9]{1,6})-(\d{1,6})\b')
SPAWN = re.compile(r'\A\s*You were spawned by (?:`([^`\n]+)`|([^\n`]*?\[\w+\])|([^\n`]+?)\.(?:\s|$))')
COMMAND = re.compile(r'<command-name>\s*/?([^<]+?)\s*</command-name>')
COMMAND_ARGS = re.compile(r'<command-args>(.*?)</command-args>', re.S)
HEREDOC = re.compile(r"<<-?\s*(['\"]?)(\w+)\1[^\n]*\n.*?\n\s*\2\b", re.S)
TEXT_LIMIT = 400
CLOSING_LIMIT = 700
CREATED_LIST_ITEMS = 3
EDGE_VIAS = ('launch', 'subprocess')
NOT_THE_USER = ('peer', 'task-notification', 'system')
ID_KEYS = ('id', 'identifier', 'issueId', 'projectId', 'documentId', 'parentId', 'project',
           'page_id', 'page_ids', 'parent', 'channel_id', 'thread_ts', 'message_ts', 'thread_id',
           'threadId', 'draft_id', 'canvas_id', 'slug', 'ref', 'container', 'calendarId', 'eventId')
SEPARATORS = (';', '&&', '||', '|', '&')
ACTIVE_SYSTEM = ('api_error', 'local_command', 'compact_boundary', 'scheduled_task_fire')
HARNESS_PREFIXES = ('[Request interrupted', '<local-command-stdout>', '<local-command-stderr>',
                    '<local-command-caveat>', '<bash-stdout>', '<bash-stderr>',
                    '<artifact-content-authored-by-', '<system-reminder>', '<command-message>')
TAG_BLOCK = re.compile(r'<([a-zA-Z][\w-]*)\b[^>]*?/>|<([a-zA-Z][\w-]*)\b[^>]*>.*?</\2\s*>', re.S)
USER_TAGS = re.compile(r'\A\s*<(bash-input|command-)')


MALFORMED = (ValueError, TypeError, AttributeError)


def parse_time(value):
    """An aware datetime, or None for a value that is not ISO 8601 with an offset."""
    if not isinstance(value, str):
        return None
    try:
        dt = datetime.datetime.fromisoformat(value.replace('Z', '+00:00'))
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
        return ' '.join(x.get('text', '') for x in content
                        if isinstance(x, dict) and x.get('type') == 'text')
    return None


def head_tail(text, limit):
    text = text.strip()
    if len(text) > limit:
        text = text[:limit // 3] + ' … ' + text[-(limit * 2 // 3):]
    return text


def turn_text(text):
    """A slash command keeps its name and arguments; other text is kept as typed."""
    name = COMMAND.search(text)
    if name:
        args = COMMAND_ARGS.search(text)
        return {'command': name.group(1).strip(),
                'args': head_tail(args.group(1) if args else '', TEXT_LIMIT)}
    return {'text': head_tail(text, TEXT_LIMIT)}


def harness(text):
    """A wrapper the harness wrote, not a slash command: a known opener, or tag blocks only."""
    if COMMAND.search(text):
        return False
    stripped = text.strip()
    if stripped.startswith(HARNESS_PREFIXES):
        return True
    return bool(stripped) and not USER_TAGS.match(stripped) and not TAG_BLOCK.sub('', stripped).strip()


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


def result_ids(content):
    """Identifier keys a result returns: its top level and one level down, lists to a few items."""
    if isinstance(content, list):
        text = ' '.join(x.get('text', '') for x in content
                        if isinstance(x, dict) and x.get('type') == 'text')
    else:
        text = content if isinstance(content, str) else None
    try:
        obj = json.loads(text) if text else None
    except ValueError:
        return {}
    if isinstance(obj, str):
        try:
            obj = json.loads(obj)
        except ValueError:
            return {}
    if not isinstance(obj, dict):
        return {}
    out = id_keys(obj)
    for key, value in obj.items():
        nested = []
        if isinstance(value, dict):
            nested = [value]
        elif isinstance(value, list):
            nested = [v for v in value[:CREATED_LIST_ITEMS] if isinstance(v, dict)]
        found = [ids for ids in (id_keys(v) for v in nested) if ids]
        if found:
            out[key] = found if len(found) > 1 else found[0]
    return out


def gh_calls(command):
    """`gh pr <sub>` from each command segment that starts with it: number, URL and repo only."""
    command = HEREDOC.sub('', command or '').replace('\n', ' ; ')
    try:
        lexer = shlex.shlex(command, posix=True, punctuation_chars=True)
        lexer.whitespace_split = True
        tokens = list(lexer)
    except ValueError:
        return []
    segments, current = [], []
    for tok in tokens:
        if tok in SEPARATORS:
            segments.append(current)
            current = []
        else:
            current.append(tok)
    segments.append(current)
    out = []
    for seg in segments:
        while seg and (re.match(r'^\w+=', seg[0]) or seg[0] in ('env', 'command')):
            seg = seg[1:]
        if len(seg) < 3 or seg[:2] != ['gh', 'pr']:
            continue
        ids = {}
        for i, tok in enumerate(seg[3:], 3):
            url = PR.search(tok)
            if url and 'number' not in ids:
                ids['repo'], ids['number'] = url.group(1), int(url.group(2))
            elif tok.isdigit() and 'number' not in ids and seg[i - 1] not in ('-R', '--repo'):
                ids['number'] = int(tok)
            elif tok in ('-R', '--repo') and i + 1 < len(seg):
                ids['repo'] = seg[i + 1]
            elif tok.startswith('--repo='):
                ids['repo'] = tok.split('=', 1)[1]
        out.append({'tool': 'gh pr ' + seg[2], 'ids': ids})
    return out


def tool_calls(c):
    """A tool call as [{tool, ids}] where it carries identifiers; nothing else of it is read."""
    name, args = c.get('name') or '', c.get('input')
    if not isinstance(args, dict):
        return []
    if name == 'Bash':
        return gh_calls(args.get('command'))
    if name.startswith('mcp__') and 'ntfy' not in name:
        return [{'tool': name, 'ids': id_keys(args)}]
    return []


def kind_of(origin):
    return origin.get('kind') if isinstance(origin, dict) else origin


def records(paths):
    """Records of one session across its files, oldest file first, each uuid once."""
    seen = set()
    for path in paths:
        with open(path, encoding='utf-8', errors='replace') as fh:
            for line in fh:
                try:
                    d = json.loads(line)
                except ValueError:
                    continue
                if not isinstance(d, dict):
                    continue
                uuid = d.get('uuid')
                if uuid:
                    if uuid in seen:
                        continue
                    seen.add(uuid)
                yield d


def index(sid, paths):
    """The session's derivation sources, the uuids it holds and its pr-link keys."""
    sources, uuids, links = [], set(), set()
    for d in records(paths):
        if d.get('type') == 'derived-from':
            for src in d.get('sessions') or []:
                if (isinstance(src, dict) and src.get('id') and src['id'] != sid
                        and src.get('started') in (None, sid)):
                    if (src.get('via'), src['id']) not in sources:
                        sources.append((src.get('via'), src['id']))
        elif d.get('type') == 'pr-link':
            links.add((d.get('prRepository'), d.get('prNumber'), d.get('timestamp')))
        if d.get('uuid'):
            uuids.add(d['uuid'])
    return sources, uuids, links


def candidate(d, text, origin, when):
    """A candidate turn with its provenance; whose words it is stays the reading's judgment."""
    turn = turn_text(text)
    turn['at'] = when
    turn['origin'] = origin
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


def take_results(pending, content):
    """Pair each tool result with its pending calls: their outcome, and returned ids where needed."""
    if not isinstance(content, list):
        return
    for x in content:
        if isinstance(x, dict) and x.get('type') == 'tool_result':
            for call in pending.pop(x.get('tool_use_id'), []):
                call['ok'] = not x.get('is_error')
                if call.pop('no_input_ids', None):
                    ids = result_ids(x.get('content'))
                    if ids:
                        call['result_ids'] = ids


def take_calls(pending, calls, c, when, agent=None):
    for call in tool_calls(c):
        if call['tool'].startswith('mcp__') and not call['ids']:
            call['no_input_ids'] = True
        call['at'], call['ok'] = when, None
        if agent:
            call['agent'] = agent
        pending.setdefault(c.get('id'), []).append(call)
        calls.append(call)


def api_error(d):
    if d.get('type') == 'system' and d.get('subtype') == 'api_error':
        return 'api_error'
    if d.get('type') == 'assistant' and d.get('isApiErrorMessage'):
        return str(d.get('error') or 'api_error')
    return None


def subagents(s, paths, start, end, at, bounds):
    """The calls, errors and prs of the session's subagents in range, each marked with its agent."""
    for path in paths:
        folder = os.path.join(os.path.dirname(path), s['session'], 'subagents')
        try:
            entries = [e for e in os.scandir(folder)
                       if e.name.startswith('agent-') and e.name.endswith('.jsonl')]
        except OSError:
            continue
        for entry in entries:
            try:
                if entry.stat().st_mtime < start:
                    continue
                subagent(s, entry, start, end, at, bounds)
            except (OSError,) + MALFORMED:
                s['_unreadable'] += 1


def subagent(s, entry, start, end, at, bounds):
    """One subagent transcript's calls, errors and prs in range, marked with its agent."""
    agent, pending = entry.name[len('agent-'):-len('.jsonl')], {}
    for d in records([entry.path]):
        try:
            ts = parse_time(d.get('timestamp'))
            t = ts.timestamp() if ts else None
            if t is None or not start <= t < end:
                continue
            kind = d.get('type')
            if kind == 'pr-link' and d.get('prRepository') and d.get('prNumber'):
                s['prs'].add(('{}#{}'.format(d['prRepository'], d['prNumber']), agent))
            elif kind == 'user':
                take_results(pending, d.get('message', {}).get('content'))
            elif kind == 'assistant':
                for c in d.get('message', {}).get('content', []) or []:
                    if isinstance(c, dict) and c.get('type') == 'tool_use':
                        take_calls(pending, s['calls'], c, at(t), agent)
            error = api_error(d)
            if error:
                s['errors'].append({'kind': error, 'at': at(t), 'agent': agent})
            if activity(d):
                bounds.append(t)
        except MALFORMED:
            s['_unreadable'] += 1


def digest(paths, sid, sources, copied, copied_links, start, end, zone):
    s = {'session': sid, 'cwds': [], 'names': [],
         'derived': [{'via': via, 'id': src} for via, src in sources],
         'parent': None, 'forked_from': None, 'spawned_by': None, 'first': None, 'last': None,
         'first_prompt': None, 'user_turns': [], 'prs': set(), 'calls': [],
         'mentions': {'prs': set(), 'issues': set()}, 'errors': [], 'ended_with_error': False,
         'closing': None, 'closing_at': None, '_unreadable': 0}
    for via, src in sources:
        if via in EDGE_VIAS:
            s['parent'] = s['parent'] or src
        elif via == 'fork':
            s['forked_from'] = src

    def at(t):
        return datetime.datetime.fromtimestamp(t, zone).isoformat(timespec='minutes')

    first_prompt_seen, bounds, last_event = False, [], None
    pending, seen_calls = {}, {}
    for d in records(paths):
        try:
            if d.get('type') == 'derived-from' or d.get('uuid') in copied:
                continue
            kind = d.get('type')
            if kind in ('custom-title', 'agent-name', 'ai-title'):
                name = d.get('customTitle') or d.get('agentName') or d.get('aiTitle')
                if name and name not in s['names']:
                    s['names'].append(name)
                continue
            ts = parse_time(d.get('timestamp'))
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
                content = d.get('message', {}).get('content')
                take_results(pending, content)
                text = text_of(content)
                origin = kind_of(d.get('origin'))
                if text is None or not text.strip() or origin in NOT_THE_USER:
                    pass
                elif not first_prompt_seen and (not d.get('isMeta') or d.get('turnOrigin') == 'scheduled'):
                    first_prompt_seen = True
                    spawn = SPAWN.match(text)
                    if spawn:
                        s['spawned_by'] = next(g for g in spawn.groups() if g).strip()
                    fp = {'at': at(t) if t is not None else None, 'origin': origin}
                    for key in ('promptSource', 'entrypoint', 'isMeta', 'turnOrigin'):
                        if d.get(key) is not None:
                            fp[key] = d[key]
                    if spawn or s['parent']:
                        fp['launch_prompt'] = True
                    s['first_prompt'] = fp
                    if in_range:
                        turn = candidate(d, text, origin, at(t))
                        if spawn or s['parent']:
                            turn['launch_prompt'] = True
                        s['user_turns'].append(turn)
                elif in_range and not d.get('isMeta'):
                    s['user_turns'].append(candidate(d, text, origin, at(t)))
            elif kind == 'attachment':
                a = d.get('attachment')
                if (in_range and isinstance(a, dict) and a.get('type') == 'queued_command'
                        and kind_of(a.get('origin')) == 'human'):
                    text = text_of(a.get('prompt'))
                    if text and text.strip():
                        turn = turn_text(text)
                        turn['at'] = at(t)
                        turn['origin'] = 'human'
                        turn['queued'] = True
                        if harness(text):
                            turn['harness'] = True
                        s['user_turns'].append(turn)
            elif kind == 'assistant' and in_range:
                for c in d.get('message', {}).get('content', []) or []:
                    if not isinstance(c, dict):
                        continue
                    if c.get('type') == 'text' and c.get('text', '').strip() and not error:
                        body = c['text']
                        s['mentions']['prs'].update('{}#{}'.format(r, n) for r, n in PR.findall(body))
                        s['mentions']['issues'].update('{}-{}'.format(k, n) for k, n in ISSUE.findall(body))
                        s['closing'] = head_tail(body, CLOSING_LIMIT)
                        s['closing_at'] = at(t)
                    elif c.get('type') == 'tool_use':
                        take_calls(pending, s['calls'], c, at(t))
            if error:
                s['errors'].append({'kind': error, 'at': at(t)})
            if in_range and activity(d):
                bounds.append(t)
                last_event = (t, bool(error))
        except MALFORMED:
            s['_unreadable'] += 1
    subagents(s, paths, start, end, at, bounds)
    calls = []
    for call in s['calls']:
        call.pop('no_input_ids', None)
        if not (call['ids'] or call.get('result_ids') or call['tool'].startswith('gh pr')):
            continue
        key = (call['tool'], json.dumps(call['ids'], sort_keys=True),
               json.dumps(call.get('result_ids'), sort_keys=True), call['ok'], call.get('agent'))
        if key not in seen_calls:
            seen_calls[key] = call
            calls.append(call)
    s['calls'] = calls
    if bounds:
        s['first'], s['last'] = at(min(bounds)), at(max(bounds))
    s['ended_with_error'] = bool(last_event and last_event[1])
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
                    paths.setdefault(entry.name[:-len('.jsonl')], []).append(entry.path)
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
    zone = start_dt.tzinfo
    config = os.environ.get('CLAUDE_CONFIG_DIR') or os.path.expanduser('~/.claude')
    root = argv[3] if len(argv) > 3 else os.path.join(config, 'projects')
    if not os.path.isdir(root) or not os.access(root, os.R_OK | os.X_OK):
        print('projects dir not readable: ' + root, file=sys.stderr)
        return 3
    paths, unreadable = transcripts(root)
    indexed, scanned = {}, 0

    def load(sid):
        nonlocal unreadable, scanned
        if sid not in indexed:
            readable = []
            for path in paths[sid]:
                try:
                    size, mtime = os.stat(path).st_size, os.stat(path).st_mtime
                    readable.append((mtime, path, size))
                except OSError:
                    unreadable += 1
            readable.sort()
            paths[sid] = [path for _, path, _ in readable]
            try:
                indexed[sid] = index(sid, paths[sid]) if paths[sid] else None
                scanned += sum(size for _, _, size in readable)
            except (OSError,) + MALFORMED:
                unreadable += 1
                indexed[sid] = None
        return indexed[sid]

    active = []
    for sid, found in list(paths.items()):
        newest = 0
        for path in found:
            try:
                newest = max(newest, os.stat(path).st_mtime)
            except OSError:
                pass
            try:
                folder = os.path.join(os.path.dirname(path), sid, 'subagents')
                for e in os.scandir(folder):
                    if e.name.startswith('agent-') and e.name.endswith('.jsonl'):
                        newest = max(newest, e.stat().st_mtime)
            except OSError:
                pass
        if newest < start:
            continue
        if load(sid):
            active.append(sid)
    sessions = []
    for sid in active:
        sources = indexed[sid][0]
        copied, copied_links = set(), set()
        for _, src in sources:
            got = load(src) if src in paths else None
            if got:
                copied |= got[1]
                copied_links |= got[2]
        try:
            s = digest(paths[sid], sid, sources, copied, copied_links, start, end, zone)
        except (OSError,) + MALFORMED:
            unreadable += 1
            continue
        unreadable += s.pop('_unreadable')
        if s['first']:
            sessions.append(s)
    sessions.sort(key=lambda s: s['first'])
    json.dump({'range': [argv[1], argv[2]], 'sessions': sessions,
               'summary': {'projects_dir': root, 'sessions': len(sessions),
                           'user_turns': sum(len(s['user_turns']) for s in sessions),
                           'calls': sum(len(s['calls']) for s in sessions),
                           'bytes_scanned': scanned, 'unreadable': unreadable,
                           'seconds': round(time.time() - started, 1)}},
              sys.stdout, ensure_ascii=False, indent=1)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))

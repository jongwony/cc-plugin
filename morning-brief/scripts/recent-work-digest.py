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
  first, last  its earliest and latest own event in range (§Page node times)
  user_turns   candidate turns in range (§Reading whose words): text, or a slash command's name and
               arguments, with at, origin, promptSource, entrypoint, isMeta, turnOrigin, and the
               marks queued (sent mid-turn) and launch_prompt (a launcher or another session wrote it)
  prs          pull requests from its pr-link records in range (§Rows connecting record)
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
Records a session copies from a session it derives from are left out of every field.
summary.unreadable counts transcript files and folders that could not be read (§Reading coverage).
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
           'threadId', 'draft_id', 'canvas_id', 'slug', 'ref', 'container', 'calendarId', 'eventId',
           'url')
SEPARATORS = (';', '&&', '||', '|', '&')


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


def records(path):
    with open(path, encoding='utf-8', errors='replace') as fh:
        for line in fh:
            try:
                d = json.loads(line)
            except ValueError:
                continue
            if isinstance(d, dict):
                yield d


def index(path):
    """The session's derivation sources, the uuids it holds and its pr-link keys."""
    sid = os.path.basename(path)[:-len('.jsonl')]
    sources, uuids, links = [], set(), set()
    for d in records(path):
        if d.get('type') == 'derived-from':
            for src in d.get('sessions') or []:
                if (isinstance(src, dict) and src.get('id') and src['id'] != sid
                        and src.get('started') in (None, sid)):
                    sources.append((src.get('via'), src['id']))
        elif d.get('type') == 'pr-link':
            links.add((d.get('prRepository'), d.get('prNumber'), d.get('timestamp')))
        if d.get('uuid'):
            uuids.add(d['uuid'])
    return sid, sources, uuids, links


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
    return turn


def digest(path, sid, sources, copied, copied_links, start, end, zone):
    s = {'session': sid, 'cwds': [], 'names': [],
         'derived': [{'via': via, 'id': src} for via, src in sources],
         'parent': None, 'forked_from': None, 'spawned_by': None, 'first': None, 'last': None,
         'user_turns': [], 'prs': set(), 'calls': [],
         'mentions': {'prs': set(), 'issues': set()}, 'errors': [], 'ended_with_error': False,
         'closing': None, 'closing_at': None}
    for via, src in sources:
        if via in EDGE_VIAS:
            s['parent'] = s['parent'] or src
        elif via == 'fork':
            s['forked_from'] = src

    def at(t):
        return datetime.datetime.fromtimestamp(t, zone).isoformat(timespec='minutes')

    first_prompt_seen, bounds, last_event = False, [], None
    pending, seen_calls = {}, {}
    for d in records(path):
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
        error = None
        if kind == 'pr-link':
            key = (d.get('prRepository'), d.get('prNumber'), d.get('timestamp'))
            if key not in copied_links and in_range and d.get('prRepository') and d.get('prNumber'):
                s['prs'].add('{}#{}'.format(d['prRepository'], d['prNumber']))
        elif kind == 'system' and d.get('subtype') == 'api_error':
            error = 'api_error'
        elif kind == 'user':
            content = d.get('message', {}).get('content')
            if isinstance(content, list):
                for x in content:
                    if isinstance(x, dict) and x.get('type') == 'tool_result':
                        for call in pending.pop(x.get('tool_use_id'), []):
                            call['ok'] = not x.get('is_error')
                            if call.pop('no_input_ids', None):
                                ids = result_ids(x.get('content'))
                                if ids:
                                    call['result_ids'] = ids
            text = text_of(content)
            origin = kind_of(d.get('origin'))
            if text is None or origin in NOT_THE_USER:
                pass
            elif not first_prompt_seen and (not d.get('isMeta') or d.get('turnOrigin') == 'scheduled'):
                first_prompt_seen = True
                spawn = SPAWN.match(text)
                if spawn:
                    s['spawned_by'] = next(g for g in spawn.groups() if g).strip()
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
                    s['user_turns'].append(turn)
        elif kind == 'assistant' and in_range:
            if d.get('isApiErrorMessage'):
                error = str(d.get('error') or 'api_error')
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
                    for call in tool_calls(c):
                        if call['tool'].startswith('mcp__') and not call['ids']:
                            call['no_input_ids'] = True
                        call['at'], call['ok'] = at(t), None
                        pending.setdefault(c.get('id'), []).append(call)
                        s['calls'].append(call)
        if error and in_range:
            s['errors'].append({'kind': error, 'at': at(t)})
        if in_range:
            bounds.append(t)
            if kind in ('user', 'assistant', 'system', 'attachment', 'pr-link'):
                last_event = (t, bool(error))
    calls = []
    for call in s['calls']:
        call.pop('no_input_ids', None)
        if not (call['ids'] or call.get('result_ids') or call['tool'].startswith('gh pr')):
            continue
        key = (call['tool'], json.dumps(call['ids'], sort_keys=True),
               json.dumps(call.get('result_ids'), sort_keys=True), call['ok'])
        if key not in seen_calls:
            seen_calls[key] = call
            calls.append(call)
    s['calls'] = calls
    if bounds:
        s['first'], s['last'] = at(min(bounds)), at(max(bounds))
    s['ended_with_error'] = bool(last_event and last_event[1])
    s['prs'] = sorted(s['prs'])
    s['mentions'] = {k: sorted(v) for k, v in s['mentions'].items()}
    return s


def transcripts(root):
    """{session id: path} for every transcript under root, and the folders that could not be listed."""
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
                    paths[entry.name[:-len('.jsonl')]] = entry.path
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
            try:
                indexed[sid] = index(paths[sid])[1:]
                scanned += os.stat(paths[sid]).st_size
            except OSError:
                unreadable += 1
                indexed[sid] = None
        return indexed[sid]

    active = []
    for sid, path in paths.items():
        try:
            if os.stat(path).st_mtime < start:
                continue
        except OSError:
            unreadable += 1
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
        except OSError:
            unreadable += 1
            continue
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

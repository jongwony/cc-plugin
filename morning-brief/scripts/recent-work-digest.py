#!/usr/bin/env python3
"""Digest of the Claude Code sessions active in one time range, for the brief's recent-work section.

Usage: recent-work-digest.py <start-iso> <end-iso> [projects-dir]
  start-iso, end-iso  ISO 8601 with an offset (Z allowed); the range is start-inclusive, end-exclusive.
  projects-dir        default: $CLAUDE_CONFIG_DIR/projects, else ~/.claude/projects.
Exit 2 on bad arguments; exit 3 when projects-dir cannot be read (no transcripts, not "no activity").

Prints one JSON object: {"range", "sessions", "summary"}. Each session, with what reads it
(recent-work.md):
  session, cwd
  names        every title and agent name the session carried, oldest first (§Page node; matching
               a spawn line's parent name)
  started_by   person | session | scheduled | sdk (§Rows session counts by kind)
  spawned_by   the parent name its spawn line gives (§Page edge)
  parent       the parent session id its launch record gives (§Page edge where no spawn line names one)
  forked_from  the session it was forked from (§Rows fork header)
  first, last  its first and last own event in range (§Page node times)
  user_turns   in range, candidates for the user's words (§Reading quotation): text, or a slash
               command's name and arguments; `queued` marks a message sent mid-turn;
               `accepted_suggestion` marks a prompt suggestion the user accepted, not typed
  prs          pull requests the session opened or linked, from its pr-link records in range
               (§Rows connecting record)
  acted_on     its write tool calls in range — an mcp__ tool whose name's first or second word
               is a write verb (ntfy left out), or `gh pr merge|review|comment N` — as {tool,
               ids, at}: identifier values only, never the call's body (§Reading owners to read)
  mentions     prs and issues named in its assistant text in range: pointers for a lookup, never
               a connecting record (§Rows)
  closing      its own last assistant text in range, with closing_at: a claim of the session,
               never a verified fact (§Reading "세션 보고 HH:MM")
Records a fork or another derived session copies from its source are left out of every field.
Standard library only. Reads; writes nothing.
"""
import datetime
import glob
import json
import os
import re
import sys
import time

PR = re.compile(r'https://github\.com/([\w.-]+/[\w.-]+)/pull/(\d+)')
ISSUE = re.compile(r'\b([A-Z][A-Z0-9]{1,6})-(\d{1,6})\b')
SPAWN = re.compile(r'You were spawned by `([^`]+)`')
COMMAND = re.compile(r'<command-name>\s*/?([^<]+?)\s*</command-name>')
COMMAND_ARGS = re.compile(r'<command-args>(.*?)</command-args>', re.S)
TURN_TEXT_LIMIT = 400
CLOSING_LIMIT = 700
EDGE_VIAS = ('launch', 'subprocess')
WRITE_VERBS = ('save', 'create', 'update', 'send', 'delete', 'publish', 'edit')
ID_KEYS = ('id', 'issueId', 'parentId', 'project', 'page_id', 'page_ids', 'parent', 'channel_id',
           'thread_ts', 'canvas_id', 'slug', 'ref', 'container', 'calendarId', 'eventId')
GH_PR = re.compile(r'\bgh pr (merge|review|comment)\s+(\d+)([^;&|\n]*)')
GH_REPO = re.compile(r'(?:-R|--repo)[ =](\S+)')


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


def user_turn_text(text):
    """A slash command keeps its name and arguments; other text is kept as typed."""
    name = COMMAND.search(text)
    if name:
        args = COMMAND_ARGS.search(text)
        return {'command': name.group(1).strip(),
                'args': (args.group(1).strip() if args else '')[:TURN_TEXT_LIMIT]}
    text = text.strip()
    if len(text) > TURN_TEXT_LIMIT:
        text = text[:TURN_TEXT_LIMIT // 3] + ' … ' + text[-(TURN_TEXT_LIMIT * 2 // 3):]
    return {'text': text}


def acted_on(c):
    """A write tool call as {tool, ids}: identifier values only, never its body."""
    name, args = c.get('name') or '', c.get('input')
    if not isinstance(args, dict):
        return []
    if name == 'Bash':
        out = []
        for verb, number, rest in GH_PR.findall(args.get('command') or ''):
            ids = {'number': int(number)}
            repo = GH_REPO.search(rest)
            if repo:
                ids['repo'] = repo.group(1)
            out.append({'tool': 'gh pr ' + verb, 'ids': ids})
        return out
    if not name.startswith('mcp__') or 'ntfy' in name:
        return []
    words = re.split(r'[-_]', name.split('__')[-1])
    if not any(w in WRITE_VERBS for w in words[:2]):
        return []
    ids = {}
    for key in ID_KEYS:
        value = args.get(key)
        if isinstance(value, dict):
            value = {k: v for k, v in value.items()
                     if (k == 'id' or k.endswith('_id')) and isinstance(v, (str, int))}
        elif isinstance(value, list):
            value = [v for v in value if isinstance(v, (str, int))]
        elif not isinstance(value, (str, int)):
            value = None
        if value:
            ids[key] = value
    return [{'tool': name, 'ids': ids}]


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


def started_by(d, text):
    """How a session began, read from its first own prompt record."""
    if d.get('turnOrigin') == 'scheduled':
        return 'scheduled', None
    spawn = SPAWN.search(text[:400]) if text else None
    if spawn:
        return 'session', spawn.group(1)
    if d.get('entrypoint') == 'sdk-cli':
        return 'sdk', None
    return 'person', None


def digest(path, sid, sources, copied, copied_links, start, end, zone):
    s = {'session': sid, 'cwd': None, 'names': [], 'started_by': None, 'spawned_by': None,
         'parent': None, 'forked_from': None, 'first': None, 'last': None, 'user_turns': [],
         'prs': set(), 'mentions': {'prs': set(), 'issues': set()}, 'acted_on': [],
         'closing': None, 'closing_at': None}
    for via, src in sources:
        if via in EDGE_VIAS:
            s['parent'] = s['parent'] or src
        elif via == 'fork':
            s['forked_from'] = src

    def at(t):
        return datetime.datetime.fromtimestamp(t, zone).isoformat(timespec='minutes')

    first_prompt_seen, bounds = False, []
    for d in records(path):
        if d.get('type') == 'derived-from' or d.get('uuid') in copied:
            continue
        kind = d.get('type')
        s['cwd'] = s['cwd'] or d.get('cwd')
        if kind in ('custom-title', 'agent-name', 'ai-title'):
            name = d.get('customTitle') or d.get('agentName') or d.get('aiTitle')
            if name and name not in s['names']:
                s['names'].append(name)
            continue
        ts = parse_time(d.get('timestamp'))
        t = ts.timestamp() if ts else None
        in_range = t is not None and start <= t < end
        if kind == 'pr-link':
            key = (d.get('prRepository'), d.get('prNumber'), d.get('timestamp'))
            if key in copied_links:
                continue
            if in_range and d.get('prRepository') and d.get('prNumber'):
                s['prs'].add('{}#{}'.format(d['prRepository'], d['prNumber']))
        elif kind == 'user':
            text = text_of(d.get('message', {}).get('content'))
            origin = kind_of(d.get('origin'))
            if not first_prompt_seen and text is not None and origin in ('human', None) and (
                    not d.get('isMeta') or d.get('turnOrigin') == 'scheduled'):
                first_prompt_seen = True
                s['started_by'], s['spawned_by'] = started_by(d, text)
                if s['spawned_by']:
                    text = None
            if (text is not None and in_range and origin == 'human'
                    and d.get('entrypoint') != 'sdk-cli'):
                turn = user_turn_text(text)
                turn['at'] = at(t)
                if d.get('promptSource') == 'suggestion_accepted':
                    turn['accepted_suggestion'] = True
                s['user_turns'].append(turn)
        elif kind == 'attachment':
            a = d.get('attachment')
            if (in_range and isinstance(a, dict) and a.get('type') == 'queued_command'
                    and kind_of(a.get('origin')) == 'human'):
                text = text_of(a.get('prompt'))
                if text and text.strip():
                    turn = user_turn_text(text)
                    turn['at'] = at(t)
                    turn['queued'] = True
                    s['user_turns'].append(turn)
        elif kind == 'assistant' and in_range:
            for c in d.get('message', {}).get('content', []) or []:
                if isinstance(c, dict) and c.get('type') == 'text' and c.get('text', '').strip():
                    body = c['text']
                    s['mentions']['prs'].update('{}#{}'.format(r, n) for r, n in PR.findall(body))
                    s['mentions']['issues'].update('{}-{}'.format(k, n) for k, n in ISSUE.findall(body))
                    s['closing'] = body.strip()[:CLOSING_LIMIT]
                    s['closing_at'] = at(t)
                elif isinstance(c, dict) and c.get('type') == 'tool_use':
                    for act in acted_on(c):
                        act['at'] = at(t)
                        s['acted_on'].append(act)
        if in_range:
            bounds.append(t)
    if bounds:
        s['first'], s['last'] = at(min(bounds)), at(max(bounds))
    s['prs'] = sorted(s['prs'])
    s['mentions'] = {k: sorted(v) for k, v in s['mentions'].items()}
    return s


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
    indexed, scanned, unreadable = {}, 0, 0
    for path in glob.glob(os.path.join(root, '*', '*.jsonl')):
        try:
            st = os.stat(path)
            if st.st_mtime < start:
                continue
            sid, sources, uuids, links = index(path)
        except OSError:
            unreadable += 1
            continue
        scanned += st.st_size
        indexed[sid] = (path, sources, uuids, links)
    sessions = []
    for sid, (path, sources, _, _) in indexed.items():
        copied, copied_links = set(), set()
        for _, src in sources:
            if src in indexed:
                copied |= indexed[src][2]
                copied_links |= indexed[src][3]
        try:
            s = digest(path, sid, sources, copied, copied_links, start, end, zone)
        except OSError:
            unreadable += 1
            continue
        if s['first']:
            sessions.append(s)
    counts = {}
    for s in sessions:
        counts[s['started_by'] or 'unknown'] = counts.get(s['started_by'] or 'unknown', 0) + 1
    sessions.sort(key=lambda s: s['first'])
    json.dump({'range': [argv[1], argv[2]], 'sessions': sessions,
               'summary': {'projects_dir': root, 'sessions': len(sessions), 'by_start': counts,
                           'user_turns': sum(len(s['user_turns']) for s in sessions),
                           'bytes_scanned': scanned, 'unreadable_files': unreadable,
                           'seconds': round(time.time() - started, 1)}},
              sys.stdout, ensure_ascii=False, indent=1)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))

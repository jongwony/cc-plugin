#!/usr/bin/env python3
"""Digest of the Claude Code sessions active in one time range, for the brief's recent-work section.

Usage: recent-work-digest.py <start-iso> <end-iso> [projects-dir]
  start-iso, end-iso  ISO 8601 with an offset; the range is start-inclusive, end-exclusive.
  projects-dir        default: $CLAUDE_CONFIG_DIR/projects, else ~/.claude/projects.

Prints one JSON object: {"range", "sessions", "summary"}. Each session:
  session, cwd, title, started_by (person | session | scheduled | sdk), spawned_by (the
  spawn line's parent name), forked_from, first and last event in range, user_turns in range
  (candidates for the user's words: text, or a slash command's name and arguments), prs and
  issues named in assistant text in range, and closing (the session's own last assistant text
  in range — a claim of the session, never a verified fact).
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


def stamp(value):
    return datetime.datetime.fromisoformat(value.replace('Z', '+00:00')).timestamp()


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
    return {'text': text.strip()[:TURN_TEXT_LIMIT]}


def read_session(path, start, end, zone):
    s = {'session': os.path.basename(path)[:-len('.jsonl')], 'cwd': None, 'title': None,
         'started_by': None, 'spawned_by': None, 'forked_from': None,
         'first': None, 'last': None, 'user_turns': [], 'prs': set(), 'issues': set(),
         'closing': None, '_uuids': set()}
    first_prompt_seen = False
    with open(path, encoding='utf-8', errors='replace') as fh:
        for line in fh:
            try:
                d = json.loads(line)
            except ValueError:
                continue
            kind = d.get('type')
            s['cwd'] = s['cwd'] or d.get('cwd')
            if kind in ('custom-title', 'agent-name', 'ai-title'):
                s['title'] = d.get('customTitle') or d.get('agentName') or d.get('aiTitle') or s['title']
                continue
            if kind == 'derived-from':
                for src in d.get('sessions') or []:
                    if isinstance(src, dict) and src.get('via') == 'fork':
                        s['forked_from'] = src.get('id')
                continue
            ts = d.get('timestamp')
            t = stamp(ts) if ts else None
            in_range = t is not None and start <= t < end
            if kind == 'user':
                text = text_of(d.get('message', {}).get('content'))
                if text is None:
                    continue
                origin = (d.get('origin') or {}).get('kind')
                if not first_prompt_seen and origin in ('human', None) and not d.get('isMeta'):
                    first_prompt_seen = True
                    spawn = SPAWN.search(text[:400])
                    if spawn:
                        s['started_by'], s['spawned_by'] = 'session', spawn.group(1)
                    elif d.get('turnOrigin') == 'scheduled':
                        s['started_by'] = 'scheduled'
                    elif d.get('promptSource') == 'sdk' or d.get('entrypoint') == 'sdk-cli':
                        s['started_by'] = 'sdk'
                    else:
                        s['started_by'] = 'person'
                    if spawn:
                        continue
                if in_range and origin == 'human' and d.get('promptSource') != 'sdk':
                    turn = user_turn_text(text)
                    turn['at'] = datetime.datetime.fromtimestamp(t, zone).isoformat(timespec='minutes')
                    turn['_key'] = d.get('uuid') or (turn['at'], text[:80])
                    s['user_turns'].append(turn)
                    s['_uuids'].add(turn['_key'])
            elif kind == 'assistant' and in_range:
                for c in d.get('message', {}).get('content', []) or []:
                    if isinstance(c, dict) and c.get('type') == 'text' and c.get('text', '').strip():
                        body = c['text']
                        s['prs'].update(f'{repo}#{n}' for repo, n in PR.findall(body))
                        s['issues'].update(f'{key}-{n}' for key, n in ISSUE.findall(body))
                        s['closing'] = body.strip()[:CLOSING_LIMIT]
            if in_range:
                at = datetime.datetime.fromtimestamp(t, zone).isoformat(timespec='minutes')
                s['first'] = s['first'] or at
                s['last'] = at
    return s


def main(argv):
    if len(argv) < 3:
        print(__doc__, file=sys.stderr)
        return 2
    started = time.time()
    start_dt = datetime.datetime.fromisoformat(argv[1])
    start, end = stamp(argv[1]), stamp(argv[2])
    zone = start_dt.tzinfo or datetime.timezone.utc
    config = os.environ.get('CLAUDE_CONFIG_DIR') or os.path.expanduser('~/.claude')
    root = argv[3] if len(argv) > 3 else os.path.join(config, 'projects')
    sessions, scanned = [], 0
    for path in glob.glob(os.path.join(root, '*', '*.jsonl')):
        try:
            if os.stat(path).st_mtime < start:
                continue
        except OSError:
            continue
        scanned += os.stat(path).st_size
        s = read_session(path, start, end, zone)
        if s['first']:
            sessions.append(s)
    # A fork repeats its parent's turns: each turn is kept once, in the parent.
    by_id = {s['session']: s for s in sessions}
    for s in sessions:
        parent = by_id.get(s['forked_from'])
        if parent:
            s['user_turns'] = [u for u in s['user_turns'] if u['_key'] not in parent['_uuids']]
    counts = {}
    for s in sessions:
        del s['_uuids']
        for u in s['user_turns']:
            del u['_key']
        s['prs'], s['issues'] = sorted(s['prs']), sorted(s['issues'])
        counts[s['started_by'] or 'unknown'] = counts.get(s['started_by'] or 'unknown', 0) + 1
    sessions.sort(key=lambda s: s['first'])
    json.dump({'range': [argv[1], argv[2]], 'sessions': sessions,
               'summary': {'sessions': len(sessions), 'by_start': counts,
                           'user_turns': sum(len(s['user_turns']) for s in sessions),
                           'bytes_scanned': scanned,
                           'seconds': round(time.time() - started, 1)}},
              sys.stdout, ensure_ascii=False, indent=1)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))

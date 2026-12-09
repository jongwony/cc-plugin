#!/usr/bin/env python3
"""Draw a Projections comparison as an SVG node/edge diff.

Usage: draw_svg.py COMPARISON.json OUT.svg [--lang ko|en] [--title TEXT]

COMPARISON.json is what `projections compare <base>...<head> -p <id> --json
--output FILE` writes, from an extractor that emits no `previousIds` and no
volatile declarations: only exact-ID changes are drawn (added, removed,
modified), so a rename is a removal plus an addition. Drawn: every changed
entity, every endpoint of a changed relationship (as context), and the
unchanged relationships among them; every other unchanged item is hidden and
counted.

Marks: added = green solid, removed = red dashed, modified = amber with each
changed field (kind, label, data.<key>) as before -> after, context = grey. A
modified relationship whose ends moved also draws its before edge dashed red,
and its changed fields go on its label. A label written as `name : meaning`
draws the name in monospace (extracted) and the meaning in lighter italic text
(the explainer's reading), on boxes, edge labels and label rows alike.

Exit: 0 wrote OUT.svg (or printed --help); 1 the input could not be drawn or
OUT.svg could not be written, stderr naming the cause and the step to revisit:
not a comparison (the compare output file); no changes in it (the revisions, or
a structure the change leaves as it was, which gets no figure); changes outside
the drawn domain — a declared, split or merge correspondence, or volatile
variation, each named (the extractor); a write failure (the output path); 2
refused before reading (bad arguments, missing input, OUT.svg already exists or
its directory does not).
"""

import argparse
import html
import json
import os
import sys
import unicodedata

W = 300            # box width
PAD = 12
LINE = 17
GAP_X = 48
GAP_Y = 84
MARGIN = 32
LOOP = 44          # how far a self-loop reaches right of its box
LOOP_STEP = 22     # how much farther each further self-loop on one box reaches
LANE = 14          # spacing between back-edge lanes

COLORS = {
    "added": ("#e6f4ea", "#1e7e34"),
    "removed": ("#fdecea", "#c62828"),
    "modified": ("#fff6e0", "#b26a00"),
    "context": ("#ffffff", "#8a939b"),
}
TEXT = {
    "ko": {"added": "추가", "removed": "삭제", "modified": "변경", "context": "맥락 (변경 없음)",
           "mono": "고정폭: 코드에서 추출한 이름", "light": "흐린 기울임: 설명자의 해석",
           "hidden": "변경 없는 항목 {n}개 숨김",
           "undrawn": "끝점을 그릴 수 없는 변경 관계 {n}개"},
    "en": {"added": "added", "removed": "removed", "modified": "modified", "context": "context (unchanged)",
           "mono": "monospace: name extracted from code", "light": "light italic: the explainer's reading",
           "hidden": "{n} unchanged items hidden",
           "undrawn": "{n} changed relationships without drawable ends"},
}


def cw(ch, mono):
    if unicodedata.east_asian_width(ch) in "WF":
        return 13.0
    return 7.9 if mono else 6.8


def tw(text, mono=False):
    return sum(cw(c, mono) for c in text)


def wrap(text, width, mono=False):
    lines, cur, w = [], "", 0.0
    for word in str(text).replace("\n", " ").split(" "):
        sep = " " if cur else ""
        pw = tw(sep + word, mono)
        if w + pw <= width:
            cur, w = cur + sep + word, w + pw
            continue
        if cur:
            lines.append(cur)
            cur, w = "", 0.0
        if tw(word, mono) <= width:
            cur, w = word, tw(word, mono)
            continue
        for c in word:                      # a token wider than a line: hard-break it
            if cur and w + cw(c, mono) > width:
                lines.append(cur)
                cur, w = "", 0.0
            cur += c
            w += cw(c, mono)
    if cur:
        lines.append(cur)
    return lines or [""]


MONO = "ui-monospace, Menlo, monospace"


def label_segs(label):
    """A `name : meaning` label as styled runs: the name monospace, the meaning light italic."""
    name, _, meaning = str(label).partition(" : ")
    return ([(name, "mono")] if name else []) + ([(meaning, "italic")] if meaning else [])


def wrap_segs(segs, width):
    """Wrap styled runs [(text, style)] into lines of runs, breaking as wrap() does."""
    lines, cur, w = [], [], 0.0

    def push(text, style):
        # A space between two runs of different styles ends the earlier run as
        # a no-break space (\u00a0), a marker tspans() strips and replaces with
        # dx: renderers disagree on a space at a tspan's edge.
        nonlocal w
        w += tw(text, style == "mono")
        if cur and cur[-1][1] == style:
            cur[-1] = (cur[-1][0] + text, style)
            return
        if cur and text.startswith(" "):
            cur[-1] = (cur[-1][0] + "\u00a0", cur[-1][1])
            text = text[1:]
        cur.append((text, style))

    for text, style in segs:
        mono = style == "mono"
        for word in str(text).replace("\n", " ").split(" "):
            if not word:
                continue
            sep = " " if cur else ""
            if w + tw(sep + word, mono) <= width:
                push(sep + word, style)
                continue
            if cur:
                lines.append(cur)
                cur, w = [], 0.0
            if tw(word, mono) <= width:
                push(word, style)
                continue
            for c in word:                  # a token wider than a line: hard-break it
                if cur and w + cw(c, mono) > width:
                    lines.append(cur)
                    cur, w = [], 0.0
                push(c, style)
    if cur:
        lines.append(cur)
    return lines or [[("", "plain")]]


def seg_w(line):
    return sum(tw(text, style == "mono") for text, style in line)


def esc(s):
    return html.escape(str(s), quote=True)


def tspans(line, strike=False):
    """One line of styled runs as SVG tspans: monospace names, light italic meanings."""
    out, gap = [], False
    for text, style in line:
        attr = (f' font-family="{MONO}"' if style == "mono"
                else ' font-style="italic" fill-opacity="0.8"' if style == "italic" else "")
        attr += ' text-decoration="line-through"' if strike else ""
        attr += ' dx="0.3em"' if gap else ""        # the one gap between runs
        gap = text.endswith("\u00a0")
        out.append(f'<tspan{attr}>{esc(text[:-1] if gap else text)}</tspan>')
    return "".join(out)


def val_segs(v, label):
    """A field value as styled runs: '—' for absent, `""` for the empty string."""
    if v is None:
        return [("—", "plain")]
    if v == "":
        return [('""', "plain")]
    return (label_segs(v) or [('""', "plain")]) if label else [(fmt(v), "plain")]


def fmt(v):
    return v if isinstance(v, str) else json.dumps(v, ensure_ascii=False)


OWN = ("kind", "label")


def field_value(item, field):
    """An item's own field (kind, label) or, as `data.<key>`, one of its data values; None marks absence."""
    if field.startswith("data."):
        return (item.get("data") or {}).get(field[5:])
    return item.get(field)


def field_diff(b, a):
    """(field, before, after) for every compared field that differs. Own fields keep
    their names; data keys are named `data.<key>`, so the two never collide."""
    fields = list(OWN) + [f"data.{k}" for k in sorted(set(b.get("data") or {}) | set(a.get("data") or {}))]
    return [(f, field_value(b, f), field_value(a, f)) for f in fields if field_value(b, f) != field_value(a, f)]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("comparison")
    ap.add_argument("out")
    ap.add_argument("--lang", choices=["ko", "en"], default="en")
    ap.add_argument("--title", default=None)
    try:
        a = ap.parse_args()
    except SystemExit as e:
        return 0 if e.code == 0 else 2
    if not os.path.isfile(a.comparison):
        print(f"no such file: {a.comparison}", file=sys.stderr)
        return 2
    if os.path.exists(a.out):
        print(f"refusing to overwrite {a.out}", file=sys.stderr)
        return 2
    if not os.path.isdir(os.path.dirname(os.path.abspath(a.out))):
        print(f"no such directory for {a.out}", file=sys.stderr)
        return 2
    t = TEXT[a.lang]
    try:
        doc = json.load(open(a.comparison, encoding="utf-8"))
        before = doc["before"]["extraction"]
        after = doc["after"]["extraction"]
        changes = doc["comparison"]["changes"]
        EB = {e["id"]: e for e in before.get("entities", [])}
        EA = {e["id"]: e for e in after.get("entities", [])}
        RB = {r["id"]: r for r in before.get("relationships", [])}
        RA = {r["id"]: r for r in after.get("relationships", [])}
    except (OSError, ValueError, KeyError, TypeError) as e:
        print(f"not a projections comparison ({e}): revisit the compare step's --json --output file", file=sys.stderr)
        return 1

    # Only exact-ID changes are drawn. A change that pairs different IDs, or that
    # carries volatile variation, comes from `previousIds` or volatile
    # declarations the extractor is not to emit: name each and refuse.
    ent_items, rel_items = [], []      # (id, state)
    covered = {"entities": set(), "relationships": set()}
    refused = []
    for ch in changes:
        coll = ch.get("collection")
        if coll not in covered:
            continue
        status, corr = ch.get("status"), ch.get("correspondence")
        if corr in ("declared", "split", "merge") or ch.get("varied"):
            pair = f"{', '.join(ch.get('before') or [])} -> {', '.join(ch.get('after') or [])}"
            refused.append(f"{coll} {ch.get('id')}: {corr if corr in ('declared', 'split', 'merge') else 'volatile variation'} ({pair})")
            continue
        if status not in ("added", "removed", "modified"):
            continue
        (ent_items if coll == "entities" else rel_items).append((ch["id"], status))
        covered[coll].add(ch["id"])
    if refused:
        print("changes outside the drawn domain: revisit the extractor, which is to emit no previousIds "
              "and no volatile declarations:\n  " + "\n  ".join(refused), file=sys.stderr)
        return 1

    nodes = {}
    for key, st in ent_items:
        if (EA if st != "removed" else EB).get(key) is not None:
            nodes[key] = st

    def ent(i):
        return EA.get(i) or EB.get(i)

    # Edges: from, to, kind, state, label lines. A rewired relationship's before
    # edge is keyed by a tuple, which no extracted (string) ID can equal.
    edges = {}
    undrawn = set()

    def head_lines(r, st, kind_changed=False):
        """The pill's opening lines, wrapped: kind and the label's name (monospace), then,
        on a changed edge, its meaning (light italic)."""
        name, _, meaning = (r.get("label") or "").partition(" : ")
        kind = r.get("kind", "") if not kind_changed else ""
        segs = [(kind, "plain")] if kind else []
        if name:
            segs += ([("·", "plain")] if segs else []) + [(name, "mono")]
        lines = wrap_segs(segs, 260) if segs else []
        if meaning and st != "context":
            lines += wrap_segs([(meaning, "italic")], 260)
        return lines

    def edge_lines(r, st, diffs):
        lines = head_lines(r, st, any(k == "kind" for k, _, _ in diffs))
        for k, old, new in diffs:
            lab = k == "label"
            lines += wrap_segs([(f"{k}:", "plain")] + val_segs(old, lab) + [("→", "plain")] + val_segs(new, lab), 260)
        return lines or [[("", "plain")]]

    for key, st in rel_items:
        r = (RA if st != "removed" else RB).get(key)
        if r is None:
            undrawn.add(key)
            continue
        diffs = []
        if st == "modified" and key in RB:
            rb = RB[key]
            diffs = [(k, rb[k], r[k]) for k in ("from", "to") if rb[k] != r[k]] + field_diff(rb, r)
            if (rb["from"], rb["to"]) != (r["from"], r["to"]):
                edges[("before", key)] = {"from": rb["from"], "to": rb["to"], "kind": rb.get("kind", ""),
                                          "state": "removed", "lines": head_lines(rb, "removed") or [[("", "plain")]]}
        edges[key] = {"from": r["from"], "to": r["to"], "kind": r.get("kind", ""), "state": st,
                      "lines": edge_lines(r, st, diffs)}
    for i, e in list(edges.items()):
        if not all(end in nodes or ent(end) for end in (e["from"], e["to"])):
            undrawn.add(i if isinstance(i, str) else i[1])
            del edges[i]
            continue
        for end in (e["from"], e["to"]):
            nodes.setdefault(end, "context")
    for i, r in RA.items():
        if i not in covered["relationships"] and r["from"] in nodes and r["to"] in nodes:
            edges[i] = {"from": r["from"], "to": r["to"], "kind": r.get("kind", ""),
                        "state": "context", "lines": head_lines(r, "context") or [[("", "plain")]]}
    if not nodes:
        print("no changed items to draw: the comparison is empty or names no item its extractions hold; "
              "revisit the revisions, or the structure: one the change leaves as it was has no figure",
              file=sys.stderr)
        return 1
    shown_e = covered["entities"] | set(nodes)
    shown_r = covered["relationships"] | {i for i, e in edges.items() if e["state"] == "context"}
    hidden = len((set(EB) | set(EA)) - shown_e) + len((set(RB) | set(RA)) - shown_r)

    # Box contents and heights.
    rows_of = {}
    for u, st in nodes.items():
        e = (EB if st == "removed" else EA).get(u) or ent(u)
        name, _, meaning = (e.get("label") or u).partition(" : ")
        rows = [("kind", e.get("kind", ""))]
        rows += [("name", ln) for ln in wrap(name, W - 2 * PAD, mono=True)]
        rows += [("meaning", ln) for ln in wrap(meaning, W - 2 * PAD)] if meaning else []
        if st == "modified":
            diffs = field_diff(EB[u], e) if u in EB else []
            for k, old, new in diffs:
                rows.append(("key", k))
                for tag, v in (("old", old), ("new", new)):
                    vl = wrap_segs(val_segs(v, k == "label"), W - 2 * PAD - 12)
                    rows += [(tag, vl[0])] + [(tag if tag == "old" else "new+", ln) for ln in vl[1:]]
        rows.append(("badge", t[st]))
        rows_of[u] = (rows, PAD + len(rows) * LINE + PAD // 2)

    def label_w(lines):
        return max(seg_w(s) for s in lines) + 10

    # Layers: longest path over the drawn edges, cycles broken by DFS order.
    loops = [i for i, e in edges.items() if e["from"] == e["to"]]
    elist = [i for i, e in edges.items() if e["from"] != e["to"]]
    out = {u: [] for u in nodes}
    for i in elist:
        out[edges[i]["from"]].append(edges[i]["to"])
    state, order, back = {}, [], set()

    def dfs(u):
        state[u] = 1
        for v in sorted(out[u]):
            if state.get(v) == 1:
                back.add((u, v))
            elif v not in state:
                dfs(v)
        state[u] = 2
        order.append(u)

    for u in sorted(nodes):
        if u not in state:
            dfs(u)
    layer = {u: 0 for u in nodes}
    for u in reversed(order):
        for v in out[u]:
            if (u, v) not in back:
                layer[v] = max(layer[v], layer[u] + 1)

    # A forward edge spanning several layers runs through one dummy slot per
    # layer it crosses, so it is routed between boxes instead of through them.
    # Self-loops on one box nest, each reaching farther right than the one before,
    # and widen the box's slot to hold them and their labels. Dummy slots are
    # keyed by tuples, which no extracted (string) ID can equal.
    width_of = {u: W for u in nodes}
    loops_at = {}
    for i in sorted(loops, key=lambda i: (edges[i]["state"] == "context", str(i))):
        loops_at.setdefault(edges[i]["from"], []).append(i)
    for u, ls in loops_at.items():
        reach = LOOP + LOOP_STEP * (len(ls) - 1)
        width_of[u] = W + reach + 6 + max(label_w(edges[i]["lines"]) for i in ls)
    chain, backs = {}, []
    for i in elist:
        u, v = edges[i]["from"], edges[i]["to"]
        if (u, v) in back:
            backs.append(i)
            continue
        c = [u]
        for k in range(layer[u] + 1, layer[v]):
            d = ("slot", i, k)
            layer[d] = k
            width_of[d] = 18
            c.append(d)
        chain[i] = c + [v]
    succ = {u: [] for u in layer}
    pred = {u: [] for u in layer}
    for c in chain.values():
        for p, q in zip(c, c[1:]):
            succ[p].append(q)
            pred[q].append(p)
    layers = {}
    for u in sorted(layer, key=str):
        layers.setdefault(layer[u], []).append(u)

    def bary(us, nbrs, pos):
        def key(u):
            ps = [pos[n] for n in nbrs[u] if n in pos]
            return sum(ps) / len(ps) if ps else pos.get(u, 1e9)
        us.sort(key=key)

    for _ in range(8):
        for k in sorted(layers)[1:]:
            bary(layers[k], pred, {u: n for n, u in enumerate(layers[k - 1])})
        for k in sorted(layers, reverse=True)[1:]:
            bary(layers[k], succ, {u: n for n, u in enumerate(layers.get(k + 1, []))})

    def row_w(row):
        return sum(width_of[u] for u in row) + (len(row) - 1) * GAP_X

    # Back edges leave their source's layer through the gap below it and enter
    # their target's layer through the gap above it. Each gap holds its own runs,
    # numbered within that gap, and grows to fit them; gap k lies under layer k.
    below, above = {}, {}
    for i in sorted(backs, key=lambda i: (layer[edges[i]["from"]] - layer[edges[i]["to"]], str(i))):
        below.setdefault(layer[edges[i]["from"]], []).append(i)
        above.setdefault(layer[edges[i]["to"]] - 1, []).append(i)

    # A forward edge's label sits in the gap above its target's layer; the gap is
    # tall enough to stack every such label, so parallel edges keep theirs apart.
    stack = {}
    for i, c in chain.items():
        g = layer[c[-1]] - 1
        stack[g] = stack.get(g, 0) + 20 + 18 * (len(edges[i]["lines"]) - 1)

    def gap_h(k):
        return max(GAP_Y, 2 * 12 + LANE * (len(below.get(k, [])) + len(above.get(k, []))) + 36,
                   stack.get(k, 0) + 28)

    # Legend: the title, then the four marks, then the reading key on its own line.
    title = a.title or doc["after"].get("projection", {}).get("title", "")
    marks_w = sum(28 + tw(t[st]) + 22 for st in ("added", "removed", "modified", "context"))
    key_w = tw(t["mono"], True) + 22 + tw(t["light"])
    legend_w = max(marks_w, key_w, tw(title) * 15 / 12 if title else 0)
    legend_h = 84 + LANE * len(above.get(-1, []))
    width = MARGIN * 2 + max(legend_w, max(row_w(r) for r in layers.values()))
    xy, lay_y, lay_h, y = {}, {}, {}, MARGIN + legend_h
    last = max(layers)
    for k in sorted(layers):
        row = layers[k]
        x = (width - row_w(row)) / 2
        h = max([rows_of[u][1] for u in row if u in rows_of] or [20])
        lay_y[k], lay_h[k] = y, h
        for u in row:
            xy[u] = (x, y)
            x += width_of[u] + GAP_X
        y += h + (gap_h(k) if k != last else 0)
    height = y + 12 + LANE * len(below.get(last, [])) + MARGIN + 24

    def center(u):
        return xy[u][0] + (W if u in nodes else width_of[u]) / 2

    # Lanes stand right of every slot in the layers their edge spans, inner spans
    # first, each far enough from the next to hold its own label between them.
    lane, edge_x = {}, 0.0
    for i in sorted(backs, key=lambda i: (layer[edges[i]["from"]] - layer[edges[i]["to"]], str(i))):
        u, v = edges[i]["from"], edges[i]["to"]
        span = [q for q in layer if layer[v] <= layer[q] <= layer[u]]
        lane[i] = max(max(xy[q][0] + width_of[q] for q in span) + 20, edge_x)
        edge_x = lane[i] + 6 + label_w(edges[i]["lines"]) + 12
        width = max(width, edge_x + MARGIN)

    # Every edge label counts toward the picture's size, so none is cut off.
    width = max(width, max((label_w(e["lines"]) for e in edges.values()), default=0) + 2 * MARGIN)
    svg = []

    lx, ly = MARGIN, MARGIN
    if title:
        svg.append(f'<text x="{lx}" y="{ly + 4}" font-size="15" font-weight="600" fill="#121212">{esc(title)}</text>')
    lx2, ly2 = MARGIN, ly + 26
    for st in ("added", "removed", "modified", "context"):
        fill, stroke = COLORS[st]
        dash = ' stroke-dasharray="6 4"' if st == "removed" else ""
        svg.append(f'<rect x="{lx2}" y="{ly2 - 10}" width="22" height="12" rx="2" fill="{fill}" stroke="{stroke}" stroke-width="1.6"{dash}/>')
        svg.append(f'<text x="{lx2 + 28}" y="{ly2}" font-size="12" fill="#333">{esc(t[st])}</text>')
        lx2 += 28 + tw(t[st]) + 22
    lx2, ly2 = MARGIN, ly2 + 22
    svg.append(f'<text x="{lx2}" y="{ly2}" font-size="12" font-family="ui-monospace, Menlo, monospace" fill="#121212">{esc(t["mono"])}</text>')
    lx2 += tw(t["mono"], True) + 22
    svg.append(f'<text x="{lx2}" y="{ly2}" font-size="12" font-style="italic" fill="#6b7680">{esc(t["light"])}</text>')

    # Edges first, under the boxes. Every edge, forward or back, takes a port of
    # its own on each box, spread in the order of where the edge goes next, so
    # edges leaving or entering one box neither cross nor share a point there.
    # Back edges take the right-hand ports, the outermost lane leftmost: its run
    # lies farthest from the box, so no run crosses another back edge's stub.
    outs, ins = {}, {}
    for i, c in chain.items():
        outs.setdefault(c[0], []).append(((0, center(c[1])), i))
        ins.setdefault(c[-1], []).append(((0, center(c[-2])), i))
    for i in lane:
        outs.setdefault(edges[i]["from"], []).append(((1, -lane[i]), i))
        ins.setdefault(edges[i]["to"], []).append(((1, -lane[i]), i))
    port_out, port_in = {}, {}
    for u, lst in outs.items():
        for n, (_, i) in enumerate(sorted(lst, key=lambda p: (p[0], str(p[1])))):
            port_out[i] = xy[u][0] + W * (n + 1) / (len(lst) + 1)
    for u, lst in ins.items():
        for n, (_, i) in enumerate(sorted(lst, key=lambda p: (p[0], str(p[1])))):
            port_in[i] = xy[u][0] + W * (n + 1) / (len(lst) + 1)

    labels = []                          # (anchor x, anchor y, lines, stroke, lane extent or None, state)
    strokes = []                         # thin rectangles a label must not sit on
    for i in sorted(edges, key=lambda i: (edges[i]["state"] != "context", str(i))):
        e = edges[i]
        st, u, v = e["state"], e["from"], e["to"]
        hu = rows_of[u][1]
        if i in loops:
            # The k-th loop on a box reaches LOOP_STEP farther and spans more of
            # the box's side than the (k-1)-th, so nested loops never coincide.
            x, yy = xy[u]
            k, nk = loops_at[u].index(i), len(loops_at[u])
            reach = LOOP + LOOP_STEP * k
            half = hu * (0.12 + 0.30 * (k + 1) / nk) / 2 + 4
            x1, y1, y2 = x + W, yy + hu / 2 - half, yy + hu / 2 + half
            d = f"M{x1:.1f},{y1:.1f} C{x1 + reach:.1f},{y1 - 8:.1f} {x1 + reach:.1f},{y2 + 8:.1f} {x1 + 2:.1f},{y2:.1f}"
            strokes.append((x1, y1 - 8, reach, y2 - y1 + 16))
            lab = (x + W + LOOP + LOOP_STEP * (nk - 1) + 6, (y1 + y2) / 2, None)
        elif i in lane:
            # Down from u into the gap below its layer, across to the lane, up to
            # the gap above v's layer, across, and down into v: all clear of boxes.
            gb, gt = layer[u], layer[v] - 1
            sx, sy = port_out[i], xy[u][1] + hu
            tx, ty = port_in[i], xy[v][1]
            yb = lay_y[gb] + lay_h[gb] + 12 + LANE * below[gb].index(i)
            yt = lay_y[gt + 1] - 12 - LANE * above[gt].index(i)
            d = f"M{sx:.1f},{sy:.1f} V{yb:.1f} H{lane[i]:.1f} V{yt:.1f} H{tx:.1f} V{ty - 2:.1f}"
            strokes += [(sx - 2, sy, 4, yb - sy), (min(sx, lane[i]), yb - 2, abs(lane[i] - sx), 4),
                        (lane[i] - 2, yt, 4, yb - yt), (min(tx, lane[i]), yt - 2, abs(lane[i] - tx), 4),
                        (tx - 2, yt, 4, ty - yt)]
            lab = (lane[i] + 6, (yb + yt) / 2, (yt, yb))
        else:
            # Straight down to the bottom of u's layer first, so the curve never
            # runs behind a taller box beside u.
            c = chain[i]
            sx, sy = port_out[i], xy[u][1] + hu
            ylb = lay_y[layer[u]] + lay_h[layer[u]]
            tx, ty = port_in[i], xy[v][1]
            if ylb > sy:
                strokes.append((sx - 2, sy, 4, ylb - sy))
            pts = [(sx, ylb)]
            for q in c[1:-1]:
                qx = center(q)
                pts += [(qx, lay_y[layer[q]]), (qx, lay_y[layer[q]] + lay_h[layer[q]])]
            pts.append((tx, ty - 2))
            d = f"M{sx:.1f},{sy:.1f} L{pts[0][0]:.1f},{pts[0][1]:.1f}"
            for n in range(0, len(pts) - 1, 2):
                (x1, y1), (x2, y2) = pts[n], pts[n + 1]
                m = (y1 + y2) / 2
                d += f" C{x1:.1f},{m:.1f} {x2:.1f},{m:.1f} {x2:.1f},{y2:.1f}"
                if n + 2 < len(pts):
                    d += f" L{pts[n + 2][0]:.1f},{pts[n + 2][1]:.1f}"
            lab = ((pts[-2][0] + pts[-1][0]) / 2, (pts[-2][1] + pts[-1][1]) / 2, False)
        stroke = COLORS[st][1]
        dash = ' stroke-dasharray="7 5"' if st == "removed" else ""
        wdt = 1.2 if st == "context" else 2
        svg.append(f'<path d="{d}" fill="none" stroke="{stroke}" stroke-width="{wdt}"{dash} marker-end="url(#arr-{st})"/>')
        labels.append((lab[0], lab[1], e["lines"], stroke, lab[2], st))

    # Labels of changed edges are placed first, each at the nearest spot that
    # overlaps no box, no back-edge stroke, no other label and not the legend.
    # A back edge's label stays beside its own lane, between it and the next one.
    # No label starts above or left of the picture's origin; the picture then
    # grows right and down to hold every label placed.
    solid = [(xy[u][0], xy[u][1], W, rows_of[u][1]) for u in nodes]
    solid.append((MARGIN - 4, 0, legend_w + 8, MARGIN + 54))

    def hits(r, others):
        x, y, w, h = r
        return any(x < ox + ow and ox < x + w and y < oy + oh and oy < y + h for ox, oy, ow, oh in others)

    def clamp(x, y, w, h):
        return (max(x, 2), max(y, 2), w, h)

    def free(r):
        return (not hits(r, solid) and not hits(r, strokes)
                and not hits((r[0] - 2, r[1] - 2, r[2] + 4, r[3] + 4), placed))

    placed = []
    for x, y, lines, stroke, extent, st in sorted(labels, key=lambda l: l[5] == "context"):
        lw, hb = label_w(lines), 16 + 18 * (len(lines) - 1)
        if extent:                               # a lane: slide along it
            yt, yb = extent
            steps = range(0, int(yb - yt) + 18, 18)
            spots = sorted({(0, s) for s in steps} | {(0, -s) for s in steps}, key=lambda p: abs(p[1]))
            spots = [p for p in spots if yt <= y - 10 + p[1] and y - 10 + p[1] + hb <= yb] or [(0, 0)]
            x0 = x
        else:
            x0 = x if extent is None else x - lw / 2
            reach = max(54, int(max(stack.values(), default=0)))
            spots = sorted(((dx, dy) for s in range(0, reach + 1, 9) for dy in {s, -s}
                            for dx in (0, lw + 6, -(lw + 6))),
                           key=lambda p: (abs(p[0]) > 0, abs(p[1])))
        r = next((c for c in (clamp(x0 + dx, y - 10 + dy, lw, hb) for dx, dy in spots) if free(c)), None)
        if r is None:                            # nothing free nearby: go down until free
            r = clamp(x0, y - 10, lw, hb)
            while not extent and not free(r):
                r = (r[0], r[1] + 9, lw, hb)
        placed.append(r)
        for n, s in enumerate(lines):
            ry = r[1] + 18 * n
            svg.append(f'<rect x="{r[0]:.1f}" y="{ry:.1f}" width="{lw:.1f}" height="16" rx="8" fill="#fbfaf7" stroke="{stroke}" stroke-width="0.8"/>')
            svg.append(f'<text x="{r[0] + lw / 2:.1f}" y="{ry + 12:.1f}" font-size="11" text-anchor="middle" fill="{stroke}">{tspans(s)}</text>')
    # The footer notes take a band of their own below everything placed.
    notes = [t["hidden"].format(n=hidden)] if hidden > 0 else []
    notes += [t["undrawn"].format(n=len(undrawn))] if undrawn else []
    width = max([width] + [x + w + MARGIN for x, _, w, _ in placed] + [tw(s) + 2 * MARGIN for s in notes])
    height = max([height] + [y + h + MARGIN for _, y, _, h in placed]) + 16 * len(notes)

    # Boxes.
    for u, st in nodes.items():
        x, y = xy[u]
        fill, stroke = COLORS[st]
        rows, h = rows_of[u]
        dash = ' stroke-dasharray="7 5"' if st == "removed" else ""
        svg.append(f'<rect x="{x:.1f}" y="{y:.1f}" width="{W}" height="{h}" rx="7" fill="{fill}" stroke="{stroke}" stroke-width="1.8"{dash}/>')
        cy = y + PAD + 10
        for kind, txt in rows:
            if kind == "kind":
                svg.append(f'<text x="{x + PAD:.1f}" y="{cy:.1f}" font-size="11" fill="#6b7680">{esc(txt)}</text>')
            elif kind == "name":
                svg.append(f'<text x="{x + PAD:.1f}" y="{cy:.1f}" font-size="13" font-weight="600" font-family="ui-monospace, Menlo, monospace" fill="#121212">{esc(txt)}</text>')
            elif kind == "meaning":
                svg.append(f'<text x="{x + PAD:.1f}" y="{cy:.1f}" font-size="12" font-style="italic" fill="#6b7680">{esc(txt)}</text>')
            elif kind == "key":
                svg.append(f'<text x="{x + PAD:.1f}" y="{cy:.1f}" font-size="11" font-weight="600" fill="#5b4a1c">{esc(txt)}</text>')
            elif kind == "old":
                svg.append(f'<text x="{x + PAD + 12:.1f}" y="{cy:.1f}" font-size="12" fill="#c62828">{tspans(txt, strike=txt != [("—", "plain")])}</text>')
            elif kind == "new":
                svg.append(f'<text x="{x + PAD:.1f}" y="{cy:.1f}" font-size="12" fill="#1e7e34">→ </text>'
                           f'<text x="{x + PAD + 12:.1f}" y="{cy:.1f}" font-size="12" fill="#1e7e34">{tspans(txt)}</text>')
            elif kind == "new+":
                svg.append(f'<text x="{x + PAD + 12:.1f}" y="{cy:.1f}" font-size="12" fill="#1e7e34">{tspans(txt)}</text>')
            elif kind == "badge":
                svg.append(f'<text x="{x + W - PAD:.1f}" y="{cy:.1f}" font-size="11" font-weight="600" text-anchor="end" fill="{stroke}">{esc(txt)}</text>')
            cy += LINE
    for n, s in enumerate(reversed(notes)):
        svg.append(f'<text x="{width - MARGIN:.0f}" y="{height - 14 - 16 * n:.0f}" font-size="12" text-anchor="end" fill="#6b7680">{esc(s)}</text>')
    head = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width:.0f} {height:.0f}" '
            f'width="{width:.0f}" height="{height:.0f}" style="max-width:100%;height:auto" '
            f'font-family="Inter, -apple-system, \'Apple SD Gothic Neo\', sans-serif">', '<defs>']
    for st, (_, stroke) in COLORS.items():
        head.append(f'<marker id="arr-{st}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" '
                    f'orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="{stroke}"/></marker>')
    head += ['</defs>', '<rect width="100%" height="100%" fill="#fbfaf7"/>']
    svg = head + svg + ["</svg>"]
    try:
        with open(a.out, "x", encoding="utf-8") as f:
            f.write("\n".join(svg))
    except OSError as e:
        print(f"cannot write {a.out} ({e}): revisit the output path", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

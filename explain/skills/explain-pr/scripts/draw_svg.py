#!/usr/bin/env python3
"""Draw a Projections comparison as an SVG node/edge diff.

Usage: draw_svg.py COMPARISON.json OUT.svg [--lang ko|en] [--title TEXT]

COMPARISON.json is what `projections compare <base>..<head> -p <id> --json
--output FILE` writes. Drawn: every changed entity, every endpoint of a changed
relationship (as context), and the unchanged relationships among them; every
other unchanged item is hidden and counted.

Marks: added = green solid, removed = red dashed, modified = amber with each
changed data field as before -> after, context = grey. A label written as
`name : meaning` draws the name in monospace (extracted) and the meaning in
lighter italic text (the explainer's reading).

Exit: 0 wrote OUT.svg; 1 the input could not be drawn; 2 refused before
reading (bad arguments, missing input, OUT.svg already exists).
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

COLORS = {
    "added": ("#e6f4ea", "#1e7e34"),
    "removed": ("#fdecea", "#c62828"),
    "modified": ("#fff6e0", "#b26a00"),
    "context": ("#ffffff", "#8a939b"),
}
TEXT = {
    "ko": {"added": "추가", "removed": "삭제", "modified": "변경", "context": "맥락 (변경 없음)",
           "mono": "고정폭: 코드에서 추출한 이름", "light": "흐린 기울임: Claude의 해석",
           "hidden": "변경 없는 항목 {n}개 숨김"},
    "en": {"added": "added", "removed": "removed", "modified": "modified", "context": "context (unchanged)",
           "mono": "monospace: name extracted from code", "light": "light italic: the explainer's reading",
           "hidden": "{n} unchanged items hidden"},
}


def cw(ch, mono):
    if unicodedata.east_asian_width(ch) in "WF":
        return 13.0
    return 7.4 if mono else 6.8


def wrap(text, width, mono=False):
    lines, cur, w = [], "", 0.0
    for word in text.replace("\n", " ").split(" "):
        piece = (" " if cur else "") + word
        pw = sum(cw(c, mono) for c in piece)
        if cur and w + pw > width:
            lines.append(cur)
            cur, w = word, sum(cw(c, mono) for c in word)
            continue
        if not cur and pw > width:          # one long token: hard-break it
            for c in word:
                if w + cw(c, mono) > width and cur:
                    lines.append(cur)
                    cur, w = "", 0.0
                cur += c
                w += cw(c, mono)
            continue
        cur += piece
        w += pw
    if cur:
        lines.append(cur)
    return lines or [""]


def esc(s):
    return html.escape(str(s), quote=True)


def fmt(v):
    return v if isinstance(v, str) else json.dumps(v, ensure_ascii=False)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("comparison")
    ap.add_argument("out")
    ap.add_argument("--lang", choices=["ko", "en"], default="en")
    ap.add_argument("--title", default=None)
    try:
        a = ap.parse_args()
    except SystemExit:
        return 2
    if not os.path.isfile(a.comparison):
        print(f"no such file: {a.comparison}", file=sys.stderr)
        return 2
    if os.path.exists(a.out):
        print(f"refusing to overwrite {a.out}", file=sys.stderr)
        return 2
    t = TEXT[a.lang]
    try:
        doc = json.load(open(a.comparison, encoding="utf-8"))
        before = doc["before"]["extraction"]
        after = doc["after"]["extraction"]
        changes = doc["comparison"]["changes"]
    except (OSError, ValueError, KeyError, TypeError) as e:
        print(f"not a projections comparison: {e}", file=sys.stderr)
        return 1

    ents = {"before": {e["id"]: e for e in before.get("entities", [])},
            "after": {e["id"]: e for e in after.get("entities", [])}}
    rels = {"before": {r["id"]: r for r in before.get("relationships", [])},
            "after": {r["id"]: r for r in after.get("relationships", [])}}

    ent_status, rel_status = {}, {}
    for ch in changes:
        side = "after" if ch["status"] != "removed" else "before"
        ids = ch.get(side) or [ch["id"]]
        for i in ids:
            (ent_status if ch["collection"] == "entities" else rel_status)[i] = ch["status"]

    def ent(i):
        return ents["after"].get(i) or ents["before"].get(i)

    def rel(i):
        return rels["after"].get(i) or rels["before"].get(i)

    nodes = {i: s for i, s in ent_status.items() if ent(i)}
    for i in rel_status:
        r = rel(i)
        for end in (r["from"], r["to"]):
            if ent(end):
                nodes.setdefault(end, "context")
    edges = {i: s for i, s in rel_status.items() if rel(i)}
    for i, r in rels["after"].items():
        if i not in edges and r["from"] in nodes and r["to"] in nodes:
            edges[i] = "context"
    total = len(set(ents["before"]) | set(ents["after"])) + len(set(rels["before"]) | set(rels["after"]))
    hidden = total - len(nodes) - len(edges)
    if not nodes:
        print("no changed items to draw", file=sys.stderr)
        return 1

    # Box contents and heights.
    boxes = {}
    for i, st in nodes.items():
        e = ent(i)
        name, _, meaning = e.get("label", i).partition(" : ")
        rows = [("kind", e.get("kind", ""))]
        rows += [("name", ln) for ln in wrap(name, W - 2 * PAD, mono=True)]
        rows += [("meaning", ln) for ln in wrap(meaning, W - 2 * PAD)] if meaning else []
        if st == "modified":
            b = ents["before"].get(i, {}).get("data", {}) or {}
            f = ents["after"].get(i, {}).get("data", {}) or {}
            for k in sorted(set(b) | set(f)):
                if b.get(k) != f.get(k):
                    rows.append(("key", k))
                    if k in b:
                        rows += [("old", ln) for ln in wrap(fmt(b[k]), W - 2 * PAD - 12)]
                    if k in f:
                        new = wrap(fmt(f[k]), W - 2 * PAD - 12)
                        rows += [("new", new[0])] + [("new+", ln) for ln in new[1:]]
        rows.append(("badge", t[st]))
        boxes[i] = (rows, PAD + len(rows) * LINE + PAD // 2)

    # Layers: longest path over the drawn edges, cycles broken by DFS order.
    elist = []
    for i in edges:
        r = rel(i)
        if r["from"] in nodes and r["to"] in nodes and r["from"] != r["to"]:
            elist.append(i)
    out = {i: [] for i in nodes}
    for i in elist:
        out[rel(i)["from"]].append(rel(i)["to"])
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

    # An edge spanning several layers runs through one dummy slot per layer it
    # crosses, so it is routed between boxes instead of through them.
    chain = {}
    width_of = {u: W for u in nodes}
    for i in elist:
        u, v = rel(i)["from"], rel(i)["to"]
        if (u, v) in back:
            chain[i] = [u, v]
            continue
        c = [u]
        for k in range(layer[u] + 1, layer[v]):
            d = f"~{i}~{k}"
            layer[d] = k
            width_of[d] = 18
            c.append(d)
        chain[i] = c + [v]
    succ = {u: [] for u in layer}
    pred = {u: [] for u in layer}
    for c in chain.values():
        for p, q in zip(c, c[1:]):
            if layer[q] > layer[p]:
                succ[p].append(q)
                pred[q].append(p)
    layers = {}
    for u in sorted(layer):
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

    width = MARGIN * 2 + max(row_w(r) for r in layers.values())
    legend_h = 64
    xy, lay_y, lay_h, y = {}, {}, {}, MARGIN + legend_h
    for k in sorted(layers):
        row = layers[k]
        x = (width - row_w(row)) / 2
        h = max([boxes[u][1] for u in row if u in boxes] or [20])
        lay_y[k], lay_h[k] = y, h
        for u in row:
            xy[u] = (x, y)
            x += width_of[u] + GAP_X
        y += h + GAP_Y
    height = y - GAP_Y + MARGIN + 24

    svg = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width:.0f} {height:.0f}" '
           f'width="{width:.0f}" height="{height:.0f}" font-family="Inter, -apple-system, \'Apple SD Gothic Neo\', sans-serif">',
           '<defs>']
    for st, (_, stroke) in COLORS.items():
        svg.append(f'<marker id="arr-{st}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" '
                   f'orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="{stroke}"/></marker>')
    svg.append('</defs>')
    svg.append('<rect width="100%" height="100%" fill="#fbfaf7"/>')

    # Legend.
    lx, ly = MARGIN, MARGIN
    title = a.title or doc["after"].get("projection", {}).get("title", "")
    if title:
        svg.append(f'<text x="{lx}" y="{ly + 4}" font-size="15" font-weight="600" fill="#121212">{esc(title)}</text>')
    lx2, ly2 = MARGIN, ly + 26
    for st in ("added", "removed", "modified", "context"):
        fill, stroke = COLORS[st]
        dash = ' stroke-dasharray="6 4"' if st == "removed" else ""
        svg.append(f'<rect x="{lx2}" y="{ly2 - 10}" width="22" height="12" rx="2" fill="{fill}" stroke="{stroke}" stroke-width="1.6"{dash}/>')
        svg.append(f'<text x="{lx2 + 28}" y="{ly2}" font-size="12" fill="#333">{esc(t[st])}</text>')
        lx2 += 28 + sum(cw(c, False) for c in t[st]) + 22
    svg.append(f'<text x="{lx2}" y="{ly2}" font-size="12" font-family="ui-monospace, Menlo, monospace" fill="#121212">{esc(t["mono"])}</text>')
    lx2 += sum(cw(c, True) for c in t["mono"]) + 22
    svg.append(f'<text x="{lx2}" y="{ly2}" font-size="12" font-style="italic" fill="#6b7680">{esc(t["light"])}</text>')

    # Edges first, under the boxes. Ports on a box are spread in the order of
    # where each edge goes next, so edges leaving one box do not cross there.
    def nxt_x(c, at):
        q = c[at]
        return xy[q][0] + width_of[q] / 2

    outs, ins = {}, {}
    for i, c in chain.items():
        outs.setdefault(c[0], []).append((nxt_x(c, 1), i))
        ins.setdefault(c[-1], []).append((nxt_x(c, -2), i))
    port_out, port_in = {}, {}
    for u, lst in outs.items():
        for n, (_, i) in enumerate(sorted(lst)):
            port_out[i] = xy[u][0] + W * (n + 1) / (len(lst) + 1)
    for u, lst in ins.items():
        for n, (_, i) in enumerate(sorted(lst)):
            port_in[i] = xy[u][0] + W * (n + 1) / (len(lst) + 1)

    labels = []
    for i in sorted(chain, key=lambda i: (edges[i] == "context", i)):
        c, st, r = chain[i], edges[i], rel(i)
        u, v = c[0], c[-1]
        sx, sy = port_out[i], xy[u][1] + boxes[u][1]
        tx, ty = port_in[i], xy[v][1]
        if (u, v) in back:
            ax = xy[u][0] + W
            d = f"M{sx:.1f},{sy:.1f} C{sx:.1f},{sy + 60:.1f} {ax + 40:.1f},{ty - 60:.1f} {tx:.1f},{ty:.1f}"
            lab = (sx, sy + 30)
        else:
            pts = [(sx, sy)]
            for q in c[1:-1]:
                qx = xy[q][0] + width_of[q] / 2
                pts += [(qx, lay_y[layer[q]]), (qx, lay_y[layer[q]] + lay_h[layer[q]])]
            pts.append((tx, ty - 2))
            d = f"M{pts[0][0]:.1f},{pts[0][1]:.1f}"
            for n in range(0, len(pts) - 1, 2):
                (x1, y1), (x2, y2) = pts[n], pts[n + 1]
                m = (y1 + y2) / 2
                d += f" C{x1:.1f},{m:.1f} {x2:.1f},{m:.1f} {x2:.1f},{y2:.1f}"
                if n + 2 < len(pts):
                    d += f" L{pts[n + 2][0]:.1f},{pts[n + 2][1]:.1f}"
            lab = ((pts[-2][0] + pts[-1][0]) / 2, (pts[-2][1] + pts[-1][1]) / 2)
        stroke = COLORS[st][1]
        dash = ' stroke-dasharray="7 5"' if st == "removed" else ""
        wdt = 1.2 if st == "context" else 2
        svg.append(f'<path d="{d}" fill="none" stroke="{stroke}" stroke-width="{wdt}"{dash} marker-end="url(#arr-{st})"/>')
        labels.append((lab[0], lab[1], r.get("kind", ""), stroke))
    placed = []
    for x, y, txt, stroke in labels:
        lw = sum(cw(c, False) for c in txt) + 10
        while any(abs(x - px) < (lw + pw) / 2 + 2 and abs(y - py) < 18 for px, py, pw in placed):
            y += 18
        placed.append((x, y, lw))
        svg.append(f'<rect x="{x - lw / 2:.1f}" y="{y - 10:.1f}" width="{lw:.1f}" height="16" rx="8" fill="#fbfaf7" stroke="{stroke}" stroke-width="0.8"/>')
        svg.append(f'<text x="{x:.1f}" y="{y + 2:.1f}" font-size="11" text-anchor="middle" fill="{stroke}">{esc(txt)}</text>')

    # Boxes.
    xy = {u: p for u, p in xy.items() if u in nodes}
    for u, (x, y) in xy.items():
        st = nodes[u]
        fill, stroke = COLORS[st]
        rows, h = boxes[u]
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
                svg.append(f'<text x="{x + PAD + 12:.1f}" y="{cy:.1f}" font-size="12" fill="#c62828" text-decoration="line-through">{esc(txt)}</text>')
            elif kind == "new":
                svg.append(f'<text x="{x + PAD:.1f}" y="{cy:.1f}" font-size="12" fill="#1e7e34">→ </text>'
                           f'<text x="{x + PAD + 12:.1f}" y="{cy:.1f}" font-size="12" fill="#1e7e34">{esc(txt)}</text>')
            elif kind == "new+":
                svg.append(f'<text x="{x + PAD + 12:.1f}" y="{cy:.1f}" font-size="12" fill="#1e7e34">{esc(txt)}</text>')
            elif kind == "badge":
                svg.append(f'<text x="{x + W - PAD:.1f}" y="{cy:.1f}" font-size="11" font-weight="600" text-anchor="end" fill="{stroke}">{esc(txt)}</text>')
            cy += LINE
    if hidden > 0:
        svg.append(f'<text x="{width - MARGIN:.0f}" y="{height - 14:.0f}" font-size="12" text-anchor="end" fill="#6b7680">{esc(t["hidden"].format(n=hidden))}</text>')
    svg.append("</svg>")
    try:
        with open(a.out, "x", encoding="utf-8") as f:
            f.write("\n".join(svg))
    except OSError as e:
        print(f"cannot write {a.out}: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

#!/usr/bin/env python3
"""Turn a Projections comparison into a drawing spec: what the figure shows, not how.

Usage: diff_spec.py COMPARISON.json OUT.json

COMPARISON.json is what `projections compare ... --json --output FILE` writes,
from an extractor that emits no `previousIds`, no volatile declarations and no
`confidence`: only exact-ID changes are drawn (added, removed, modified), so a
rename is a removal plus an addition. Each change's item is the one its
`before`/`after` list names, not the change's own `id`.

OUT.json:
  {"nodes": [{"id", "state", "kind", "label", "fields"}],
   "edges": [{"id", "state", "from", "to", "kind", "label", "fields", "rewired"?}],
   "hidden": <unchanged items left out>,
   "undrawn": [<changed item ids whose record or ends no extraction holds>]}
state is added | removed | modified | context. Drawn: every changed entity,
every end of a changed relationship (as context), and the unchanged
relationships among drawn nodes. fields lists each changed field of a modified
item — kind, label, from, to, data.<key> — as {"field", "before", "after"}; a
side that is absent is left out of the object, and values are carried exactly.
A modified relationship whose ends moved also appears as its before edge,
state removed, "rewired": true. Labels stay as written (`name : meaning`).

Exit: 0 wrote OUT.json (or printed --help); 1 the comparison could not be read
or turned into a spec, stderr naming the cause and the step to revisit: not a
comparison (the compare output file); changes outside the drawn domain, each
named (the extractor); no changed item (the revisions, or a structure the change
leaves as it was); a write failure (the output path); 2 refused before reading
(bad arguments, missing input, OUT.json already exists or its directory does not).
"""

import argparse
import json
import os
import sys

OWN = ("kind", "label")


class NotComparison(Exception):
    pass


def need(cond, what):
    if not cond:
        raise NotComparison(what)


def items(extraction, coll):
    xs = extraction.get(coll, [])
    need(isinstance(xs, list), f"{coll} is not a list")
    out = {}
    for x in xs:
        need(isinstance(x, dict) and isinstance(x.get("id"), str), f"a {coll} record without a string id")
        if coll == "relationships":
            need(isinstance(x.get("from"), str) and isinstance(x.get("to"), str), f"relationship {x['id']} without from/to")
        out[x["id"]] = x
    return out


def read(path):
    doc = json.load(open(path, encoding="utf-8"))
    need(isinstance(doc, dict), "not an object")
    side = {}
    for s in ("before", "after"):
        need(isinstance(doc.get(s), dict) and isinstance(doc[s].get("extraction"), dict), f"no {s}.extraction object")
        side[s] = {c: items(doc[s]["extraction"], c) for c in ("entities", "relationships")}
    comp = doc.get("comparison")
    need(isinstance(comp, dict) and isinstance(comp.get("changes"), list), "no comparison.changes list")
    for ch in comp["changes"]:
        need(isinstance(ch, dict), "a change that is not an object")
    return side, comp["changes"]


def field_diff(b, a, names):
    """Each named field, own or `data.<key>`, whose value differs; an absent side is left out."""
    def get(item, f):
        src = item.get("data") if f.startswith("data.") else item
        key = f[5:] if f.startswith("data.") else f
        return (True, src[key]) if isinstance(src, dict) and key in src else (False, None)
    keys = sorted(set(b.get("data") or {}) | set(a.get("data") or {}))
    out = []
    for f in list(names) + [f"data.{k}" for k in keys]:
        hb, vb = get(b, f)
        ha, va = get(a, f)
        if (hb, vb) != (ha, va):
            d = {"field": f}
            if hb:
                d["before"] = vb
            if ha:
                d["after"] = va
            out.append(d)
    return out


def main():
    ap = argparse.ArgumentParser(description="Turn a Projections comparison into a drawing spec.")
    ap.add_argument("comparison")
    ap.add_argument("out")
    try:
        a = ap.parse_args()
    except SystemExit as e:
        return 0 if e.code == 0 else 2
    if not os.path.isfile(a.comparison):
        print(f"no such file: {a.comparison}", file=sys.stderr)
        return 2
    if os.path.lexists(a.out):
        print(f"refusing to overwrite {a.out}", file=sys.stderr)
        return 2
    if not os.path.isdir(os.path.dirname(os.path.abspath(a.out))):
        print(f"no such directory for {a.out}", file=sys.stderr)
        return 2
    try:
        side, changes = read(a.comparison)
    except (OSError, ValueError, NotComparison) as e:
        print(f"not a projections comparison ({e}): revisit the compare step's --json --output file", file=sys.stderr)
        return 1
    B, A = side["before"], side["after"]

    picked = {"entities": [], "relationships": []}   # (item id, state)
    refused = []
    for ch in changes:
        coll, status, corr = ch.get("collection"), ch.get("status"), ch.get("correspondence")
        if coll not in picked:
            continue
        bl, al = ch.get("before") or [], ch.get("after") or []
        if corr in ("declared", "split", "merge") or ch.get("varied"):
            why = corr if corr in ("declared", "split", "merge") else "volatile variation"
            refused.append(f"{coll} {ch.get('id')}: {why} ({', '.join(map(str, bl))} -> {', '.join(map(str, al))})")
            continue
        if status not in ("added", "removed", "modified"):
            continue
        ids = al if status != "removed" else bl
        if len(ids) != 1 or not isinstance(ids[0], str):
            refused.append(f"{coll} {ch.get('id')}: {status} without one item id")
            continue
        picked[coll].append((ids[0], status))
    if refused:
        print("changes outside the drawn domain: revisit the extractor, which is to emit no previousIds, "
              "no volatile declarations and no confidence:\n  " + "\n  ".join(refused), file=sys.stderr)
        return 1

    def pick(coll, i, st):
        return (A if st != "removed" else B)[coll].get(i)

    nodes, edges, undrawn, undrawn_rels = {}, [], [], set()
    for i, st in picked["entities"]:
        e = pick("entities", i, st)
        if e is None:
            undrawn.append(i)
            continue
        fields = field_diff(B["entities"][i], e, OWN) if st == "modified" and i in B["entities"] else []
        nodes[i] = {"id": i, "state": st, "kind": e.get("kind", ""), "label": e.get("label", ""), "fields": fields}
    changed_rels = set()
    for i, st in picked["relationships"]:
        r = pick("relationships", i, st)
        ends = [r["from"], r["to"]] if r else []
        rb = B["relationships"].get(i) if st == "modified" else None
        if rb:
            ends += [rb["from"], rb["to"]]
        if r is None or not all(x in A["entities"] or x in B["entities"] for x in ends):
            undrawn.append(i)
            undrawn_rels.add(i)
            continue
        changed_rels.add(i)
        fields = field_diff(rb, r, OWN + ("from", "to")) if rb else []
        edges.append({"id": i, "state": st, "from": r["from"], "to": r["to"], "kind": r.get("kind", ""),
                      "label": r.get("label", ""), "fields": fields})
        if rb and (rb["from"], rb["to"]) != (r["from"], r["to"]):
            edges.append({"id": i, "state": "removed", "rewired": True, "from": rb["from"], "to": rb["to"],
                          "kind": rb.get("kind", ""), "label": rb.get("label", ""), "fields": []})
    for e in list(edges):
        for x in (e["from"], e["to"]):
            if x not in nodes:
                src = A["entities"].get(x) or B["entities"][x]
                nodes[x] = {"id": x, "state": "context", "kind": src.get("kind", ""),
                            "label": src.get("label", ""), "fields": []}
    if not nodes:
        print("no changed item: the comparison is empty or names no item its extractions hold; revisit the "
              "revisions, or the structure: one the change leaves as it was has no figure", file=sys.stderr)
        return 1
    context_rels = set()
    for i, r in A["relationships"].items():
        if i not in changed_rels and r["from"] in nodes and r["to"] in nodes:
            context_rels.add(i)
            edges.append({"id": i, "state": "context", "from": r["from"], "to": r["to"], "kind": r.get("kind", ""),
                          "label": r.get("label", ""), "fields": []})
    shown = len(set(nodes) | {i for i, _ in picked["entities"]}) + len(changed_rels | context_rels | undrawn_rels)
    total = len(set(B["entities"]) | set(A["entities"])) + len(set(B["relationships"]) | set(A["relationships"]))
    spec = {"nodes": list(nodes.values()), "edges": edges, "hidden": max(total - shown, 0), "undrawn": sorted(undrawn)}
    try:
        with open(a.out, "x", encoding="utf-8") as f:
            json.dump(spec, f, ensure_ascii=False, indent=1)
    except OSError as e:
        print(f"cannot write {a.out} ({e}): revisit the output path", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

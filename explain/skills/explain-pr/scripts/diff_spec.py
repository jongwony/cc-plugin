#!/usr/bin/env python3
"""Turn a Projections comparison into a drawing spec: what the figure shows, not how.

Usage: diff_spec.py COMPARISON.json OUT.json

COMPARISON.json is what `projections compare ... --json --output FILE` writes
(Projections validates it). Only exact-ID changes are drawn — added, removed,
modified — so a rename is a removal plus an addition. Each change's item is the
one its `before`/`after` list names, not the change's own `id`.

OUT.json:
  {"nodes": [{"id", "state", "kind", "label", "fields"}],
   "edges": [{"id", "state", "from", "to", "kind", "label", "fields"}],
   "hidden": <items left out>}
state is added | removed | modified | context. Drawn: every changed item, every
unchanged entity one hop from a changed item or at an end of one (as context),
and every unchanged relationship between drawn entities. fields lists, as
{"field", "before", "after"}, each changed field of a modified item — kind,
label, from, to, data.<key> — and each data key of an added or removed item on
its one side; an absent side is left out of the object, and values are carried
exactly. A relationship whose ends moved is one modified edge at its new ends,
its from/to in fields; its old end is drawn as context. No changed item gives
an empty spec.

Exit: 0 wrote OUT.json (or printed --help); 1 it could not, stderr naming the
cause and the step to revisit: not a comparison (the compare output file);
changes outside the drawn domain, each named (the extractor); a write failure
(the output path); 2 refused before reading (bad arguments, missing input,
OUT.json already exists or its directory does not).
"""

import argparse
import json
import os
import sys

COLLS = ("entities", "relationships")
OWN = {"entities": ("kind", "label"), "relationships": ("kind", "label", "from", "to")}


def fields(b, a, own):
    """Each own or `data.<key>` field whose value differs between b and a ({} for a missing side)."""
    def get(item, f):
        src, key = (item.get("data") or {}, f[5:]) if f.startswith("data.") else (item, f)
        return (True, src[key]) if key in src else (False, None)
    keys = sorted(set(b.get("data") or {}) | set(a.get("data") or {}))
    out = []
    for f in list(own) + [f"data.{k}" for k in keys]:
        (hb, vb), (ha, va) = get(b, f), get(a, f)
        if (hb, vb) != (ha, va):
            out.append({"field": f, **({"before": vb} if hb else {}), **({"after": va} if ha else {})})
    return out


def derive(doc):
    side = {s: {c: {x["id"]: x for x in doc[s]["extraction"].get(c, [])} for c in COLLS} for s in ("before", "after")}
    B, A = side["before"], side["after"]
    changed, refused = {c: {} for c in COLLS}, []
    for ch in doc["comparison"]["changes"]:
        coll, status, corr = ch["collection"], ch["status"], ch.get("correspondence")
        bl, al = ch.get("before") or [], ch.get("after") or []
        if corr in ("declared", "split", "merge") or ch.get("varied"):
            why = corr if corr in ("declared", "split", "merge") else "volatile variation"
            refused.append(f"{coll} {ch.get('id')}: {why} ({', '.join(bl)} -> {', '.join(al)})")
        elif status in ("added", "removed", "modified"):
            changed[coll][(bl if status == "removed" else al)[0]] = status
    if refused:
        return None, refused

    def rec(coll, i, st):
        return (B if st == "removed" else A)[coll][i]

    def item(coll, i, st):
        r = rec(coll, i, st)
        if st == "modified":
            fs = fields(B[coll][i], r, OWN[coll])
        else:
            fs = fields({} if st == "added" else r, r if st == "added" else {}, ())
        return {"id": i, "state": st, "kind": r.get("kind", ""), "label": r.get("label", ""), "fields": fs}

    nodes = {i: item("entities", i, st) for i, st in changed["entities"].items()}
    edges = {i: item("relationships", i, st) for i, st in changed["relationships"].items()}
    for i, e in edges.items():
        r = rec("relationships", i, e["state"])
        e["from"], e["to"] = r["from"], r["to"]
    # Context: the ends of changed relationships (old ends included) and every entity one hop from a changed entity.
    ends = set()
    for i, st in changed["relationships"].items():
        for s in {"modified": (B, A), "removed": (B,), "added": (A,)}[st]:
            ends |= {s["relationships"][i]["from"], s["relationships"][i]["to"]}
    for s in (B, A):
        for r in s["relationships"].values():
            if r["from"] in changed["entities"]:
                ends.add(r["to"])
            if r["to"] in changed["entities"]:
                ends.add(r["from"])
    for x in sorted(ends - set(nodes)):
        src = A["entities"].get(x) or B["entities"][x]
        nodes[x] = {"id": x, "state": "context", "kind": src.get("kind", ""), "label": src.get("label", ""), "fields": []}
    for i, r in A["relationships"].items():
        if i not in edges and r["from"] in nodes and r["to"] in nodes:
            edges[i] = {"id": i, "state": "context", "from": r["from"], "to": r["to"], "kind": r.get("kind", ""),
                        "label": r.get("label", ""), "fields": []}
    total = sum(len(set(B[c]) | set(A[c])) for c in COLLS)
    return {"nodes": list(nodes.values()), "edges": list(edges.values()), "hidden": total - len(nodes) - len(edges)}, None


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
        doc = json.load(open(a.comparison, encoding="utf-8"))
        if doc.get("format") != "projections.comparison":
            raise ValueError(f"format is {doc.get('format')!r}")
        spec, refused = derive(doc)
    except Exception as e:  # any shape the derivation cannot read
        print(f"not a projections comparison ({type(e).__name__}: {e}): revisit the compare step's "
              "--json --output file", file=sys.stderr)
        return 1
    if refused:
        print("changes outside the drawn domain: revisit the extractor, which is to emit no previousIds, "
              "no volatile declarations and no confidence:\n  " + "\n  ".join(refused), file=sys.stderr)
        return 1
    try:
        with open(a.out, "x", encoding="utf-8") as f:
            json.dump(spec, f, ensure_ascii=False, indent=1)
    except OSError as e:
        print(f"cannot write {a.out} ({e}): revisit the output path", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

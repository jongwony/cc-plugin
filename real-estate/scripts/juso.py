#!/usr/bin/env python3
"""Search Korean addresses by building name, road name or lot (행정안전부 도로명주소 검색 API).

Exit codes: 0 one or more matches, 3 none, 1 error.
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import urllib.parse
import urllib.request

API = "https://business.juso.go.kr/addrlink/addrLinkApi.do"
KEYCHAIN_ITEM = "api-key/juso-go-kr"


class Stop(Exception):
    """An error whose text is safe to print: it never carries the key."""


def api_key():
    key = os.environ.get("JUSO_CONFM_KEY", "").strip()
    if not key and shutil.which("security"):
        r = subprocess.run(["security", "find-generic-password", "-s", KEYCHAIN_ITEM, "-w"], capture_output=True, text=True)
        key = r.stdout.strip() if r.returncode == 0 else ""
    if not key:
        raise Stop(f"승인키가 없습니다. JUSO_CONFM_KEY 환경변수나 Keychain 항목 {KEYCHAIN_ITEM}에 넣어 주세요.")
    return key


def search(query, limit):
    # The API rejects these characters as an attack.
    word = re.sub(r"[%=<>\[\]]", " ", query).strip()
    if len(word) < 2:
        raise Stop("검색어는 두 글자 이상이어야 합니다.")
    body = urllib.parse.urlencode({"confmKey": api_key(), "currentPage": 1, "countPerPage": limit,
                                   "keyword": word, "resultType": "json"}).encode()
    try:
        with urllib.request.urlopen(urllib.request.Request(API, data=body), timeout=20) as r:
            res = json.load(r)["results"]
    except Exception as e:
        raise Stop(f"주소 검색 서버의 응답을 받지 못했습니다 ({type(e).__name__}).") from None
    common = res["common"]
    if common["errorCode"] != "0":
        raise Stop(f"{common['errorCode']} {common['errorMessage']}")
    return int(common["totalCount"]), res["juso"] or []


def lot(j):
    number = str(int(j["lnbrMnnm"]))
    if int(j["lnbrSlno"] or 0):
        number += f"-{int(j['lnbrSlno'])}"
    return ("산" if j.get("mtYn") == "1" else "") + number


def main():
    p = argparse.ArgumentParser()
    p.add_argument("query", help="건물 이름, 도로명 주소 또는 지번 주소")
    p.add_argument("--limit", type=int, default=10, choices=range(1, 101), metavar="1-100")
    p.add_argument("--json", action="store_true")
    a = p.parse_args()
    total, found = search(a.query, a.limit)
    rows = [{"road": j["roadAddr"], "lotAddress": j["jibunAddr"], "building": j.get("bdNm", ""), "zip": j["zipNo"],
             "regionCode": j["admCd"], "lot": lot(j)} for j in found]
    if a.json:
        print(json.dumps({"total": total, "results": rows}, ensure_ascii=False))
    else:
        print(f"검색 결과 {total}건" + (f" 중 {len(rows)}건" if total > len(rows) else ""))
        for i, r in enumerate(rows, 1):
            print(f"{i}. {r['road']}\n   지번 {r['lotAddress']} | 우편번호 {r['zip']} | 건물명 {r['building'] or '-'} | "
                  f"법정동코드 {r['regionCode']} | 번지 {r['lot']}")
    return 0 if rows else 3


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Stop as e:
        print(f"오류: {e}", file=sys.stderr)
        sys.exit(1)

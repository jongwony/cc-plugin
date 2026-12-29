---
name: address-search
description: Find a Korean address by building name, road name or lot — road-name address, lot address, postal code, 10-digit 법정동 code (행정안전부 도로명주소 API). Use when the user asks where a building is or for its 도로명주소, 지번 or 우편번호, or when a task holds only a building's name and needs its address.
---

# address-search

- `python3 "${CLAUDE_PLUGIN_ROOT}/scripts/juso.py" "<building name or address>"`. `--limit <1-100>` shows more than ten; `--json` is for a program.
- Several results → the user's words decide which one is meant; where they do not, show the candidates and ask.
- Exit 3 → nothing matched: retry once with the name spelled or spaced differently, then ask for the district or the road.
- `승인키가 없습니다` or `E0001` → the key is missing or wrong: the plugin's README §키 준비 says how the user gets and stores one. A key is never asked for in the chat.

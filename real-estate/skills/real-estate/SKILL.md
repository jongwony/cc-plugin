---
name: real-estate
description: List the reported deals (국토교통부 실거래가, 매매 and 전월세) of a building or a district in Korea, with the target found and confirmed first. Use when the user names a building or an area and asks for its 실거래가, 시세, 매매가, 전세가, 월세 or 전세가율 ("이 빌라 얼마에 팔렸어", "○○아파트 실거래가").
---

# real-estate

The deals come from this plugin's `korea-realestate` MCP server: `search_deals`, `market_summary`, `jeonse_ratio`, `resolve_region`.

## Find and confirm the target

- A building → find its address with the `address-search` skill. A district alone → straight to the MCP tools.
- One result, and its building name is the one the user gave → go on, and open the reply with its road-name and lot address so the user can see which building was read.
- Several results, or a name that differs → show the candidates and wait for the user's choice before any deal is looked up.
- No result → ask for the district. The deals server answers one district and month at a time, so looking for a name across districts uses up its call limit.

## Call

- `search_deals` with `region` = the 10-digit 법정동 code, `name` = the shortest distinctive part of the building name, `limit` 50; once for `sale` and once for `rent`.
- `propertyType`: from the user's words; otherwise `rh`, then `apt`, then `offi`, until one has deals.
- Keep the rows whose 지번 is the building's lot. A complex can span several lots: a row that carries the complex's own name stays too.
- No row → `name` = `(<lot>)`, the form in which a building without a name is listed. Still none → a longer period.
- One call covers at most 24 months. A longer period → consecutive `from`/`to` windows, one call at a time, back to 200601 for sales and 201101 for rents.
- `N건 중 최신 50건` with N above 50 → split that window until every row is read, or say how many are not shown.
- `너무 많이 호출` (code 23) → wait a minute, then repeat only the call that failed.
- A key or 활용신청 error → the plugin's README §키 준비.

## Report

- A table each for 매매 and 전월세, newest first: contract date, area, floor, amount, 신규 or 갱신.
- Say what bears on the question: the period read; a month that failed to load, which is unknown rather than empty; that unit numbers are not published; that a sale may be reported up to 30 days after its contract; that two identical rows may be one contract reported twice.
- `market_summary` and `jeonse_ratio` answer a 시세 or 전세가율 question; give their sample size with the figure.

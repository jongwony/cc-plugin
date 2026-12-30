---
name: real-estate
description: List the reported deals (국토교통부 실거래가, 매매 and 전월세) of a building or a district in Korea, with the target found and confirmed first. Use when the user names a building or an area and asks for its 실거래가, 시세, 매매가, 전세가, 월세 or 전세가율 ("이 빌라 얼마에 팔렸어", "○○아파트 실거래가").
---

# real-estate

The deals come from `bash "${CLAUDE_SKILL_DIR}/scripts/korea-realestate.sh" <command>`, with `deals`, `summary` or `ratio` as the command; `help` shows their usage but not every option: `deals` also takes `--area-min`, `--area-max` and `--include-cancelled`, `summary` takes `--include-direct`, and `ratio` takes `--name`. A missing program, or a key or 활용신청 error → `${CLAUDE_SKILL_DIR}/references/setup.md`.

## Find and confirm the target

- A building → find its address with the `address-search` skill. A district alone → straight to the deals, with `--region "<its name>"`.
- One result, and its building name is the one the user gave → go on, and open the reply with its road-name and lot address so the user can see which building was read.
- Several results that are the 단지 of one complex → go on with all of them, each row marked with its 단지.
- Several separate buildings, or a name that differs → show the candidates and wait for the user's choice before any deal is looked up.
- No result → ask for the district. The deals server answers one district and month at a time, so looking for a name across districts uses up its call limit.

## Call

- `deals --type <type> --deal <sale|rent> --region <10-digit 법정동 code> --name "<the shortest distinctive part of the building name>" --limit 50`, with `--months 24` where the user names no period (left out, it reads three months); once for `sale` and once for `rent`.
- `--type`: `apt` 아파트, `rh` 연립·다세대(빌라), `offi` 오피스텔, `sh` 단독·다가구, `presale` 분양·입주권, `commercial` 상업업무용, `land` 토지, `industrial` 공장·창고. From the user's words; otherwise `rh`, then `apt`, then `offi`, until one has deals.
- `sh`, `land`, `commercial` and `industrial` deals carry no building name, and most of their lots are masked (`2**`): leave `--name` out, and say that a row cannot be tied to one building. Only `apt`, `rh`, `offi` and `sh` have `rent`.
- `--name` matches any building whose name contains it. Keep a row only where both its 법정동 and its 지번 are the confirmed building's; another lot counts only where the address search lists that lot under the same complex.
- No row → `--name "(<lot>)"`, the form in which most nameless buildings are listed; then no `--name`, matched by 지번. Still none → a longer period.
- One call covers at most 24 months. A longer period → consecutive `--from`/`--to` windows (`YYYYMM`), one call at a time, back to 200601 for sales and 201101 for rents.
- `N건 중 최신 50건` with N above 50 → split that window until every row is read. Where a window can no longer be split, say how many rows went unread; how many of them are the target's is unknown.
- `너무 많이 호출`, or `일시 한도` beside months that did load → wait a minute, then repeat only the months that failed.

## Report

- A table each for 매매 and 전월세, newest first: contract date, area, floor, amount, 신규 or 갱신.
- Say what bears on the question: the period read; a month that failed to load, which is unknown rather than empty; that unit numbers are not published; that a sale may be reported up to 30 days after its contract; that two identical rows may be one contract reported twice.
- A 시세 or 전세가율 question → `summary` or `ratio` (`apt`, `rh`, `offi`; `--area` is the 전용면적 in ㎡, 84 for a 34평형, and for `ratio` the deposit the user names, as `--deposit "4억 5000만"`, which is compared only where `--area` is given), with the sample size beside the figure. Quote it for a building only where the `단지:` line shows the confirmed 법정동 and 지번. `ratio` pairs leases with sales by name alone, so where the `rent` rows of that name hold another lot, give the rows instead of the ratio. `summary` and `ratio` cover only the last `--months`, at most 24, and ignore `--from` and `--to`: for an earlier period, give the `deals` rows.

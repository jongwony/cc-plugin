# Visual page

Read at steps 4, 5 and 6 of the procedure, and by the `morning-brief:refresh-brief` skill.

## Figures

A page built quickly will still carry rendering errors. These clauses keep each error in one place, where one fix reaches every rendering of it.

- The page is composed with the brief, section by section. For each section, the run finds by drawing the mix of text and figures that lowers the reader's load while still giving enough understanding. A figure sits beside the item or section it draws.
- A figure is drawn only for a relation among items that the text states and its layout does not already show: their order in time, who waits on whom, how measured quantities compare.
- Where a figure carries values, the page text drops them and keeps what changes the next choice. The page and the saved markdown may differ in wording; the markdown keeps compared values compactly in its text.
- Values the text compares are drawn as lengths, each value beside its length and the scale stated. Values a figure compares share one unit and the reader's time zone, and each stays on one line. One kind shares one scale in one figure; another kind sits beside as a value or in its own figure. A derived quantity a judgment rests on appears beside its inputs.
- One record, derived views. The page carries one record, as a data block in its own source, dated with the brief's day, that holds everything the page draws, the `masthead` entry, the day's section and area `order` and the day's checkpoints included, with times in the reader's zone. The page's renderer draws the whole page from that record, a refresh's overlay included, in one pass, never by patching HTML fragments. Each item has an address, and every place it appears — a summary cell, a lane mark, a label, a strike-through, a schedule row — is rendered from the record, never written by hand, and points to that address.
- Visual weight follows the action still owed. A finished item recedes; one item's current state is one visual group; the first screen leads with what is still owed.
- What a judgment needs — time, actor, standing — is on the surface, never only on hover and never only in color, at legible contrast and no smaller than 12px. Dimmed metadata stays inside that floor.
- One period or item set is drawn in one place, once. A figure and the list it pairs with share one order.
- An occasion or item in a figure shared across areas carries its area as a text label.
- An element, and any relation a figure's layout invites, keep the standing the text gives them, shown by more than color.
- Before publishing, each item's renderings are compared with its record and each legend entry with the tokens in use; a run of the morning-brief skill, not a refresh, also compares the page with §Layout, §Masthead, §Order and findability, §Sections, §The page's contract with refresh, and §Page's status-color, shared-component, density, figure-width and wrapping lines. A disagreement is fixed in the record, the renderer or the styles, never in the one instance. Where the host can show the page, it is looked at once.

## Layout

- One grid serves every section: each section's label sits above its content, and the section's text and figure canvases fill the width it has inside the side gutter; a figure with few marks, such as a pair of summary cells, keeps them compact.
- Sections are separated by space, not by rules running the page's width.
- Type sets the hierarchy: an upright display face for the masthead and section labels (a script without a true italic is never slanted), a neutral sans for titles and bodies, monospace for times and numbers. Titles are bright, bodies mid-tone, metadata dimmer. No bordered chips or badges.
- The morning standings against the previous brief mark only what changed: new and moved each take a quiet monochrome glyph and word; unchanged takes no mark, and one key line under the masthead says so once, naming the previous brief as what it compares against.
- Inside an area's part, its area is named once by the part's head. In sections that mix areas — the opening, Today, Ahead — the area a line names under `selection.md` §Shape is a quiet word.
- An item's project is a lower-weight tag beside its title. Its links are a source icon with a short target label, the issue key or the document's name, in one dim row.
- A link to a Claude Code session holds its full session id in the record (`gathering.md` §Candidates), and the record holds `<session link>` (`SKILL.md` §Settings). The renderer draws it as an anchor with the id in `data-sid` and no `href`. The page reads the device once per load — `matchMedia("(pointer: coarse)").matches || /iPhone|iPad|Android/.test(navigator.userAgent)` marks a phone or tablet — and applies that result to each `a[data-sid]` whenever the renderer draws one: on a phone or tablet it stays text; on any other device it takes `href` `<session link>` followed by the id, `target="_blank"` and `rel="noopener noreferrer"`. A link whose id is not a full session id (hex digits in 8-4-4-4-12 groups joined by hyphens, any version), or a record without `<session link>`, stays text on every device. An `a[data-sid]` without `href` is styled as the text around it.
- The page carries no checkbox; ticks reach the brief through `morning-brief:refresh-brief`.

## Masthead

- The masthead names the day's overall situation with one concept: a proverb, a lesson or a term, real and of sourced origin, chosen because its meaning names a relation today's records show.
- A plain, theme-matched panel always shows the date, the as-of time, the concept in the page's strongest type, and one sentence on its origin, with a short gloss of when the term applies where the origin alone leaves that unclear. An artwork's credit sits there too; beyond these and the disclosure below, the panel shows nothing. No text sits over the picture.
- A disclosure in the same panel, titled "오늘과의 연결 · 추정" in `<language>`, holds the fuller origin and the reading that connects the concept to today: each observed fact with its source link, as `selection.md` §Statement and estimate states for the masthead's estimate. The origin sentence keeps the certainty its own source gives it.
- The picture depicts the concept's origin, not the work. From about 720px the picture band takes about half the width beside the panel; below that it sits under the panel.
  - A public-domain artwork is used where its catalog entry supports both its rights status and its tie to the origin, and it stays recognisable in the band's crop. It is fetched once.
  - Otherwise the picture is generated from a prompt made only of the public origin scene: no text in the image, a wide aspect for the band, a muted palette clear of the status hues.
  - The picture is kept in `<dir>` beside the day's file, uploaded to the page's own asset store, and held in the record by reference, so a refresh reuses it unchanged.
- The `masthead` entry carries the concept and its aliases, the origin text and the origin's source, the reading with its facts and source links, the picture's source (artwork title, artist, year and catalog entry, or the generation prompt), and the asset reference.
- The concept history is an append-only file, `<dir>/masthead-concepts.jsonl`, one line per run: date, concept, aliases, origin source. A term the user already uses is a line with no date, which the run only reads; it counts as shown. The choice prefers a concept never shown, and passes over one shown within about the last ninety days unless it alone fits precisely; aliases count as one concept. A refresh adds no line.
- On a day no concept fits honestly, the panel shows the date and the as-of time beside a neutral band, with no concept, origin or reading. Where the picture cannot be had, a host without `assets` and a refused upload included, the concept and origin stay beside the neutral band, and the closing names the failure once.
- The masthead is as tall as its content: a band beside the panel takes the panel's height; under the panel, a picture keeps its own wide aspect and a neutral band is a thin strip; an opened disclosure grows the panel. Nothing grows the masthead to fill a screen.
- On the morning page, the opening and, where the day's order puts it there, today's schedule fall within a 1440×900 first screen with every disclosure closed; where they cannot, the panel keeps what it always shows and the fit gives way.

## Order and findability

- The sections and the area parts render in the day's saved order, `selection.md` §Shape's. When Today's schedule immediately follows the opening, that pair sits in two equal columns, each as tall as its own content, from about 1200px wide, and stacks, opening first, below that; Today anywhere else renders in its saved place.
- The record's `order` places every supported section of every area, those with no item this morning included, and gives the day's one area sequence. The index and the parts follow that sequence.
- One index line under the masthead lists the sections the page renders, in their rendered order, each with its count. Where a section's sources went unread or were read only in part, a zero count gives way to a note that its coverage is incomplete, and any other count shows with its coverage marked incomplete. After a refresh, a section holding an item that is now a to-do keeps counting it there and marks it beside its count. A coverage note, in place of a count or beside it, and a to-do mark are text in the body face.
- Section names and ids stay the same every day, derived from area and section.

## Sections

- To-dos and Push forward stay expanded, with the run's offered next step visible.
- Updates are an unnumbered list: title and project tag, and, where the update has more than its title, a two-line preview of its prose and a visible control that opens the rest. The item's estimate line where it has one, and when a dated change lands or since when a state holds, stay visible beside the preview.
- Open, not today is one compact entry per item that may wrap by word: the fact that keeps it out of the to-dos, the stale-item question where it applies, the project tag, the age since its last activity where the record shows it, its marks and its link. Each entry's age is its only drawing of that age. Its detail opens on activation.
- A jump to an item that is finished or no longer owed lands on its struck title and standing line; a jump to any other item opens its detail.
- Today's schedule is a list on the morning page: each calendar occasion with its time range, and each time from a record labelled as a record time; its conflicts are stated as `selection.md` §Shape states them. The day axis is the refresh overlay's.
- The closing opens with one sentence on provenance, and folds the rest: each source's coverage under its area as `selection.md` §Shape states. An unreached source that qualifies an item's or an area's judgment is also named beside it; one with no item to attach to, and questions only the user can answer, sit above the fold.

## The page's contract with refresh

The page owns its record and these hooks; `morning-brief:refresh-brief` attaches through them and redraws through the page's own renderer. That renderer also draws what a refresh's redraw shows, as §The page of the `refresh-brief` skill's `SKILL.md` states it — the `refresh-brief` folder beside this skill's own.

- Hooks: `data-item="<id>"` on each item, `data-part="title"` and `data-part="detail"` inside it, `data-section="<area>:<section>"` on each section including the line that says it is empty, the area and colon left out where the section has no area (a brief with one area, and the opening, Today, Ahead and Closing), `data-empty-for="<section id>"` on an opening line that says a section is empty, `data-restates="<id>"` on a line in the opening, Ahead or Closing that restates its item, `data-mention-for="<id>"` on each mention the record marks, and `data-standing-slot` outside any folded body.
- The root element carries `data-brief-contract`, declaring that the page follows this contract.
- In the record, a line in the opening, Ahead or Closing that restates its item keeps the item's id as its target; a line that states another judgment leaves its target empty and marks its mention inline. An opening line that says a section is empty keeps that section's id as its target.
- Every mention the record marks, one in a line a refresh rewords included, renders as a link to its item, with the item's standing, where it has one to show, at the end of that line, linked to the mention, never inside its sentence; a line with several mentions ends with their standings in the order of the mentions.
- The renderer renders every item the record holds, a refresh's arrivals included, each at its section's place in the record's `order`; a section absent in the morning is rendered at that place on its first arrival.

## Page

- Before the page is written, the host's artifact design guidance (the `artifact-design` skill, or the Artifact tool's quickstart) and its `dataviz` skill are loaded where the host offers them, and followed: every figure takes dataviz's method for form, color, marks and labels. Where they are not offered, a figure stays plain and legible. Before the page declares `assets`, the host's `artifact-capabilities` skill is loaded where the host offers it.
- Status colors mark standing only. By the user's choice, and in place of dataviz's status palette, done and done with a remainder take dataviz's categorical slots 3 and 7 (aqua, violet), with each mode's own steps; unchanged, no record and no longer owed take the track neutral. An arrival after the morning is a separate axis: its time tag takes slot 5 (magenta) beside the standing's color, never in place of it. Because that set is not validated for every pair, each standing always carries a glyph and a label beside its color. Any other emphasis — the masthead's neutral band and chrome included — takes a neutral or a figure-local accent whose hue stays clear of the status hues; an artwork keeps its own colors. Captions and legends name a meaning beside its swatch, never a color in words. Where dataviz is not offered, the chosen colors still meet text contrast against their surface.
- Status marks (glyph and word) and legends are page-level shared components, defined once. A figure's internals are scoped to that figure. No class name is shared between page text, a figure's internals, layout and standing.
- Density: the page spans the viewport inside a 16px side gutter. By the user's choice, legibility comes from spacing rather than a width cap, in place of any text-width cap the host's design guidance sets: body text is 16px at a line height near 1.6, near 1.55 below about 720px. In the section bodies, the gap between items is larger than the gap between an item's paragraphs, and the gap between sections about twice the gap between items — near 16px and 28–32px, and 12px and 24px below about 720px. The opening's entries and the schedule's rows sit closer. The masthead, the key line and the index sit close together.
- A figure stays whole at any width: it re-lays out to fit, without scrolling inside itself or clipping a label.
- Text wraps where its language breaks: a language read in word units keeps each word whole.
- One page serves every run, and its address is kept in `<dir>/artifact-url`. The page is a view of this run's brief alone, with the same day's refresh checkpoints laid over it once `morning-brief:refresh-brief` runs: the previous page's content already entered through step 0. Each run of the morning-brief skill, not a refresh, writes the page's styles and renderer anew from this file's rules and takes no code from the live page. Before its first call to an existing address, and again for each version a refusal hands back, it views the live page as the host requires. After a refusal that hands back the live page, the run publishes this brief whole to the same address in place of merging into the returned page, and where the host refuses that resend as identical, sends it once more unchanged; such a refusal is not "cannot write". A new page is made only where none exists at the address or the run cannot write to it, and its address is written as soon as it exists.
- The page stays private; the run shares it with no one.

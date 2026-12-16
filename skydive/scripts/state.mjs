// Reads Skydive's bar out of what ocu returns. Pure: no I/O.
export const BUNDLE = "com.openai.sky.dive";
// The title ChatGPT's sidebar button takes while a task runs. The Korean one was seen; the
// English one is a guess, so the bar's own button counts too.
export const STOPPABLE = "중지|stop";
const PLACEHOLDER = "Control computer";

// `raw` is { window, areas, buttons, texts, front, sidebar, error } as `read` in cli.mjs returns
// it; `window` is null while no bar is on screen.
export function parse(raw) {
  const running = new RegExp(STOPPABLE, "i").test(raw.sidebar ?? "");
  if (raw.error || !raw.window) return { bar: false, running, reason: raw.error ?? "no bar on screen" };
  const texts = raw.texts.map(t => t.value ?? t.title).filter(Boolean);
  const draft = raw.areas[0]?.value ?? "";
  // The bar lists its Stop at all times: 8 points wide until a task runs, 24 from then on.
  const stop = raw.buttons.find(b => b.title === "Stop Skydive");
  return {
    bar: true,
    running: running || (stop?.bounds?.w ?? 0) >= 16,
    // Keys go to the frontmost app; the ring around the bar shows either way.
    frontmost: raw.front === BUNDLE,
    draft,
    // The placeholder stays listed while the bar has not taken the text in, even where the
    // field's value already reads as the text.
    accepted: Boolean(draft) && !texts.includes(PLACEHOLDER),
    message: texts.filter(t => t !== PLACEHOLDER).join("\n"),
  };
}

// Why Return must not be pressed now, or null.
export function blocked(state, text) {
  if (!state.bar) return "bar_not_open";
  if (state.draft !== text) return "draft_differs";
  if (!state.accepted) return "draft_not_accepted";
  if (!state.frontmost) return "not_frontmost";
  return null;
}

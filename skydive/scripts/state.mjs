// Reads Skydive's bar out of what ocu returns. Pure: no I/O. cli.mjs sends SHARED into ocu by
// source, so what a command decides there and here is one definition.
export const BUNDLE = "com.openai.sky.dive";
// The title ChatGPT's sidebar button takes while a task runs. The Korean one was seen; the
// English one is a guess, so the bar's own button counts too.
export const STOPPABLE = "중지|stop";
export const PLACEHOLDER = "Control computer";

// Names a text on screen, so that a reply can say which message it answers and a refill which draft
// it replaces. 64 bits (FNV-1a): short questions shared a 32-bit name.
export function idOf(text) {
  let h = 0xcbf29ce484222325n;
  for (const c of text) h = BigInt.asUintN(64, (h ^ BigInt(c.codePointAt(0))) * 0x100000001b3n);
  return text ? h.toString(36) : null;
}

// `raw` is { window, areas, buttons, texts, front, sidebar, error } as `read` in cli.mjs returns
// it; `window` is null while no bar is on screen, `sidebar` is absent while the button was not read.
export function parse(raw) {
  const stoppable = new RegExp(STOPPABLE, "i").test(raw.sidebar ?? "");
  const seen = { stop_button: Boolean(raw.sidebar), front: raw.front ?? null };
  // `running` is null where no reading says either way: only both places read and neither naming a
  // task makes it false.
  if (raw.error || !raw.window || !raw.areas.length) return { bar: false, running: stoppable || null, ...seen, reason: raw.error ?? "no bar on screen" };
  const texts = raw.texts.map(t => t.value ?? t.title).filter(Boolean);
  const draft = raw.areas[0]?.value ?? "";
  const message = texts.filter(t => t !== PLACEHOLDER).join("\n");
  // The bar lists its Stop at all times: 8 points wide until a task runs, 24 from then on. It is
  // still 8 in a task's first seconds, so a narrow one alone does not say idle.
  const wide = (raw.buttons.find(b => b.title === "Stop Skydive")?.bounds?.w ?? 0) >= 16;
  return {
    bar: true,
    running: stoppable || wide || (raw.sidebar ? false : null),
    ...seen,
    // Keys go to the frontmost app; the ring around the bar shows either way.
    frontmost: raw.front === BUNDLE,
    draft,
    draft_id: idOf(draft),
    // The placeholder stays listed while the bar has not taken the text in, even where the
    // field's value already reads as the text.
    accepted: Boolean(draft) && !texts.includes(PLACEHOLDER),
    message,
    message_id: idOf(message),
  };
}

// Why no text may go to Skydive now, or null. `replyTo` is the message_id the text answers; without
// one the text is a new task, which goes only to a bar with no task and no message.
export function refusal(state, replyTo) {
  if (!state.bar) return "bar_not_open";
  if (!state.stop_button) return "stop_button_not_seen";
  if (replyTo) return state.message_id === replyTo ? null : "message_changed";
  if (state.running) return "task_running";
  return state.message ? "message_standing" : null;
}

// Whether the bar holds a draft that `text` must not replace. `over` is the draft_id Claude named.
export function kept(state, text, over) {
  return Boolean(state.draft) && state.draft !== text && state.draft_id !== over;
}

// Whether Skydive took the text: the field is empty, and a new task runs, or the message a reply
// answered is gone from a task that runs or `ran`.
export function took(state, replyTo, ran) {
  if (!state.bar || state.draft) return false;
  return replyTo ? state.message_id !== replyTo && (state.running || ran) : state.running === true;
}

// Why Return must not be pressed now, or null.
export function blocked(state, text, replyTo) {
  const reason = refusal(state, replyTo);
  if (reason) return reason;
  if (state.draft !== text) return "draft_differs";
  if (!state.accepted) return "draft_not_accepted";
  if (!state.frontmost) return "not_frontmost";
  return null;
}

export const SHARED = [
  ...Object.entries({ BUNDLE, STOPPABLE, PLACEHOLDER }).map(([name, value]) => `const ${name} = ${JSON.stringify(value)};`),
  ...[idOf, parse, refusal, kept, took].map(String),
].join("\n");

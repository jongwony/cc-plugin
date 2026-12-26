// ocu leaves out what does not answer while it walks the window, as nothing does once the Mac locks, and
// raises no error. Rows are given only where two reads in a row, within this one run, show the same.
const READS = 3;
const app = await cua.getApp("com.apple.findmy", { initialState: false });
let before = null, payload = null;
for (let i = 0; i < READS && !payload; i++) {
  const st = await app.getAXState({ emit: false, includeScreenshot: false });
  if (typeof st !== "string") { payload = { error: "getAXState returned " + typeof st + ", not text" }; break; }
  const rows = st.split("\n").filter(l => l.includes(" ID: ListEntityRow")).map(l => l.trim());
  const shown = JSON.stringify(rows.map(l => l.replace(/^\d+ /, "")));
  if (rows.length && shown === before) payload = rows;
  before = shown;
}
payload ??= { unsettled: `Find My's device list was empty or differed between reads, ${READS} in a row; whether any was whole is unknown` };
nodeRepl.write("\nFINDMY_ROWS " + JSON.stringify(payload) + "\n");

// Runs inside one `ocu js` session (globals: cua, nodeRepl; top-level await), whose first call on an app
// opens a locked Mac under Locked Use. Runs the helper named in KAKAO_RUN while the session is open, and
// writes one line "KAKAO_RESULT <json>". The session closes, and the Mac locks again, when this script ends.
const { spawn } = await import("node:child_process");
const { bin, args, stdin } = JSON.parse(process.env.KAKAO_RUN);
const KEEP_OPEN_MS = 10000; // Locked Use closes a session 30 s after its last call on an app
const VIEWER_WAIT_S = "10";

const app = await cua.getApp(process.env.KAKAO_BUNDLE_ID || "com.kakao.KakaoTalkMac", { initialState: false });
const touch = () => app.query({ role: "AXWindow", limit: 1, maxNodes: 5 });

const helper = a => new Promise((done, fail) => {
  const child = spawn(bin, a, { stdio: ["pipe", "pipe", "inherit"] });
  let out = "";
  child.stdout.setEncoding("utf8").on("data", d => { out += d; });
  child.stdin.on("error", () => {});
  child.stdin.end(stdin ?? "");
  child.on("error", fail);
  child.on("close", code => done({ code, out }));
});

// The whole text of a cut bubble: the helper brings its full-view button into view, one click on that
// element opens KakaoTalk's window for it, and the helper reads and closes that window.
async function full(rest) {
  const found = await helper(["full-find", ...rest]);
  if (found.code !== 0) return found;
  const { window_id, begins, known, from_end, button: b } = JSON.parse(found.out);
  const near = (p, q) => Math.abs(p - q) < 3;
  let clicked = false;
  try {
    const { matches } = await app.query({ windowId: window_id, role: "AXButton", limit: 100, maxNodes: 5000 });
    const there = matches.filter(({ bounds: m }) => m && near(m.x, b.x) && near(m.y, b.y) && near(m.w, b.w) && near(m.h, b.h));
    if (there.length === 1) {
      clicked = true;
      await app.click(there[0].index, { clickMethod: "sky_click", clickCount: 1 });
    }
  } catch (e) { process.stderr.write(`kakao full: ${e?.message ?? e}\n`); }
  return helper(["full-take", ...rest, "--begins", begins, "--known", known.join(","), "--from-end", String(from_end), "--wait", clicked ? VIEWER_WAIT_S : "0"]);
}

let result;
try { await touch(); } catch (e) {
  const why = String(e?.message ?? e);
  // Any other error, such as an app that does not run, is the helper's to name.
  if (why.includes("Locked Use")) result = { not_opened: why }; else process.stderr.write(`kakao: ${why}\n`);
}
if (!result) {
  const keep = setInterval(() => touch().catch(() => {}), KEEP_OPEN_MS);
  try { result = await (args[0] === "full" ? full(args.slice(1)) : helper(args)); } finally { clearInterval(keep); }
}
nodeRepl.write("\nKAKAO_RESULT " + JSON.stringify(result) + "\n");

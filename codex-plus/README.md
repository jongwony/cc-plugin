# codex-plus

Runs tasks through the OpenAI Codex CLI (`codex exec`) from Claude Code. The skill writes a prompt file, picks the model, reasoning effort and service tier, and runs `scripts/codex-run.sh` in the background with its output in files. Each run returns a session id, and a later run can resume that session by its id.

Use: ask Claude to "run codex", "delegate to codex" or "codex resume".

To run on another codex account, sign that account in under its own `CODEX_HOME` folder and tell Claude which folder to use. Claude then puts `CODEX_HOME=<folder>` in front of each command for that account. When you run a codex command for it yourself, use the same prefix.

Requirements: the `codex` CLI, signed in. `codex debug models` lists the models, each model's effort ladder and its service tiers. The ladder is codex's listing of a model's efforts; codex reports an effort the model rejects when the run starts.

## Behavior change in 3.7.0: a sandboxed run reaches no unix socket

On macOS, a run with `-s workspace-write` (the default) or `-s read-only` now goes to the network through codex's own HTTP(S) proxy. Before 3.7.0, the network was open directly, and codex's macOS sandbox then also opened each unix socket of your user account. A run could tell a terminal app to start a command, and that command ran outside the sandbox. On Linux, nothing changes.

```mermaid
flowchart LR
  R["sandboxed run"] ==>|"changed: HTTP(S) by codex's proxy"| N["internet"]
  R -->|"as before"| L["localhost"]
  R ==>|"changed: refused"| S["unix sockets:<br>terminal app, docker, ssh-agent"]
  S --> O["commands outside<br>the sandbox"]
  R ==>|"new: --unix-socket PATH"| P["the named socket"]
```

What works as before:

- programs that follow the proxy variables, for example `curl`, `gh`, `git` over HTTPS, `npm` and `uv`
- servers on localhost
- MCP servers and computer use, which run outside the sandbox

What a sandboxed run can no longer do:

- connect to a unix socket, for example the socket of docker, of ssh-agent or of a terminal app
- make a unix socket of its own, as `multiprocessing.Manager` in Python does
- resolve a name directly, or open a TCP connection that does not go through the proxy, as `git` over ssh does
- reach a private IP address with a program that follows the no-proxy variables that codex sets, as `curl` does. Such a program does not use the proxy for these addresses. To reach one, clear the no-proxy variables that the program reads, for example `NO_PROXY` and `no_proxy`, for that command
- reach the internet with a program that ignores the proxy variables, for example one that uses `URLSession` in Swift

To leave a socket open, add `--unix-socket <absolute path>`. If the path is a directory, every socket under it stays open. What listens on an open socket acts outside the sandbox. A socket that your codex config allows also stays open. A run with `-s danger-full-access` has no sandbox, and nothing changes for its network.

The wrapper also removes `REX_BLOCK` from the environment of the run. With this variable, the hook that the Rex terminal app adds to codex tells the model to run commands in Rex panes. A `--daemon` run gets the environment of the daemon instead, so there the hook can still speak.

This was tried with codex 0.180.0 on macOS. `codex features list` shows whether your codex has the feature that it uses, `network_proxy`.

## New in 3.6.12: open a run while it is going

`codex-run.sh --daemon` sets a new session up on codex's shared daemon and runs the task there through `codex exec --remote`. You can then open the run in any terminal with `codex resume <SESSION_ID>`, or pick it from the list in `codex agents`. When you close that terminal, the run continues. Ask Claude for a run that you can join.

The parts with a thick border are new:

```mermaid
flowchart LR
  C["Claude"] --> W["codex-run.sh"]
  W -->|"without --daemon"| X["codex exec"] --> A["answer"]
  W ==>|"--daemon"| S["new session<br>on codex's daemon"]:::new
  S ==> E["codex exec --remote"]:::new --> A
  U["You"] ==>|"codex resume, codex agents"| S
  classDef new stroke-width:3px
```

- This option needs `python3` and codex's daemon. If the daemon is not running, start it in your terminal with `env -u REX_BLOCK codex app-server daemon start`.
- When Claude stops the run, codex shuts the session down: the task, its commands and its sub-agents. A message that you queued in the terminal stays in the input box. When the run ends by itself, nothing is stopped, and codex goes on with your queued message.
- The commands that the run starts get the daemon's environment, not the variables that are exported to the wrapper.
- A request that needs your approval is refused, not held for you to answer, also when you have the run open. Only a request from a `prompt-user` rule goes to your open terminal.
- A `--daemon` run always starts a new session. To continue one, Claude starts a new `--daemon` run, or resumes the session without `--daemon` about a minute after its last turn, when no terminal has it open.
- Open a run only after Claude gives you its session id. If you open it from `codex agents` in the 0.1 seconds or so before the task starts, codex gives it your own settings: a read-only run can then write files, although its output still says read-only.
- Computer-use work and goal-backed runs go without `--daemon`. Without it, a run works as before, and you can open its session only after it ends.

## Behavior change in 3.3.0: the default model is gpt-6.3-astra

`codex-run.sh` without `-m` now runs on `gpt-6.3-astra`. Before 3.3.0, it ran on `gpt-6.2-astra`.

A resume (`-S`) without `-m` also runs on `gpt-6.3-astra`. Thus a session that started on an earlier default changes model when you resume it without `-m`. To keep such a session on its model, resume it with `-m` set to the model that it started on: `gpt-6.2-astra` for a session that started on codex-plus 2.32.0 through 3.2.x.

## Behavior change in 3.2.8: `-s read-only` has network access

`codex-run.sh -s read-only` now runs with network access, through a codex permission profile (`codex_plus_read_only`, extending `:read-only`), and with `approval_policy` never. The default sandbox stays `workspace-write` with network access.

codex prints `sandbox: read-only (network access enabled)` on stderr for such a run. `-s read-only` needs a codex CLI whose permission profiles take `extends`: 0.144.6, 0.167.0-alpha.4.1, 0.172.0 and 0.173.0 ran it, and the profiles of 0.130.0 have no `extends`.

## Breaking change in 3.0.0: `-f` is removed

`codex-run.sh` no longer takes `-f` or `--fast`. Both now stop with `Unknown option: -f` (or `--fast`) and exit 1.

Use `-t fast` to request the fast tier. `-t` (`--service-tier`) takes any tier that the model lists in `additional_speed_tiers` in `codex debug models`, for example `-t ultrafast` on `gpt-6.2-sol`. `-t default` requests the standard tier. Without `-t`, the `service_tier` in your codex config applies.

A tier is a request. When the model does not list the tier, codex drops it and prints a `warning:` line on stderr. When the tier's feature (`fast_mode`, `ultrafast_mode`) is off in `codex features list`, codex drops the tier with no warning. A resumed run keeps the tier of its session, also when you give another `-t` (codex 0.179.0).

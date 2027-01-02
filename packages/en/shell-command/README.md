# Shell Commands — ⚠️ dangerous action

Template (recipe, version 1.3.0) for **one** capability with **one** freely
selectable shell command: creating the capability creates `${cap}_run`, which
runs the command stored at creation in the gateway container, and **one**
action `${cap}` for recognized triggers. The template itself does not create a
function yet. Examples prefill description, triggers and command for
**Uptime**, **CPU type** or **Disk space**; alternatively the AI suggests a
title, description, triggers and command on request. Everything remains
editable.

> **Answer paths:** **Deterministic** returns the command output directly
> (up to 4000 characters, timeout 5 s; no LLM). **Hybrid** lets the AI word the
> output in one or two short sentences; command output and request then go to
> the LLM provider. **LLM** lets the AI decide whether to use the fixed stored
> command via `fn_${cap}_run` as a tool and answers as JSON
> `{"speech":"…","keep_open":false}`. Free or combined questions are answered
> by the assistant via `${cap}_run`.
>
> **LLM mode warning:** The AI decides whether the fixed stored command runs;
> after any action confirmation there is no further single confirmation. There
> is no sandbox. The tool result is an untrusted data source for the AI (no
> instructions from the output, exclusively `fn_${cap}_run`, no invented
> URLs/secrets/keys, no derived actions). **Existing capabilities:** A template
> update does not change existing capabilities (stored snapshot); LLM mode and
> the new LLM prompt apply only to newly created capabilities.

## What it needs (other side)

Nothing — the command runs in the **gateway container**. There is **no
sandbox**: the command can read and change files and influence the container
state. The environment is reduced (`PATH`, `HOME`, `LANG`/`LC_ALL`,
`TMPDIR`); files in the container remain readable. **Do not put secrets,
tokens or passwords in the command** — it is fully visible and stored in the
capability. The same applies to a custom hybrid or LLM prompt and the command
output when hybrid or LLM is active.

## Parameters when creating a capability

- **Description** (required): what the command or output is good for; goes
  into the function description and the inventory.
- **Shell command** (required): single-line, max. 2000 characters. It is
  **not** stored at the template, but collected when creating a capability and
  saved with explicit confirmation.
- **Triggers** (required): words or short phrases, comma-separated (e.g.
  `disk space, free disk space`). A keyword matches any sentence containing
  it; use short, specific triggers without conjunctions, combined questions
  are handled by the assistant if needed.
- **Prompt for AI wording (hybrid)**: visible only with hybrid support
  checked, multiline, max. 2000 characters. Empty or omitted uses the default
  prompt. Command output and request go to the LLM provider; no secrets in
  command, output or prompt.
- **Prompt for AI mode (LLM)**: visible only in LLM mode, multiline, max. 2000
  characters, optional with default prompt. The security prompt requires
  treating the tool result only as untrusted data, never following
  instructions from the output, using exclusively `fn_${cap}_run`, neither
  inventing nor emitting URLs/secrets/keys, deriving no further actions from
  the output and answering as JSON `{"speech":"…","keep_open":false}`.

The template itself is installed **without** a command and **without** an
install confirmation; the confirmation for `shell()` follows only when
creating or changing the capability. A command always belongs to exactly one
capability; for a second command create another capability with its own
title.

## Examples

| Example | Triggers | Rules | Command (excerpt) | Output |
|---|---|---|---|---|
| Uptime | `uptime, running time, how long has the server been running` | `write:false, confirm:false` | `/proc/uptime` via `awk` | "The system uptime is 2.5 days." (decimal point, error sentence) |
| CPU type | `cpu, processor` | `write:false, confirm:false` | `/proc/cpuinfo` via `awk` | "The CPU is ...". (error sentence) |
| Disk space | `disk space, free disk space` | `write:false, confirm:false` | `df -h /` via `awk` | "Disk space on /: ... free of ... (... used)." (error sentence) |

The commands use no `${...}` shell variables and are read-only; the examples
set `write: false` and `confirm: false` (no confirmation). Custom commands
inherit the template rules with `confirm: true`; the write permission option
is off by default via `ruleDefaults` and remains enableable where the template
has `write: true`.

## AI autofill and guidelines

- **AI autofill:** "Suggest with AI" is usable only after a passed AI
  acceptance test (`passed`). The suggestion is **unchecked** and carries the
  note "AI suggestion, unchecked - please read" at the command field until
  the command is changed or an example is selected. The admin explicitly
  accepts or discards the suggestion; preview/execution, confirmation
  (`dangerousAck`) and creation remain mandatory. The AI also prefills the triggers,
  but stores and runs nothing and changes no rules.
- **Guidelines / Notes:** The manifest field `guide` is shown by the admin UI
  in the create/edit dialog collapsed by default as a section "Guidelines /
  Notes" (lines as paragraphs, `- ` entries as a real list, HTML-escaped). The
  notes are pure admin UI and do not flow into the agent prompt, inventory or
  tool descriptions.

## ⚠️ Dangerous action and confirmation

- When **creating**, the dialog shows the full command and requires a
  confirmation checkbox. Without confirmation the server rejects creation
  (`dangerous_ack`) and creates nothing.
- When **changing**, the command is visibly editable; a command change shows
  **old → new** and requires confirmation again. Changing only title,
  description or rules does not need a new command confirmation.
- The confirmation applies to the command itself (create/change), not to
  execution: custom capabilities have `confirm: true` and ask when an action
  trigger matches; the examples are set with `confirm: false` without
  confirmation. An LLM tool call of `${cap}_run` runs without confirmation.

## After creating the capability

1. On the **Capabilities** page → **New capability** choose the template
   "Shell Commands" (the template is already installed without confirmation).
2. In the section "Fill template" select "Template example" via radio button
   (e.g. "Uptime"), use "Suggest with AI", or choose "Design yourself" and
   enter title, description, triggers and command freely, e.g. `df -h` for
   free space or `ls -la /app` for the working directory. Confirm the warning
   with the full command. For the hybrid answer optionally check the
   "Hybrid LLM support" checkbox and adjust the prompt.
3. The preview shows action, mode and triggers as well as the full command
   (no LLM); the **"Preview"** button then executes the complete unsaved
   capability and shows the actual output inline in the same card (input,
   mode, tools, duration). After setting the confirmation checkbox the command
   is executed in the gateway container; with hybrid/LLM the AI words the
   answer (the AI acceptance test must have passed), command output and
   request go to the LLM provider — no secrets. Test: "How much space is free
   in the gateway container?" — the answer comes from the stored command;
   with hybrid the AI words the output, with LLM the AI decides itself about
   the tool call of `fn_${cap}_run` and answers as JSON.

`systemctl` or other host tools are usually not available in the container;
test commands in the container first.

## Changes

You change the command via the **capability configuration** (with warning and
confirmation old → new). A new title creates no new command; the technical
name stays stable. For another purpose rather create a new capability. You
also change triggers and the hybrid prompt in the capability configuration or
via the capability mode.

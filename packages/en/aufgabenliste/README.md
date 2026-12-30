# Task list (Home Assistant)

Reads and writes todo lists from Home Assistant - shopping lists, tasks,
packing lists. The package brings **no own MCP server**: it uses the
`ha-mcp` server of the Home Assistant connection and extends it with the
todo tools.

## Prerequisites

- Package **Home Assistant Connection** (`home-assistant`) is installed, the
  `ha-mcp` server is reachable.
- At least one todo list exists in Home Assistant, e.g. via
  **Settings -> Devices & Services -> Add Integration -> "Local To-do"**.
  You will find its `entity_id` (e.g. `todo.einkaufsliste`) later in
  `ha_get_todo()`.
- **`ha-mcp` includes the three todo tools.** They are included since at least
  **v7.9.0** (tested up to there); **v9.1.0 or
  newer** is recommended because write access was switched to the core todo services there. If the tools are missing, the action stays without a result - there is no
  error message then.

## What is created when creating a capability

| Artifact | Content |
|---|---|
| Action `${cap}` | LLM action with the tools `ha_get_todo`, `ha_set_todo_item`, `ha_remove_todo_item` |
| `allowTools` | extends the global allowlist (`agent_tools`) with the same three tools |

The action is matched via trigger phrases such as "shopping list", "what is on the
list", "add to the shopping list", "check off" or "remove from the list".
The free agent question can also read and write the lists
because the tools are in `agent_tools`.

## Tools (from the ha-mcp server)

| Tool | Purpose | Important parameters |
|---|---|---|
| `ha_get_todo` | Read lists or items | `entity_id` (empty = all lists), `status` (`needs_action` / `completed`) |
| `ha_set_todo_item` | Create, change, rename an item | `entity_id`, `summary` (new), `item` (existing), `status`, `rename`, `description`, `due_date`, `due_datetime` |
| `ha_remove_todo_item` | Remove an item | `entity_id`, `item` (UID or exact text) |

Tested on 2026-11-08 against **ha-mcp 9.0.0** (77 tools): all three tools
present; `remove_completed` and `move_after` do not exist in this schema.
The gateway enforces the confirmation before deletion only in the action
"Task list" (writing action with confirmation) - not for free
agent questions that reach the same tools via `agent_tools`. In addition,
a parameter allowlist per tool is stored in the manifest (only the
named fields); the gateway rejects additional arguments at runtime.

Details: <https://homeassistant-ai.github.io/ha-mcp/tools> (category "Todo Lists").

## Security note

The package is marked as **dangerous**: the action changes and removes
todo items (`ha_set_todo_item`, `ha_remove_todo_item`). As a **template**
(recipe) it is installed without installation confirmation and does not create any
functions yet; when **creating a capability** the gateway requires an explicit
confirmation because of the danger notes (`dangerous_ack`). The action
"Task list" is declared as writing with confirmation - when triggered via
the action the gateway asks before running and starts only after
a "yes". For free agent questions via `agent_tools` (see above) this
confirmation does not apply; the follow-up rule in the system prompt applies there.

## Examples

- "What is on the shopping list?" -> read out open items.
- "Add milk and bread to the shopping list." -> create two entries.
- "Check off milk." -> `status=completed`.
- "Remove bread from the list." -> remove.
- "Remove all completed items." -> list completed items with
  `ha_get_todo(status='completed')` and then remove each entry
  individually with `ha_remove_todo_item` (only after explicit
  confirmation).

## Limits

- The package always changes only one list per command. With several plausible
  lists the agent asks instead of guessing an `entity_id`.
- Deletion is final; "completed" is the way to keep an item.
- The todo tools must be present in the installed `ha-mcp` (current
  version; older versions do not know them).

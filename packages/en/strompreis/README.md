# Electricity price in Germany (aWATTar/EPEX)

## What it needs (other side)

- Internet access from the gateway container to `api.awattar.de`.
- No API key, no account.
- Fair use: 100 requests/day. The function caches for 15 minutes.

## Questions when creating a capability

| Parameter | Meaning | Default |
|---|---|---|
| `triggers` | Triggers of the action `${cap}` (comma-separated, matched as a phrase) | `electricity price, current electricity price, how much is electricity` |
| `hybrid_prompt` | Prompt for AI wording (hybrid only; wholesale price ≠ retail price; only data from the query) | Default hybrid prompt |
| `llm_prompt` | Prompt for LLM mode (LLM only; the AI uses `fn_${cap}` as a tool, wholesale price ≠ retail price, answers as JSON) | Default LLM prompt |

Creating a capability creates the action `${cap}` (`mode_from_rules: true`,
`side_effect: "read"`) with the triggers from `triggers`. Answer modes:
deterministic (fixed report), hybrid (AI wording) or LLM (AI uses the function
as a tool, JSON answer). New capabilities start deterministic and without
confirmation (`ruleDefaults: { "modes": ["deterministic"], "confirm": false }`).

## After creating the capability

1. Check the function `${cap}` in the Functions editor.
2. Test: "How expensive is electricity right now?" or "When is electricity cheapest?"
3. The answer states the current wholesale price as well as the cheapest and most expensive slot of the next 24 hours in ct/kWh (local time Europe/Berlin).
4. If no data is available, the function reports "the price is currently not available".

**Important:** This is the wholesale price (EPEX Spot, EUR/MWh), not the retail price including grid fees, taxes and levies.

On `429 Too Many Requests`: the 15-minute cache applies; do not query again at short intervals.

Existing capabilities from older template versions keep their stored snapshot; template updates do not change them, the action and new modes apply only to newly created capabilities.
